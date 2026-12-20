import { driverApiClient, driverTokenStorage, getDynamicBaseUrl } from './api';

export type DriverEventType =
  | 'DISPATCH_NEW'
  | 'DISPATCH_REVOKED'
  | 'TRIP_STATUS'
  | 'PROFILE_UPDATED'
  | 'SESSION_TERMINATED'
  | 'CONNECTED'
  | 'connected'
  | string;

type EventListener = (data: any) => void;

/**
 * Low-CPU Native WebSocket Realtime Client for Kandy Cabs Driver App.
 * Uses 1 persistent WebSocket to wss://<api>/ws for:
 *  - Downstream push: DISPATCH_NEW, DISPATCH_REVOKED, TRIP_STATUS, PROFILE_UPDATED, SESSION_TERMINATED
 *  - Upstream push: GPS_PING (eliminating HTTP POST /api/driver/ping overhead while foregrounded)
 */
class DriverRealtimeClient {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<EventListener>> = new Map();
  private reconnectTimer: any = null;
  private isConnecting = false;
  private isWsConnected = false;
  private isStopped = true;
  private reconnectDelay = 2000;
  private maxReconnectDelay = 30000;

  public isConnected(): boolean {
    return this.isWsConnected && this.ws?.readyState === WebSocket.OPEN;
  }

  public on(event: DriverEventType, listener: EventListener) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);

    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  public emitLocal(event: string, data: any) {
    const handlers = this.listeners.get(event);
    if (handlers) {
      handlers.forEach((fn) => {
        try {
          fn(data);
        } catch (e) {
          console.error(`Error in driver realtime listener for ${event}:`, e);
        }
      });
    }
  }

  /**
   * Sends a live GPS ping over the open WebSocket (0ms, zero HTTP overhead).
   * Returns true if sent via WS; false if caller should fall back to HTTP POST.
   */
  public sendGpsPing(lat: number, lng: number, bookingId?: string | null): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(
        JSON.stringify({
          type: 'GPS_PING',
          lat,
          lng,
          ...(bookingId ? { bookingId } : {}),
        })
      );
      return true;
    } catch {
      return false;
    }
  }

  public start() {
    this.isStopped = false;
    if (this.isWsConnected || this.isConnecting) {
      return;
    }
    this.connectWebSocket();
  }

  public stop() {
    this.isStopped = true;
    this.isConnecting = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'CLIENT_STOP');
      } catch {}
      this.ws = null;
    }
    this.isWsConnected = false;
  }

  private async connectWebSocket() {
    if (this.isStopped || this.isConnecting) return;
    this.isConnecting = true;

    const token = await driverTokenStorage.getToken();
    if (!token) {
      this.isConnecting = false;
      this.scheduleReconnect(5000);
      return;
    }

    try {
      const baseHttp = getDynamicBaseUrl().replace(/\/+$/, '');
      const wsBase = baseHttp
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://');
      const url = `${wsBase}/ws?token=${encodeURIComponent(token)}&role=DRIVER`;

      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.isConnecting = false;
        this.isWsConnected = true;
        this.reconnectDelay = 2000;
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

      socket.onclose = (ev) => {
        this.isConnecting = false;
        this.isWsConnected = false;
        this.ws = null;

        // 4001 = SESSION_TERMINATED (new device login) -> do not auto-reconnect
        if (ev?.code === 4001) {
          this.isStopped = true;
          this.emitLocal('SESSION_TERMINATED', {
            code: 'SESSION_TERMINATED',
            message:
              'You have been logged out because this driver account was logged into another device. Please log in again with OTP.',
          });
          return;
        }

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

export const driverRealtimeClient = new DriverRealtimeClient();
