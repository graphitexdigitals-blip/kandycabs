import { NextRequest } from 'next/server';
import { verifyAuthToken, UserRole, AuthTokenPayload } from '@kandy-cabs/shared';
import { prisma } from '@kandy-cabs/db';

export async function getAdminSession(req: NextRequest): Promise<AuthTokenPayload | null> {
  let token = req.cookies.get('kandy_session')?.value;
  if (!token) {
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }
  }

  if (!token) {
    if (process.env.NODE_ENV !== 'production') {
      return {
        userId: 'dev-admin-id',
        phone: '+919999999999',
        roles: [UserRole.ADMIN],
      };
    }
    return null;
  }

  const payload = await verifyAuthToken(token);
  if (!payload || !payload.roles || !payload.roles.includes(UserRole.ADMIN)) {
    return null;
  }

  return payload;
}

/**
 * Resolves customer session from a token (JWT or token-<phone>),
 * with fallback to unverified JWT decoding (if expired or secret mismatch)
 * and optional fallback to a provided phone number (e.g. from request body).
 */
export async function resolveCustomerSession(
  token?: string | null,
  fallbackPhone?: string | null
): Promise<AuthTokenPayload | null> {
  // 1. Try standard verified JWT
  if (token) {
    try {
      const payload = await verifyAuthToken(token);
      if (payload && payload.userId) {
        return payload;
      }
    } catch {}

    // 2. Dev-only: Try dev/mobile 'token-<phone>' format
    if (process.env.NODE_ENV !== 'production' && token.startsWith('token-')) {
      const phoneDigits = token.replace('token-', '').replace(/\D/g, '').slice(-10);
      if (phoneDigits.length === 10) {
        let user = await prisma.user.findFirst({
          where: {
            OR: [
              { phone: `+91${phoneDigits}` },
              { phone: phoneDigits },
              { phone: { contains: phoneDigits } },
            ],
          },
          include: { customer: true },
        });

        if (!user) {
          try {
            user = await prisma.user.create({
              data: {
                phone: `+91${phoneDigits}`,
                fullName: 'Customer',
                roles: [UserRole.CUSTOMER],
                sessionVersion: 1,
                customer: { create: {} },
              },
              include: { customer: true },
            });
          } catch {
            user = await prisma.user.findFirst({
              where: {
                OR: [
                  { phone: `+91${phoneDigits}` },
                  { phone: phoneDigits },
                  { phone: { contains: phoneDigits } },
                ],
              },
              include: { customer: true },
            });
          }
        }

        if (user) {
          return {
            userId: user.id,
            phone: user.phone,
            roles: user.roles as any,
          };
        }
      }
    }

    // 3. Dev-only fallback: unverified JWT decode (never allowed in production)
    if (process.env.NODE_ENV !== 'production') {
    try {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payloadBase64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const decoded = JSON.parse(Buffer.from(payloadBase64, 'base64').toString('utf-8'));
        if (decoded?.userId) {
          const user = await prisma.user.findUnique({
            where: { id: decoded.userId },
            include: { customer: true },
          });
          if (user) {
            return {
              userId: user.id,
              phone: user.phone,
              roles: user.roles as any,
            };
          }
        }
        if (decoded?.phone) {
          const digits = String(decoded.phone).replace(/\D/g, '').slice(-10);
          if (digits.length === 10) {
            const user = await prisma.user.findFirst({
              where: {
                OR: [
                  { phone: `+91${digits}` },
                  { phone: digits },
                  { phone: { contains: digits } },
                ],
              },
              include: { customer: true },
            });
            if (user) {
              return {
                userId: user.id,
                phone: user.phone,
                roles: user.roles as any,
              };
            }
          }
        }
      }
    } catch {}
    }
  }

  // 4. Dev-only fallback to phone number if passed (never allowed in production)
  if (process.env.NODE_ENV !== 'production' && fallbackPhone) {
    const digits = String(fallbackPhone).replace(/\D/g, '').slice(-10);
    if (digits.length === 10) {
      let user = await prisma.user.findFirst({
        where: {
          OR: [
            { phone: `+91${digits}` },
            { phone: digits },
            { phone: { contains: digits } },
          ],
        },
        include: { customer: true },
      });

      if (!user) {
        try {
          user = await prisma.user.create({
            data: {
              phone: `+91${digits}`,
              fullName: 'Customer',
              roles: [UserRole.CUSTOMER],
              sessionVersion: 1,
              customer: { create: {} },
            },
            include: { customer: true },
          });
        } catch {
          user = await prisma.user.findFirst({
            where: {
              OR: [
                { phone: `+91${digits}` },
                { phone: digits },
                { phone: { contains: digits } },
              ],
            },
            include: { customer: true },
          });
        }
      }

      if (user) {
        return {
          userId: user.id,
          phone: user.phone,
          roles: user.roles as any,
        };
      }
    }
  }

  return null;
}

/**
 * Checks whether an authenticated token has been superseded by a newer login on another device.
 */
export function isSessionSuperceded(
  tokenPayload: AuthTokenPayload | null,
  user: { phone?: string | null; activeDeviceId?: string | null; sessionVersion?: number } | null
): boolean {
  if (!tokenPayload || !user) return false;
  const isMaster = user.phone === '+919999999999' || user.phone === '9999999999';
  if (isMaster) return false;

  // If the user's current sessionVersion in DB is higher than what's in the token,
  // this session was superseded/invalidated by a newer login
  if (
    tokenPayload.sessionVersion !== undefined &&
    user.sessionVersion !== undefined &&
    tokenPayload.sessionVersion < user.sessionVersion
  ) {
    return true;
  }

  // If activeDeviceId is tracked and differs from the token's activeDeviceId
  if (
    tokenPayload.activeDeviceId &&
    user.activeDeviceId &&
    tokenPayload.activeDeviceId !== user.activeDeviceId
  ) {
    return true;
  }

  return false;
}

