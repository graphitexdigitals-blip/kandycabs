import { NextRequest } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { UserRole } from '@kandy-cabs/shared';
import { RealtimeEvents, BookingEventPayload } from '@/lib/realtime-events';
import { handleOptions, resolveAllowedOrigin } from '@/lib/cors';
import { resolveCustomerSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const bookingId = searchParams.get('bookingId');
  const origin = req.headers.get('origin');
  const allowedOrigin = resolveAllowedOrigin(origin);

  if (!bookingId) {
    return new Response(JSON.stringify({ error: 'Missing bookingId parameter' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json',
        ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
      },
    });
  }

  let token = req.cookies.get('kandy_session')?.value;
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  }

  const session = await resolveCustomerSession(token);
  if (!session || !session.userId) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
      },
    });
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, customer: { select: { userId: true } } },
  });

  const isAdmin = Array.isArray(session.roles) && session.roles.includes(UserRole.ADMIN);
  if (!booking || (!isAdmin && booking.customer?.userId !== session.userId)) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: {
        'Content-Type': 'application/json',
        ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
      },
    });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    start(controller) {
      // 1. Send initial connected event
      const initialMessage = `event: connected\ndata: ${JSON.stringify({
        bookingId,
        timestamp: Date.now(),
        message: 'Real-time booking tracking channel established',
      })}\n\n`;
      controller.enqueue(encoder.encode(initialMessage));

      // 2. Subscribe to booking events
      unsubscribe = RealtimeEvents.subscribeBooking(bookingId, (event: BookingEventPayload) => {
        try {
          const sseChunk = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
          controller.enqueue(encoder.encode(sseChunk));
        } catch (err) {
          console.error('Error enqueueing booking SSE event:', err);
        }
      });

      // 3. Keep-alive heartbeat every 15 seconds
      heartbeatTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          if (heartbeatTimer) clearInterval(heartbeatTimer);
        }
      }, 15000);
    },
    cancel() {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
    },
  });
}
