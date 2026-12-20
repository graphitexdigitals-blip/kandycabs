import { prisma } from '@kandy-cabs/db';

export interface WsHubLike {
  publishTopic(topic: string, type: string, data: any): number;
  kickDriverSockets(driverId: string, activeSessionVersion?: number): void;
  ingestDriverGps(driverId: string, lat: number, lng: number, bookingId?: string | null): void;
  setDbFlushHandler?: (
    fn: (
      driverUpdates: Array<{ driverId: string; lat: number; lng: number; updatedAt: Date }>,
      breadcrumbs: Array<{ bookingId: string; driverId: string; lat: number; lng: number; recordedAt: Date }>
    ) => Promise<void>
  ) => void;
  getStats(): { connections: number; topics: number; bufferedDrivers: number };
}

declare global {
  var __kandyWsHub: WsHubLike | undefined;
}

const noopHub: WsHubLike = {
  publishTopic: () => 0,
  kickDriverSockets: () => {},
  ingestDriverGps: () => {},
  getStats: () => ({ connections: 0, topics: 0, bufferedDrivers: 0 }),
};

/**
 * Returns the in-process WebSocket hub initialized by server.mjs (via globalThis.__kandyWsHub).
 * Falls back safely to a zero-overhead no-op when running plain `next dev` without server.mjs.
 */
export function getWsHub(): WsHubLike {
  return globalThis.__kandyWsHub || noopHub;
}

/**
 * Shared Prisma flush handler used by server.mjs to persist batched GPS updates.
 */
export async function flushDriverGpsToDb(
  driverUpdates: Array<{ driverId: string; lat: number; lng: number; updatedAt: Date }>,
  breadcrumbs: Array<{ bookingId: string; driverId: string; lat: number; lng: number; recordedAt: Date }>
) {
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
}
