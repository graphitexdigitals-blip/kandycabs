import { EventEmitter } from 'events';
import { getWsHub } from '@/lib/ws-hub';

// Global singleton across the Node.js process
declare global {
  var __kandyRealtimeEmitter: EventEmitter | undefined;
}

function getEmitter(): EventEmitter {
  if (!global.__kandyRealtimeEmitter) {
    const emitter = new EventEmitter();
    // Allow large numbers of concurrent driver/customer subscribers without warning
    emitter.setMaxListeners(2000);
    global.__kandyRealtimeEmitter = emitter;
  }
  return global.__kandyRealtimeEmitter;
}

export const realtimeEmitter = getEmitter();

export type DriverRealtimeEventType =
  | 'DISPATCH_NEW'
  | 'DISPATCH_REVOKED'
  | 'TRIP_STATUS'
  | 'PROFILE_UPDATED'
  | 'PUSH_NOTIFICATION';

export type BookingRealtimeEventType =
  | 'DRIVER_LOCATION'
  | 'BOOKING_STATUS'
  | 'TRIP_COMPLETED'
  | 'PAYMENT_RECEIVED'
  | 'DRIVER_NEAR_PICKUP'
  | 'DRIVER_ARRIVED';

export type AdminRealtimeEventType =
  | 'DRIVER_LOCATION'
  | 'BOOKING_CHANGED'
  | 'BREAKDOWN_ALERT'
  | 'CANCELLATION_ALERT'
  | 'TRIP_UPDATE_ALERT'
  | 'FLEETS_UPDATED'
  | 'DOC_EXPIRY_ALERT';

export interface DriverEventPayload {
  type: DriverRealtimeEventType;
  driverId: string;
  data: any;
  timestamp: number;
}

export interface BookingEventPayload {
  type: BookingRealtimeEventType;
  bookingId: string;
  data: any;
  timestamp: number;
}

export const RealtimeEvents = {
  // --- DRIVER SCOPED EVENTS ---
  emitToDriver(driverId: string, type: DriverRealtimeEventType, data: any) {
    const payload: DriverEventPayload = {
      type,
      driverId,
      data,
      timestamp: Date.now(),
    };
    realtimeEmitter.emit(`driver:${driverId}`, payload);
    getWsHub().publishTopic(`driver:${driverId}`, type, data);
    if (type === 'TRIP_STATUS') {
      getWsHub().publishTopic('admin:all', 'BOOKING_CHANGED', data);
    }
  },

  emitToAllDrivers(type: DriverRealtimeEventType, data: any) {
    const payload: DriverEventPayload = {
      type,
      driverId: 'ALL',
      data,
      timestamp: Date.now(),
    };
    realtimeEmitter.emit('driver:ALL', payload);
    getWsHub().publishTopic('driver:ALL', type, data);
  },

  subscribeDriver(driverId: string, listener: (payload: DriverEventPayload) => void) {
    const channel = `driver:${driverId}`;
    const allChannel = 'driver:ALL';

    realtimeEmitter.on(channel, listener);
    realtimeEmitter.on(allChannel, listener);

    return () => {
      realtimeEmitter.off(channel, listener);
      realtimeEmitter.off(allChannel, listener);
    };
  },

  // --- BOOKING SCOPED EVENTS (Customer & Driver Live Tracking) ---
  emitToBooking(bookingId: string, type: BookingRealtimeEventType, data: any) {
    const payload: BookingEventPayload = {
      type,
      bookingId,
      data,
      timestamp: Date.now(),
    };
    realtimeEmitter.emit(`booking:${bookingId}`, payload);
    getWsHub().publishTopic(`booking:${bookingId}`, type, data);
    if (type === 'BOOKING_STATUS' || type === 'TRIP_COMPLETED' || type === 'PAYMENT_RECEIVED') {
      getWsHub().publishTopic('admin:all', 'BOOKING_CHANGED', { bookingId, ...data });
    }
  },

  subscribeBooking(bookingId: string, listener: (payload: BookingEventPayload) => void) {
    const channel = `booking:${bookingId}`;
    realtimeEmitter.on(channel, listener);

    return () => {
      realtimeEmitter.off(channel, listener);
    };
  },

  // --- ADMIN & GLOBAL SCOPED EVENTS ---
  emitToAdmin(type: AdminRealtimeEventType, data: any) {
    getWsHub().publishTopic('admin:all', type, data);
  },

  emitToCustomer(userId: string, type: BookingRealtimeEventType | 'BOOKING_UPDATED' | 'PUSH_NOTIFICATION', data: any) {
    getWsHub().publishTopic(`customer:${userId}`, type, data);
  },

  emitFleetsUpdated(data: any = {}) {
    getWsHub().publishTopic('public:fleets', 'FLEETS_UPDATED', data);
    getWsHub().publishTopic('admin:all', 'FLEETS_UPDATED', data);
  },

  kickDriverSession(driverId: string, activeSessionVersion?: number) {
    getWsHub().kickDriverSockets(driverId, activeSessionVersion);
  },
};
