import { customerTokenStorage, getDynamicBaseUrl } from './api';

export type CustomerEventType =
  | 'DRIVER_LOCATION'
  | 'BOOKING_STATUS'
  | 'TRIP_COMPLETED'
  | 'PAYMENT_RECEIVED'
  | 'DRIVER_NEAR_PICKUP'
  | 'DRIVER_ARRIVED'
  | 'FLEETS_UPDATED'
  | 'CONNECTED'
  | 'connected'
  | string;

type EventListener = (data: any) => void;

/**
 * Low-CPU Native WebSocket Realtime Client for Kandy Cabs Customer App.
 * Maintains 1 shared persistent WebSocket to wss://<api>/ws for:
 *  - Live driver GPS tracking (booking:<id>)
 *  - Booking status / trip completion / payment notifications
 *  - Fleet updates (replaces 4-second /api/fleets polling)
 */
class CustomerRealtimeTracker {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<EventListener>> = new Map();
  private reconnectTimer: any = null;
  private isConnecting = false;
  private isWsConnected = false;
  private isStopped = false;
  private currentBookingId: string | null = null;
  private reconnectDelay = 2000;
  private maxReconnectDelay = 30000;
  private lastProcessedTimestamp: Map<string, number> = new Map();

  public isConnected(): boolean {
    return this.isWsConnected && this.ws?.readyState === WebSocket.OPEN;
  }

  public on(event: CustomerEventType, listener: EventListener) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    this.ensureConnected();

    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  public emitLocal(event: string, data: any) {
    if (event === 'DRIVER_LOCATION' && data && typeof data.lat === 'number' && typeof data.lng === 'number') {
      const locKey = `${data.lat.toFixed(5)},${data.lng.toFixed(5)}`;
      const lastTime = this.lastProcessedTimestamp.get(locKey) || 0;
      const now = Date.now();
      if (now - lastTime < 2000) {
        return;
      }
      this.lastProcessedTimestamp.set(locKey, now);
    }

    const handlers = this.listeners.get(event);
    if (handlers) {
      handlers.forEach((fn) => {
        try {
          fn(data);
        } catch (e) {
          console.error(`Error in customer realtime listener for ${event}:`, e);
        }
      });
    }
  }

  public trackBooking(bookingId: string) {
    if (!bookingId) return;
    if (this.currentBookingId && this.currentBookingId !== bookingId) {
      this.sendRaw({ type: 'UNSUBSCRIBE_BOOKING', bookingId: this.currentBookingId });
    }
    this.currentBookingId = bookingId;
    this.isStopped = false;
    if (this.isConnected()) {
      this.sendRaw({ type: 'SUBSCRIBE_BOOKING', bookingId });
    } else {
      this.ensureConnected();
    }
  }

  public stop() {
    if (this.currentBookingId && this.isConnected()) {
      this.sendRaw({ type: 'UNSUBSCRIBE_BOOKING', bookingId: this.currentBookingId });
    }
    this.currentBookingId = null;
    this.lastProcessedTimestamp.clear();
  }

  public disconnect() {
    this.isStopped = true;
    this.isConnecting = false;
    this.currentBookingId = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'CLIENT_DISCONNECT');
      } catch {}
      this.ws = null;
    }
    this.isWsConnected = false;
    this.lastProcessedTimestamp.clear();
  }

  private sendRaw(payload: Record<string, any>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {}
    }
  }

  private ensureConnected() {
    this.isStopped = false;
    if (this.isWsConnected || this.isConnecting) return;
    this.connectWebSocket();
  }

  private async connectWebSocket() {
    if (this.isStopped || this.isConnecting) return;
    this.isConnecting = true;

    try {
      const token = (await customerTokenStorage.getTokenAsync()) || customerTokenStorage.getToken();
      const baseHttp = getDynamicBaseUrl().replace(/\/+$/, '');
      const wsBase = baseHttp
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://');

      const params: string[] = [];
      if (token) {
        params.push(`token=${encodeURIComponent(token)}`);
        params.push('role=CUSTOMER');
      } else {
        params.push('fleets=1');
      }
      if (this.currentBookingId) {
        params.push(`bookingId=${encodeURIComponent(this.currentBookingId)}`);
      }

      const url = `${wsBase}/ws?${params.join('&')}`;
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.isConnecting = false;
        this.isWsConnected = true;
        this.reconnectDelay = 2000;
        this.sendRaw({ type: 'SUBSCRIBE_FLEETS' });
        if (this.currentBookingId) {
          this.sendRaw({ type: 'SUBSCRIBE_BOOKING', bookingId: this.currentBookingId });
        }
        this.emitLocal('connected', { transport: 'ws', timestamp: Date.now() });
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(typeof event.data === 'string' ? event.data : '');
          if (!msg || typeof msg.type !== 'string') return;
          if (msg.type === 'PONG') return;
          if (msg.type === 'CONNECTED') {
            this.emitLocal('connected', msg.data);
            return;
          }
          this.emitLocal(msg.type, msg.data);
        } catch {}
      };

      socket.onclose = () => {
        this.isConnecting = false;
        this.isWsConnected = false;
        this.ws = null;
        if (!this.isStopped) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        try {
          socket.close();
        } catch {}
      };
    } catch {
      this.isConnecting = false;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(customDelay?: number) {
    if (this.isStopped) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    const delay = customDelay ?? this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.isStopped) {
        this.connectWebSocket();
      }
    }, delay);
  }
}

export const customerRealtimeTracker = new CustomerRealtimeTracker();
