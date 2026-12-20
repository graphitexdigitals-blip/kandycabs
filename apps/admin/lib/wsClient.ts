'use client';

type WsEventHandler = (data: any) => void;

/**
 * Single shared Admin browser WebSocket client (1 connection per tab).
 * Fetches a short-lived signed token via /api/admin/ws-token and connects directly
 * to the backend /ws gateway so Frontend EC2 holds zero long-lived sockets.
 */
class AdminWsClient {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<WsEventHandler>>();
  private statusListeners = new Set<(connected: boolean) => void>();
  private subscribedBookings = new Set<string>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1500;
  private maxReconnectDelay = 30000;
  private isConnecting = false;
  private isConnected = false;
  private refCount = 0;

  public get connected(): boolean {
    return this.isConnected;
  }

  public onStatusChange(fn: (connected: boolean) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.isConnected);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  private notifyStatus(connected: boolean) {
    if (this.isConnected === connected) return;
    this.isConnected = connected;
    this.statusListeners.forEach((fn) => {
      try {
        fn(connected);
      } catch {}
    });
  }

  public on(eventType: string, handler: WsEventHandler): () => void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(handler);
    this.refCount++;
    this.ensureConnected();

    return () => {
      this.listeners.get(eventType)?.delete(handler);
      this.refCount = Math.max(0, this.refCount - 1);
    };
  }

  public subscribeBooking(bookingId: string): () => void {
    if (!bookingId) return () => {};
    this.subscribedBookings.add(bookingId);
    this.ensureConnected();
    this.sendRaw({ type: 'SUBSCRIBE_BOOKING', bookingId });

    return () => {
      this.subscribedBookings.delete(bookingId);
      this.sendRaw({ type: 'UNSUBSCRIBE_BOOKING', bookingId });
    };
  }

  private sendRaw(payload: Record<string, any>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {}
    }
  }

  private ensureConnected() {
    if (typeof window === 'undefined') return;
    if (this.isConnected || this.isConnecting) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.connect();
  }

  private async connect() {
    if (typeof window === 'undefined' || this.isConnecting) return;
    this.isConnecting = true;

    try {
      const res = await fetch('/api/admin/ws-token', { cache: 'no-store' });
      if (!res.ok) {
        this.isConnecting = false;
        // Stop retrying aggressively if unauthenticated (e.g. on /login page)
        if (res.status === 401 || res.status === 403) {
          this.scheduleReconnect(15000);
          return;
        }
        this.scheduleReconnect();
        return;
      }
      const data = await res.json();
      if (!data?.token || !data?.wsUrl) {
        this.isConnecting = false;
        this.scheduleReconnect();
        return;
      }

      const sep = data.wsUrl.includes('?') ? '&' : '?';
      const url = `${data.wsUrl}${sep}token=${encodeURIComponent(data.token)}&role=ADMIN`;
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.isConnecting = false;
        this.reconnectDelay = 1500;
        this.notifyStatus(true);
        // Re-subscribe any active booking drawers
        this.subscribedBookings.forEach((bookingId) => {
          this.sendRaw({ type: 'SUBSCRIBE_BOOKING', bookingId });
        });
      };

      socket.onmessage = (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
          if (!msg || typeof msg.type !== 'string') return;
          const handlers = this.listeners.get(msg.type);
          if (handlers) {
            handlers.forEach((fn) => {
              try {
                fn(msg.data);
              } catch {}
            });
          }
        } catch {}
      };

      socket.onclose = () => {
        this.isConnecting = false;
        this.ws = null;
        this.notifyStatus(false);
        if (this.refCount > 0 || this.subscribedBookings.size > 0) {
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
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = customDelay ?? this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.refCount > 0 || this.subscribedBookings.size > 0) {
        this.ensureConnected();
      }
    }, delay);
  }
}

export const adminWsClient = new AdminWsClient();
