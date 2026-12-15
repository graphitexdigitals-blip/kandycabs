import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { findVoiceContext } from '@/lib/exotel-voice';

export const dynamic = 'force-dynamic';

/**
 * Exotel StatusCallback receiver for completed/missed outbound AI voice reminder calls.
 */
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text().catch(() => '');
    let payload: Record<string, any> = {};
    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = Object.fromEntries(new URLSearchParams(raw).entries());
      }
    }

    const callSid = payload.CallSid || payload.Sid || null;
    const status = payload.Status || payload.CallStatus || 'unknown';
    const customField = payload.CustomField || null;
    const duration = payload.ConversationDuration || payload.Duration || null;
    const recordingUrl = payload.RecordingUrl || null;
    const phone = payload.To || payload.From || null;

    const ctx = await findVoiceContext({ callSid, contextId: customField, phone });

    await prisma.auditLog.create({
      data: {
        action: 'EXOTEL_VOICE_STATUS',
        entityType: 'ExotelVoiceCall',
        entityId: ctx?.bookingId || customField || callSid || 'unknown',
        reason: JSON.stringify({
          callSid,
          customField,
          bookingRef: ctx?.bookingRef || null,
          eventType: ctx?.event_type || null,
          preferredLanguage: ctx?.preferred_language || null,
          status,
          duration,
          recordingUrl,
          phone,
          receivedAt: new Date().toISOString(),
        }),
      },
    }).catch(() => {});

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    console.error('[ExotelStatusCallback] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Status callback error' },
      { status: 500 }
    );
  }
}
