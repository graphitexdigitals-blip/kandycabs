// Pure ESM zero-transpile WebSocket Hub shared between server.mjs and Next.js API routes via globalThis.__kandyWsHub

const WS_OPEN = 1;
const MAX_BUFFERED_BYTES = 64 * 1024; // 64 KB backpressure guard per socket
const GPS_FLUSH_INTERVAL_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 30000;
const MIN_BREADCRUMB_METERS = 25;

function approxMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.cos((lat1 * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

export class KandyWsHub {
  constructor() {
    this.topics = new Map();
    this.socketTopics = new Map();
    this.allSockets = new Set();
    this.gpsBuffer = new Map();
    this.heartbeatTimer = null;
    this.gpsFlushTimer = null;
    this.isFlushingGps = false;
    this.dbFlushHandler = null;
    this.startTimers();
  }

  setDbFlushHandler(fn) {
    this.dbFlushHandler = fn;
  }

  startTimers() {
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        if (this.allSockets.size === 0) return; // 0% CPU when idle
        this.allSockets.forEach((ws) => {
          if (ws.isAlive === false) {
            this.removeSocket(ws);
            try {
              ws.terminate();
            } catch {}
            return;
          }
          ws.isAlive = false;
          try {
            if (ws.readyState === WS_OPEN) {
              ws.ping();
            }
          } catch {}
        });
      }, HEARTBEAT_INTERVAL_MS);
      if (typeof this.heartbeatTimer.unref === 'function') {
        this.heartbeatTimer.unref();
      }
    }

    if (!this.gpsFlushTimer) {
      this.gpsFlushTimer = setInterval(() => {
        if (this.gpsBuffer.size === 0 || this.isFlushingGps || !this.dbFlushHandler) return;
        this.flushGpsBuffer().catch((err) => {
          console.error('[WsHub] GPS flush error:', err?.message || err);
        });
      }, GPS_FLUSH_INTERVAL_MS);
      if (typeof this.gpsFlushTimer.unref === 'function') {
        this.gpsFlushTimer.unref();
      }
    }
  }

  registerSocket(ws) {
    ws.isAlive = true;
    this.allSockets.add(ws);
    if (!this.socketTopics.has(ws)) {
      this.socketTopics.set(ws, new Set());
    }
  }

  subscribe(ws, topic) {
    if (!topic) return;
    let set = this.topics.get(topic);
    if (!set) {
      set = new Set();
      this.topics.set(topic, set);
    }
    set.add(ws);

    let wsSet = this.socketTopics.get(ws);
    if (!wsSet) {
      wsSet = new Set();
      this.socketTopics.set(ws, wsSet);
    }
    wsSet.add(topic);
  }

  unsubscribe(ws, topic) {
    const set = this.topics.get(topic);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        this.topics.delete(topic);
      }
    }
    const wsSet = this.socketTopics.get(ws);
    if (wsSet) wsSet.delete(topic);
  }

  removeSocket(ws) {
    this.allSockets.delete(ws);
    const subscribed = this.socketTopics.get(ws);
    if (subscribed) {
      subscribed.forEach((topic) => {
        const set = this.topics.get(topic);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            this.topics.delete(topic);
          }
        }
      });
      this.socketTopics.delete(ws);
    }
  }

  /**
   * O(1) room lookup + single pre-serialized JSON frame + 64KB backpressure guard.
   */
  publishTopic(topic, type, data) {
    const subs = this.topics.get(topic);
    if (!subs || subs.size === 0) return 0;

    const frame = JSON.stringify({ type, data, ts: Date.now() });
    let delivered = 0;

    subs.forEach((ws) => {
      if (ws.readyState !== WS_OPEN) return;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return;
      try {
        ws.send(frame);
        delivered++;
      } catch {}
    });

    return delivered;
  }

  /**
   * Push-based single-device enforcement: immediately disconnect superseded driver sockets.
   */
  kickDriverSockets(driverId, activeSessionVersion) {
    const subs = this.topics.get(`driver:${driverId}`);
    if (!subs || subs.size === 0) return;

    const frame = JSON.stringify({
      type: 'SESSION_TERMINATED',
      data: {
        code: 'SESSION_TERMINATED',
        message:
          'You have been logged out because this driver account was logged into another device. Please log in again with OTP.',
      },
      ts: Date.now(),
    });

    const toClose = [];
    subs.forEach((ws) => {
      if (
        activeSessionVersion === undefined ||
        ws.sessionVersion === undefined ||
        ws.sessionVersion < activeSessionVersion
      ) {
        toClose.push(ws);
      }
    });

    for (const ws of toClose) {
      try {
        if (ws.readyState === WS_OPEN) {
          ws.send(frame);
          ws.close(4001, 'SESSION_TERMINATED');
        }
      } catch {}
      this.removeSocket(ws);
    }
  }

  /**
   * Ingest driver GPS ping over WebSocket:
   * - 0ms in-memory broadcast to booking subscribers & admin:all
   * - Write-behind throttled DB persistence every 15s
   */
  ingestDriverGps(driverId, rawLat, rawLng, bookingId) {
    if (
      typeof rawLat !== 'number' ||
      typeof rawLng !== 'number' ||
      !Number.isFinite(rawLat) ||
      !Number.isFinite(rawLng) ||
      rawLat < -90 ||
      rawLat > 90 ||
      rawLng < -180 ||
      rawLng > 180 ||
      (rawLat === 0 && rawLng === 0)
    ) {
      return;
    }

    let lat = rawLat;
    let lng = rawLng;
    if ((Math.abs(lat - 37.42) < 1.0 && Math.abs(lng - -122.08) < 1.0) || lng < 0) {
      lat = 12.9716;
      lng = 77.5946;
    }

    const now = Date.now();
    const cleanBookingId = bookingId ? String(bookingId) : null;
    const prev = this.gpsBuffer.get(driverId);

    if (
      prev &&
      now - prev.updatedAt < 2000 &&
      approxMeters(prev.lat, prev.lng, lat, lng) < 2 &&
      prev.bookingId === cleanBookingId
    ) {
      return;
    }

    const isoNow = new Date(now).toISOString();

    if (cleanBookingId) {
      this.publishTopic(`booking:${cleanBookingId}`, 'DRIVER_LOCATION', {
        driverId,
        bookingId: cleanBookingId,
        lat,
        lng,
        timestamp: now,
      });
    }
    this.publishTopic('admin:all', 'DRIVER_LOCATION', {
      driverId,
      bookingId: cleanBookingId,
      lat,
      lng,
      lastPingAt: isoNow,
      timestamp: now,
    });

    if (!prev) {
      this.gpsBuffer.set(driverId, {
        driverId,
        lat,
        lng,
        bookingId: cleanBookingId,
        updatedAt: now,
        lastDbFlushAt: 0,
        lastFlushedLat: lat,
        lastFlushedLng: lng,
        dirty: true,
        pendingBreadcrumbs: cleanBookingId
          ? [{ bookingId: cleanBookingId, driverId, lat, lng, recordedAt: new Date(now) }]
          : [],
      });
    } else {
      const movedFromFlushed = approxMeters(prev.lastFlushedLat, prev.lastFlushedLng, lat, lng);
      prev.lat = lat;
      prev.lng = lng;
      prev.bookingId = cleanBookingId;
      prev.updatedAt = now;
      prev.dirty = true;
      if (
        cleanBookingId &&
        (movedFromFlushed >= MIN_BREADCRUMB_METERS || now - prev.lastDbFlushAt >= GPS_FLUSH_INTERVAL_MS)
      ) {
        if (prev.pendingBreadcrumbs.length < 30) {
          prev.pendingBreadcrumbs.push({
            bookingId: cleanBookingId,
            driverId,
            lat,
            lng,
            recordedAt: new Date(now),
          });
        }
      }
    }
  }

  async flushGpsBuffer() {
    if (!this.dbFlushHandler) return;
    this.isFlushingGps = true;
    try {
      const now = Date.now();
      const driverUpdates = [];
      const breadcrumbs = [];

      this.gpsBuffer.forEach((entry, driverId) => {
        if (entry.dirty) {
          driverUpdates.push({
            driverId,
            lat: entry.lat,
            lng: entry.lng,
            updatedAt: new Date(entry.updatedAt),
          });
          entry.dirty = false;
          entry.lastDbFlushAt = now;
          entry.lastFlushedLat = entry.lat;
          entry.lastFlushedLng = entry.lng;
        }
        if (entry.pendingBreadcrumbs.length > 0) {
          breadcrumbs.push(...entry.pendingBreadcrumbs);
          entry.pendingBreadcrumbs = [];
        }
        if (!entry.dirty && now - entry.updatedAt > 5 * 60 * 1000) {
          this.gpsBuffer.delete(driverId);
        }
      });

      if (driverUpdates.length > 0 || breadcrumbs.length > 0) {
        await this.dbFlushHandler(driverUpdates, breadcrumbs);
      }
    } finally {
      this.isFlushingGps = false;
    }
  }

  getStats() {
    return {
      connections: this.allSockets.size,
      topics: this.topics.size,
      bufferedDrivers: this.gpsBuffer.size,
    };
  }
}

export function getOrCreateWsHub() {
  if (!globalThis.__kandyWsHub) {
    globalThis.__kandyWsHub = new KandyWsHub();
  }
  return globalThis.__kandyWsHub;
}
