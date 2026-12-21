import { NextRequest, NextResponse } from 'next/server';
import { findVoiceContext } from '@/lib/exotel-voice';

export const dynamic = 'force-dynamic';

async function handleLookup(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    let body: Record<string, any> = {};
    if (req.method === 'POST') {
      const text = await req.text().catch(() => '');
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = Object.fromEntries(new URLSearchParams(text).entries());
        }
      }
    }

    const callSid =
      sp.get('callSid') || sp.get('CallSid') || body.callSid || body.CallSid || null;
    const contextId =
      sp.get('contextId') ||
      sp.get('CustomField') ||
      sp.get('customField') ||
      body.contextId ||
      body.CustomField ||
      body.customField ||
      null;
    const bookingRef =
      sp.get('bookingRef') ||
      sp.get('booking_ref') ||
      body.bookingRef ||
      body.booking_ref ||
      null;
    const phone =
      sp.get('phone') ||
      sp.get('From') ||
      sp.get('To') ||
      sp.get('customerPhone') ||
      body.phone ||
      body.From ||
      body.To ||
      body.customerPhone ||
      null;

    const ctx = await findVoiceContext({ callSid, contextId, bookingRef, phone });

    if (!ctx) {
      return NextResponse.json(
        {
          found: false,
          preferred_language: 'English',
          preferred_language_code: 'en',
          support_phone: '+91 90080 90090',
          message: 'No active ride reminder context found for this caller.',
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        found: true,
        contextId: ctx.contextId,
        callSid: ctx.callSid || callSid || undefined,
        event_type: ctx.event_type,
        preferred_language: ctx.preferred_language,
        preferred_language_code: ctx.preferred_language_code,
        customer_name: ctx.customer_name,
        booking_ref: ctx.bookingRef,
        trip_type: ctx.trip_type,
        pickup_address: ctx.pickup_address,
        drop_address: ctx.drop_address,
        scheduled_time: ctx.scheduled_time,
        vehicle_category: ctx.vehicle_category,
        driver_assigned: ctx.driver_assigned,
        driver_name: ctx.driver_name,
        vehicle_model: ctx.vehicle_model,
        plate_number: ctx.plate_number,
        trip_otp: ctx.trip_otp,
        total_fare: ctx.total_fare,
        advance_paid: ctx.advance_paid,
        balance_due: ctx.balance_due,
        advance_payment_status: ctx.advance_payment_status,
        advance_received: ctx.advance_received,
        payment_summary: ctx.payment_summary,
        distance_km: ctx.distance_km,
        passengers: ctx.passengers,
        cancellation_reason: ctx.cancellation_reason,
        refund_amount: ctx.refund_amount,
        refund_timeline: ctx.refund_timeline,
        refund_message: ctx.refund_message,
        spoken_message: ctx.spoken_message || '',
        support_phone: ctx.support_phone,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[ExotelRideContext] Error:', error);
    return NextResponse.json(
      { found: false, error: error?.message || 'Failed to resolve ride context' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleLookup(req);
}

export async function POST(req: NextRequest) {
  return handleLookup(req);
}
