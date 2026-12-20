import http from 'http';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import next from 'next';
import nextEnv from '@next/env';
import { WebSocketServer } from 'ws';
import { PrismaClient } from '@prisma/client';
import { getOrCreateWsHub } from './lib/ws-hub-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
nextEnv.loadEnvConfig(__dirname);

const dev = process.env.NODE_ENV === 'development';
const hostname = process.env.HOSTNAME || '0.0.0.0';
const port = parseInt(process.env.PORT || '3001', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-jwt-key-change-in-production';

const prisma = globalThis.__kandyServerPrisma || new PrismaClient();
if (!globalThis.__kandyServerPrisma) {
  globalThis.__kandyServerPrisma = prisma;
}

const hub = getOrCreateWsHub();
hub.setDbFlushHandler(async (driverUpdates, breadcrumbs) => {
  if (driverUpdates.length > 0) {
    for (let i = 0; i < driverUpdates.length; i += 10) {
      const slice = driverUpdates.slice(i, i + 10);
      await Promise.allSettled(
        slice.map((u) =>
          prisma.driver.update({
            where: { id: u.driverId },
            data: {
              currentLat: u.lat,
              currentLng: u.lng,
              lastPingAt: u.updatedAt,
            },
          })
        )
      );
    }
  }
  if (breadcrumbs.length > 0) {
    await prisma.tripTracking
      .createMany({
        data: breadcrumbs,
        skipDuplicates: true,
      })
      .catch(() => {});
  }
});

/**
 * Pure Node stdlib HS256 JWT verification (matches packages/shared/src/auth/jwt.ts).
 */
function verifyHs256Jwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const actualSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

async function authenticateWsRequest(req) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let token = url.searchParams.get('token') || '';
  if (!token) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }
  }
  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies.kandy_session || '';
  }

  const requestedRole = (url.searchParams.get('role') || '').toUpperCase();
  const bookingId = url.searchParams.get('bookingId') || null;
  const publicFleets = url.searchParams.get('fleets') === '1';

  // Allow public unauthenticated fleet-update subscription if explicitly requested
  if (!token && publicFleets) {
    return { role: 'PUBLIC', userId: null, driverId: null, bookingId: null, publicFleets: true };
  }

  // Dev-only convenience for local admin without cookie
  if (!token && dev && requestedRole === 'ADMIN') {
    return { role: 'ADMIN', userId: 'dev-admin-id', driverId: null, bookingId, publicFleets };
  }

  const payload = verifyHs256Jwt(token);
  if (!payload) {
    return null;
  }

  const roles = Array.isArray(payload.roles) ? payload.roles.map((r) => String(r).toUpperCase()) : [];
  let role = requestedRole;
  if (!role) {
    if (roles.includes('ADMIN')) role = 'ADMIN';
    else if (roles.includes('DRIVER')) role = 'DRIVER';
    else role = 'CUSTOMER';
  }

  // Enforce role authorization
  if (role === 'ADMIN' && !roles.includes('ADMIN')) return null;

  let driverId = payload.driverId || null;
  if (role === 'DRIVER' && !driverId && payload.userId) {
    const drv = await prisma.driver
      .findUnique({ where: { userId: payload.userId }, select: { id: true } })
      .catch(() => null);
    driverId = drv?.id || null;
  }

  return {
    role,
    userId: payload.userId || null,
    driverId,
    sessionVersion: typeof payload.sessionVersion === 'number' ? payload.sessionVersion : undefined,
    bookingId,
    publicFleets,
  };
}

const app = next({ dev, hostname, port, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    handle(req, res);
  });

  // perMessageDeflate: false -> saves ~300KB RAM/socket & eliminates zlib CPU overhead
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 64 * 1024,
  });

  server.on('upgrade', async (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws') {
      // Allow Next.js HMR websocket in dev; destroy unknown upgrades in prod
      if (!dev) {
        socket.destroy();
      }
      return;
    }

    try {
      const auth = await authenticateWsRequest(req);
      if (!auth) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, auth);
      });
    } catch (err) {
      console.error('[WS] Upgrade auth error:', err?.message || err);
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  });

  wss.on('connection', (ws, _req, auth) => {
    ws.role = auth.role;
    ws.userId = auth.userId;
    ws.driverId = auth.driverId;
    ws.sessionVersion = auth.sessionVersion;

    hub.registerSocket(ws);

    if (auth.role === 'ADMIN') {
      hub.subscribe(ws, 'admin:all');
    } else if (auth.role === 'DRIVER' && auth.driverId) {
      hub.subscribe(ws, `driver:${auth.driverId}`);
      hub.subscribe(ws, 'driver:ALL');
    } else if (auth.role === 'CUSTOMER' && auth.userId) {
      hub.subscribe(ws, `customer:${auth.userId}`);
      hub.subscribe(ws, 'public:fleets');
    } else if (auth.publicFleets) {
      hub.subscribe(ws, 'public:fleets');
    }

    if (auth.bookingId && auth.role !== 'PUBLIC') {
      hub.subscribe(ws, `booking:${auth.bookingId}`);
    }

    try {
      ws.send(
        JSON.stringify({
          type: 'CONNECTED',
          data: {
            role: auth.role,
            driverId: auth.driverId || undefined,
            userId: auth.userId || undefined,
          },
          ts: Date.now(),
        })
      );
    } catch {}

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      ws.isAlive = true;
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'PING':
          try {
            ws.send('{"type":"PONG"}');
          } catch {}
          break;

        case 'GPS_PING':
          if (ws.role === 'DRIVER' && ws.driverId) {
            hub.ingestDriverGps(ws.driverId, Number(msg.lat), Number(msg.lng), msg.bookingId || null);
          }
          break;

        case 'SUBSCRIBE_BOOKING':
          if (ws.role !== 'PUBLIC' && msg.bookingId) {
            hub.subscribe(ws, `booking:${String(msg.bookingId)}`);
          }
          break;

        case 'UNSUBSCRIBE_BOOKING':
          if (msg.bookingId) {
            hub.unsubscribe(ws, `booking:${String(msg.bookingId)}`);
          }
          break;

        case 'SUBSCRIBE_FLEETS':
          hub.subscribe(ws, 'public:fleets');
          break;

        default:
          break;
      }
    });

    ws.on('close', () => {
      hub.removeSocket(ws);
    });

    ws.on('error', () => {
      hub.removeSocket(ws);
    });
  });

  server.listen(port, hostname, () => {
    console.log(`[Kandy API + WS] Ready on http://${hostname}:${port} (ws path: /ws)`);
  });
});
