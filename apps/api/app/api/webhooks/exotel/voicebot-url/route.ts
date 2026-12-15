import { NextRequest, NextResponse } from 'next/server';
import { findVoiceContext, getExotelConfig } from '@/lib/exotel-voice';

export const dynamic = 'force-dynamic';

/**
 * Dynamic Voicebot endpoint resolver for Exotel Flow Builder's Voicebot Applet.
 * Appends per-call ride context params (capped within Exotel's 800-char / 25-param limit).
 */
async function handleResolveUrl(req: NextRequest) {
  try {
    const cfg = getExotelConfig();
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

    const baseBotUrl = cfg.botEndpointUrl;
    if (!baseBotUrl) {
      return NextResponse.json(
        { error: 'EXOTEL_BOT_ENDPOINT_URL is not configured in apps/api/.env' },
        { status: 400 }
      );
    }

    const callSid = sp.get('CallSid') || sp.get('callSid') || body.CallSid || body.callSid || null;
    const contextId = sp.get('CustomField') || body.CustomField || sp.get('contextId') || null;
    const phone = sp.get('From') || sp.get('To') || body.From || body.To || null;

    const ctx = await findVoiceContext({ callSid, contextId, phone });
    if (!ctx) {
      return NextResponse.json({ url: baseBotUrl }, { status: 200 });
    }

    const qs = new URLSearchParams();
    const pairs: [string, string][] = [
      ['event_type', ctx.event_type],
      ['preferred_language', ctx.preferred_language],
      ['customer_name', ctx.customer_name.slice(0, 40)],
      ['booking_ref', ctx.bookingRef],
      ['trip_type', ctx.trip_type],
      ['pickup_address', ctx.pickup_address.slice(0, 60)],
      ['drop_address', ctx.drop_address.slice(0, 60)],
      ['scheduled_time', ctx.scheduled_time.slice(0, 40)],
      ['vehicle_category', ctx.vehicle_category.slice(0, 30)],
      ['driver_name', ctx.driver_name.slice(0, 40)],
      ['plate_number', ctx.plate_number.slice(0, 20)],
      ['trip_otp', ctx.trip_otp],
    ];

    for (const [key, val] of pairs) {
      if (!val) continue;
      qs.set(key, val);
      // Enforce Exotel Voicebot custom query string max length (800 chars)
      if (qs.toString().length > 760) {
        qs.delete(key);
        break;
      }
    }

    const sep = baseBotUrl.includes('?') ? '&' : '?';
    const resolvedUrl = qs.toString() ? `${baseBotUrl}${sep}${qs.toString()}` : baseBotUrl;

    return NextResponse.json({ url: resolvedUrl }, { status: 200 });
  } catch (error: any) {
    console.error('[ExotelVoicebotUrl] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to resolve voicebot URL' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleResolveUrl(req);
}

export async function POST(req: NextRequest) {
  return handleResolveUrl(req);
}
