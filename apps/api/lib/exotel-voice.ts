import fs from 'fs';
import path from 'path';
import { prisma } from '@kandy-cabs/db';

export type SupportedVoiceLang = 'en' | 'kn' | 'hi';
export type VoiceReminderEventType = 'BOOKING_CONFIRMED' | 'BOOKING_CANCELLED' | 'TRIP_STARTED';

export interface ExotelConfig {
  enabled: boolean;
  accountSid: string;
  apiKey: string;
  apiToken: string;
  subdomain: string;
  flowHost: string;
  callerId: string;
  voicebotAppId: string;
  botEndpointUrl: string;
  apiPublicUrl: string;
}

export interface VoiceCallContext {
  contextId: string;
  callSid?: string | null;
  bookingId: string;
  bookingRef: string;
  customerPhone: string;
  phone10: string;
  event_type: VoiceReminderEventType;
  preferred_language: string; // 'English' | 'Kannada' | 'Hindi'
  preferred_language_code: SupportedVoiceLang; // 'en' | 'kn' | 'hi'
  customer_name: string;
  trip_type: string;
  pickup_address: string;
  drop_address: string;
  scheduled_time: string;
  vehicle_category: string;
  driver_assigned: boolean;
  driver_name: string;
  vehicle_model: string;
  plate_number: string;
  trip_otp: string;
  total_fare: string;
  advance_paid: string;
  balance_due: string;
  advance_payment_status: 'PAID' | 'PENDING';
  advance_received: boolean;
  payment_summary: string;
  distance_km: string;
  passengers: string;
  cancellation_reason: string;
  refund_amount: string;
  refund_timeline: string;
  refund_message: string;
  spoken_message: string;
  support_phone: string;
  createdAt: string;
}

const CONTEXT_SETTING_KEY = 'exotel_voice_contexts';
const MAX_STORED_CONTEXTS = 100;

const globalForExotelLock = globalThis as unknown as {
  __kandyExotelCallLock?: Map<string, number>;
  __kandyVoiceContextCache?: VoiceCallContext[];
};
const inFlightCallLock =
  globalForExotelLock.__kandyExotelCallLock ||
  (globalForExotelLock.__kandyExotelCallLock = new Map<string, number>());

function getMemoryContexts(): VoiceCallContext[] | null {
  return Array.isArray(globalForExotelLock.__kandyVoiceContextCache)
    ? globalForExotelLock.__kandyVoiceContextCache
    : null;
}

function setMemoryContexts(list: VoiceCallContext[]): void {
  globalForExotelLock.__kandyVoiceContextCache = list.slice(0, MAX_STORED_CONTEXTS);
}

function readEnvFileValues(): Record<string, string> {
  const candidates = [
    path.resolve(process.cwd(), 'apps/api/.env'),
    path.resolve(process.cwd(), '.env'),
  ];
  const result: Record<string, string> = {};

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1).trim();
        }
        if (key && val !== '') {
          result[key] = val;
        }
      }
      if (result.EXOTEL_API_KEY) break;
    } catch {
      // ignore disk env read errors
    }
  }
  return result;
}

/**
 * Reads Exotel Voicebot configuration live from apps/api/.env (falling back to process.env).
 */
export function getExotelConfig(): ExotelConfig {
  const disk = readEnvFileValues();
  const pick = (key: string, fallback = '') =>
    (disk[key] ?? process.env[key] ?? fallback).trim();

  const accountSid = pick('EXOTEL_ACCOUNT_SID');
  const apiKey = pick('EXOTEL_API_KEY');
  const apiToken = pick('EXOTEL_API_TOKEN');
  const subdomain = pick('EXOTEL_SUBDOMAIN', 'api.exotel.com').replace(/^https?:\/\//i, '');
  const flowHost = pick('EXOTEL_FLOW_HOST', 'my.exotel.com').replace(/^https?:\/\//i, '');
  const callerId = pick('EXOTEL_CALLER_ID');
  const voicebotAppId = pick('EXOTEL_VOICEBOT_APP_ID');
  const botEndpointUrl = pick('EXOTEL_BOT_ENDPOINT_URL');
  const apiPublicUrl = pick('API_PUBLIC_URL', 'https://api.kandycabs.com').replace(/\/+$/, '');
  const enabledFlag = pick('EXOTEL_ENABLED', 'true').toLowerCase();

  const enabled =
    enabledFlag !== 'false' &&
    enabledFlag !== '0' &&
    Boolean(accountSid && apiKey && apiToken && callerId && voicebotAppId);

  return {
    enabled,
    accountSid,
    apiKey,
    apiToken,
    subdomain,
    flowHost,
    callerId,
    voicebotAppId,
    botEndpointUrl,
    apiPublicUrl,
  };
}

export function normalizePreferredLanguage(raw?: string | null): SupportedVoiceLang {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'kn' || clean.startsWith('kn-') || clean.includes('kannada')) return 'kn';
  if (clean === 'hi' || clean.startsWith('hi-') || clean.includes('hindi')) return 'hi';
  return 'en';
}

export function getVoiceLanguageName(code: SupportedVoiceLang): string {
  if (code === 'kn') return 'Kannada';
  if (code === 'hi') return 'Hindi';
  return 'English';
}

/**
 * Stores customer preferredLanguage in Customer.savedAddresses.preferredLanguage without touching other metadata.
 */
export async function syncCustomerPreferredLanguage(
  customerId?: string | null,
  rawLang?: string | null
): Promise<SupportedVoiceLang | null> {
  if (!customerId || !rawLang) return null;
  const normalized = normalizePreferredLanguage(rawLang);
  try {
    const existing = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { savedAddresses: true },
    });
    if (!existing) return normalized;

    const currentSaved =
      existing.savedAddresses && typeof existing.savedAddresses === 'object'
        ? (existing.savedAddresses as Record<string, any>)
        : {};

    if (currentSaved.preferredLanguage === normalized) {
      return normalized;
    }

    await prisma.customer.update({
      where: { id: customerId },
      data: {
        savedAddresses: {
          ...currentSaved,
          preferredLanguage: normalized,
        },
      },
    });
    return normalized;
  } catch (err) {
    console.warn('[ExotelVoice] Failed to sync preferredLanguage:', err);
    return normalized;
  }
}

async function readStoredContexts(): Promise<VoiceCallContext[]> {
  const mem = getMemoryContexts();
  if (mem && mem.length > 0) {
    return mem;
  }
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: CONTEXT_SETTING_KEY },
    });
    if (row && Array.isArray(row.value)) {
      const parsed = row.value as unknown as VoiceCallContext[];
      setMemoryContexts(parsed);
      return parsed;
    }
  } catch (err) {
    console.warn('[ExotelVoice] Failed reading context store:', err);
  }
  return [];
}

async function saveVoiceContext(ctx: VoiceCallContext): Promise<void> {
  const base = getMemoryContexts() ?? (await readStoredContexts());
  const filtered = base.filter((c) => c.contextId !== ctx.contextId);
  const next = [ctx, ...filtered].slice(0, MAX_STORED_CONTEXTS);
  setMemoryContexts(next);
  try {
    await prisma.systemSetting.upsert({
      where: { key: CONTEXT_SETTING_KEY },
      update: { value: next as any },
      create: { key: CONTEXT_SETTING_KEY, value: next as any },
    });
  } catch (err) {
    console.warn('[ExotelVoice] Failed saving context:', err);
  }
}

export async function attachCallSidToContext(contextId: string, callSid: string): Promise<void> {
  const base = getMemoryContexts() ?? (await readStoredContexts());
  const updated = base.map((c) => (c.contextId === contextId ? { ...c, callSid } : c));
  setMemoryContexts(updated);
  try {
    await prisma.systemSetting.upsert({
      where: { key: CONTEXT_SETTING_KEY },
      update: { value: updated as any },
      create: { key: CONTEXT_SETTING_KEY, value: updated as any },
    });
  } catch (err) {
    console.warn('[ExotelVoice] Failed attaching CallSid to context:', err);
  }
}

function matchVoiceContext(
  contexts: VoiceCallContext[],
  lookup: {
    callSid?: string | null;
    contextId?: string | null;
    bookingRef?: string | null;
    phone?: string | null;
  }
): VoiceCallContext | null {
  if (lookup.callSid) {
    const bySid = contexts.find((c) => c.callSid === lookup.callSid);
    if (bySid) return bySid;
  }
  if (lookup.contextId) {
    const byId = contexts.find((c) => c.contextId === lookup.contextId);
    if (byId) return byId;
  }
  if (lookup.bookingRef) {
    const cleanRef = lookup.bookingRef.trim().toLowerCase();
    const byRef = contexts.find((c) => c.bookingRef.toLowerCase() === cleanRef);
    if (byRef) return byRef;
  }
  if (lookup.phone) {
    const phone10 = lookup.phone.replace(/\D/g, '').slice(-10);
    if (phone10.length === 10) {
      const byPhone = contexts.find((c) => c.phone10 === phone10);
      if (byPhone) return byPhone;
    }
  }
  return null;
}

export async function findVoiceContext(lookup: {
  callSid?: string | null;
  contextId?: string | null;
  bookingRef?: string | null;
  phone?: string | null;
}): Promise<VoiceCallContext | null> {
  const mem = getMemoryContexts();
  if (mem) {
    const hit = matchVoiceContext(mem, lookup);
    if (hit) return hit;
  }
  // Cache miss or fresh server boot: reload from Postgres
  globalForExotelLock.__kandyVoiceContextCache = undefined;
  const contexts = await readStoredContexts();
  return matchVoiceContext(contexts, lookup);
}

function shortLocation(addr?: string | null): string {
  if (!addr) return 'Specified Location';
  const parts = String(addr)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(', ') || String(addr).trim();
}

function formatScheduledTimeForVoice(dateValue?: Date | string | null): string {
  if (!dateValue) return 'Scheduled time';
  const d = new Date(dateValue);
  if (isNaN(d.getTime())) return 'Scheduled time';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatExotelDialNumber(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return null;
  // Exotel India outbound Calls/connect expects 10-digit STD-prefixed `0XXXXXXXXXX` or E.164
  return `0${digits}`;
}

/**
 * Triggers an automated Exotel Voicebot call in the customer's preferred language (en / kn / hi).
 * Runs safely without throwing so booking/trip mutations never fail due to telephony issues.
 */
export async function triggerExotelVoiceReminder(params: {
  eventType: VoiceReminderEventType;
  bookingId: string;
  preferredLanguageOverride?: string | null;
  cancellationReason?: string | null;
  refundAmount?: number | null;
}): Promise<{ dispatched: boolean; reason?: string; callSid?: string | null; contextId?: string }> {
  const cfg = getExotelConfig();
  if (!cfg.enabled) {
    return { dispatched: false, reason: 'Exotel voice reminders disabled or missing config' };
  }

  try {
    const { eventType, bookingId, preferredLanguageOverride, cancellationReason, refundAmount } = params;

    // Deduplicate reminder calls (24h for BOOKING_CONFIRMED & TRIP_STARTED, 2m otherwise)
    const dedupMs =
      eventType === 'BOOKING_CONFIRMED' || eventType === 'TRIP_STARTED'
        ? 24 * 60 * 60 * 1000
        : 2 * 60 * 1000;
    const memKey = `${eventType}:${bookingId}`;
    const nowMs = Date.now();
    const prevLockedAt = inFlightCallLock.get(memKey);
    if (prevLockedAt && nowMs - prevLockedAt < dedupMs) {
      return { dispatched: false, reason: `In-memory lock active for ${memKey}` };
    }
    inFlightCallLock.set(memKey, nowMs);

    // Deduplicate identical reminder calls across restarts (24h for BOOKING_CONFIRMED, 2m otherwise)
    const actionKey = `EXOTEL_VOICE_${eventType}`;
    const dedupSince = new Date(nowMs - dedupMs);
    const recentDup = await prisma.auditLog.findFirst({
      where: {
        entityType: 'ExotelVoiceCall',
        entityId: bookingId,
        action: actionKey,
        createdAt: { gte: dedupSince },
        NOT: {
          reason: { contains: '"ok":false' },
        },
      },
    });
    if (recentDup) {
      return { dispatched: false, reason: `Deduplicated ${actionKey} for booking ${bookingId}` };
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        customer: {
          include: {
            user: { select: { id: true, fullName: true, phone: true } },
          },
        },
        assignedDriver: {
          include: {
            user: { select: { fullName: true, phone: true } },
            vehicles: {
              where: { deletedAt: null },
              select: { category: true, plateNumber: true },
              take: 1,
            },
          },
        },
        tripEvents: {
          where: { type: 'BOOKING_CREATED' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!booking) {
      inFlightCallLock.delete(memKey);
      return { dispatched: false, reason: 'Booking not found' };
    }

    const createdPayload = (booking.tripEvents?.[0]?.payloadJson as any) || {};
    const isAdminCreated =
      createdPayload.source === 'admin-panel' || Boolean(createdPayload.bookedByAdmin);

    // Skip BOOKING_CONFIRMED call for soft-deleted/abandoned checkouts or unpaid non-admin bookings
    if (
      eventType === 'BOOKING_CONFIRMED' &&
      (booking.deletedAt !== null || (!isAdminCreated && booking.advancePaymentStatus !== 'PAID'))
    ) {
      inFlightCallLock.delete(memKey);
      return {
        dispatched: false,
        reason: `Skipped BOOKING_CONFIRMED call (advancePaymentStatus=${booking.advancePaymentStatus}, admin=${isAdminCreated})`,
      };
    }

    const rawCustomerPhone =
      createdPayload.passengerPhone || booking.customer?.user?.phone || '';
    const dialNumber = formatExotelDialNumber(rawCustomerPhone);

    if (!dialNumber) {
      inFlightCallLock.delete(memKey);
      return { dispatched: false, reason: 'Invalid customer phone number' };
    }

    const phone10 = dialNumber.slice(-10);
    const savedPref = (booking.customer?.savedAddresses as any)?.preferredLanguage;
    const langCode = normalizePreferredLanguage(preferredLanguageOverride || savedPref);
    const langName = getVoiceLanguageName(langCode);

    const customerName =
      (createdPayload.passengerName && String(createdPayload.passengerName).trim()) ||
      (booking.customer?.user?.fullName &&
      booking.customer.user.fullName !== 'Kandy Customer' &&
      booking.customer.user.fullName !== 'Valued Customer'
        ? booking.customer.user.fullName.trim()
        : 'Valued Guest');

    const vehicleCategory = String(
      createdPayload.selectedVehicleName ||
        createdPayload.fleetName ||
        createdPayload.category ||
        booking.assignedDriver?.vehicles?.[0]?.category ||
        'Cab'
    );

    const hasAssignedDriver = Boolean(booking.assignedDriver?.user?.fullName);
    const driverName = booking.assignedDriver?.user?.fullName?.trim() || '';
    const plateNumber = booking.assignedDriver?.vehicles?.[0]?.plateNumber || '';
    const bookingRef = booking.humanReadableRef || booking.id;
    const contextId = `kc_${eventType.slice(0, 4).toLowerCase()}_${Date.now()}_${phone10.slice(-4)}`;

    const isAdvancePaid = booking.advancePaymentStatus === 'PAID';
    const totalFareNum = booking.estimatedFare ? Math.round(Number(booking.estimatedFare)) : 0;
    const actualAdvancePaidNum =
      isAdvancePaid && booking.advanceAmount ? Math.round(Number(booking.advanceAmount)) : 0;
    const balanceDueNum = Math.round(Number(booking.balanceAmount || 0));

    const paymentSummary = isAdvancePaid
      ? balanceDueNum > 0
        ? `Advance payment of ₹${actualAdvancePaidNum} is received, and remaining balance of ₹${balanceDueNum} is due after the trip ends.`
        : `Full payment of ₹${totalFareNum || actualAdvancePaidNum} has been received.`
      : `Advance payment is not received yet. Kindly pay ₹${balanceDueNum || totalFareNum} after the trip ends.`;

    const rawTripType = String(booking.tripType || 'ONEWAY').toUpperCase();
    const isLocalRental = rawTripType === 'LOCAL' || rawTripType === 'LOCAL_RENTAL';
    const localHrsMatch = String(booking.dropAddress || '').match(/(\d+)\s*(?:hr|hrs|hour|hours)/i);
    const localPackageHours =
      createdPayload.packageHours || (localHrsMatch ? localHrsMatch[1] : null);
    const formattedTripType = isLocalRental
      ? localPackageHours
        ? `Local Rental ${localPackageHours} Hours Package`
        : 'Local Rental'
      : String(booking.tripType || 'ONEWAY');

    const spokenDriverPart = driverName
      ? `driver ${driverName}`
      : 'your assigned driver';
    const spokenVehiclePart = plateNumber
      ? ` in ${vehicleCategory}, vehicle number ${plateNumber}`
      : vehicleCategory && vehicleCategory !== 'Cab'
      ? ` in ${vehicleCategory}`
      : '';

    const spokenMessage =
      eventType === 'TRIP_STARTED'
        ? `Hi ${customerName}, your Kandy Cabs ${spokenDriverPart} has started the trip for booking ${bookingRef}${spokenVehiclePart}. Please be ready.`
        : eventType === 'BOOKING_CANCELLED'
        ? `Hi ${customerName}, update from Kandy Cabs: your booking ${bookingRef} has been cancelled. ${
            typeof refundAmount === 'number' && refundAmount > 0
              ? `Your refund of ₹${Math.round(refundAmount)} will be processed within 24 to 48 hours to your original payment method.`
              : 'No refund applies per cancellation policy.'
          }`
        : `Hi ${customerName}, thank you for booking with Kandy Cabs. Your booking ${bookingRef}, ${formattedTripType} ${vehicleCategory}${
            createdPayload.passengers ? ` for ${createdPayload.passengers} passengers` : ''
          } is confirmed for ${formatScheduledTimeForVoice(booking.scheduledAt)} from ${shortLocation(
            booking.pickupAddress
          )}${isLocalRental ? '' : ` to ${shortLocation(booking.dropAddress)}`}${
            booking.distanceKm ? `, ${Math.round(Number(booking.distanceKm))} km` : ''
          }.${totalFareNum > 0 ? ` Total fare is ₹${totalFareNum}.` : ''} ${paymentSummary}${
            booking.pickupOtp ? ` Your pickup OTP is ${booking.pickupOtp}.` : ''
          }`;

    const context: VoiceCallContext = {
      contextId,
      bookingId: booking.id,
      bookingRef,
      customerPhone: `+91${phone10}`,
      phone10,
      event_type: eventType,
      preferred_language: langName,
      preferred_language_code: langCode,
      customer_name: customerName,
      trip_type: formattedTripType,
      pickup_address: shortLocation(booking.pickupAddress),
      drop_address: isLocalRental ? '' : shortLocation(booking.dropAddress),
      scheduled_time: formatScheduledTimeForVoice(booking.scheduledAt),
      vehicle_category: vehicleCategory,
      driver_assigned: hasAssignedDriver,
      driver_name: driverName,
      vehicle_model: vehicleCategory,
      plate_number: plateNumber,
      trip_otp: String(booking.pickupOtp || ''),
      total_fare: totalFareNum > 0 ? `₹${totalFareNum}` : '',
      advance_paid: isAdvancePaid ? `₹${actualAdvancePaidNum}` : '₹0',
      balance_due: balanceDueNum > 0 ? `₹${balanceDueNum}` : '₹0 (Fully Paid)',
      advance_payment_status: isAdvancePaid ? 'PAID' : 'PENDING',
      advance_received: isAdvancePaid,
      payment_summary: paymentSummary,
      distance_km: booking.distanceKm ? `${Math.round(Number(booking.distanceKm))} km` : '',
      passengers: createdPayload.passengers ? String(createdPayload.passengers) : '',
      cancellation_reason: cancellationReason ? String(cancellationReason).trim() : '',
      refund_amount:
        typeof refundAmount === 'number' && refundAmount > 0 ? `₹${Math.round(refundAmount)}` : '',
      refund_timeline:
        typeof refundAmount === 'number' && refundAmount > 0 ? '24 to 48 hours' : '',
      refund_message:
        typeof refundAmount === 'number' && refundAmount > 0
          ? `Your refund of ₹${Math.round(refundAmount)} will be processed within 24 to 48 hours to your original payment method.`
          : '',
      spoken_message: spokenMessage,
      support_phone: '+91 90080 90090',
      createdAt: new Date().toISOString(),
    };

    await saveVoiceContext(context);

    // Log audit entry early (acts as idempotency lock across concurrent calls)
    const auditLog = await prisma.auditLog.create({
      data: {
        actorUserId: booking.customer?.user?.id || null,
        action: actionKey,
        entityType: 'ExotelVoiceCall',
        entityId: booking.id,
        reason: JSON.stringify({
          contextId,
          bookingRef,
          to: dialNumber,
          preferredLanguage: langName,
          preferredLanguageCode: langCode,
          status: 'INITIATING',
        }),
      },
    });

    const exotelUrl = `https://${cfg.subdomain}/v1/Accounts/${cfg.accountSid}/Calls/connect.json`;
    const flowUrl = `http://${cfg.flowHost}/${cfg.accountSid}/exoml/start_voice/${cfg.voicebotAppId}`;

    const form = new URLSearchParams();
    form.set('From', dialNumber);
    form.set('CallerId', cfg.callerId);
    form.set('Url', flowUrl);
    form.set('CallType', 'trans');
    form.set('CustomField', contextId);
    form.set('StatusCallback', `${cfg.apiPublicUrl}/api/webhooks/exotel/status`);
    form.append('StatusCallbackEvents[0]', 'terminal');

    const authHeader = Buffer.from(`${cfg.apiKey}:${cfg.apiToken}`).toString('base64');

    const res = await fetch(exotelUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      cache: 'no-store',
    });

    const responseText = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      parsed = { raw: responseText };
    }

    const callSid: string | null = parsed?.Call?.Sid || null;
    if (callSid) {
      await attachCallSidToContext(contextId, callSid);
    }

    await prisma.auditLog.update({
      where: { id: auditLog.id },
      data: {
        reason: JSON.stringify({
          contextId,
          callSid,
          bookingRef,
          to: dialNumber,
          callerId: cfg.callerId,
          appId: cfg.voicebotAppId,
          preferredLanguage: langName,
          preferredLanguageCode: langCode,
          httpStatus: res.status,
          ok: res.ok,
          exotelStatus: parsed?.Call?.Status || (res.ok ? 'queued' : 'failed'),
          errorMessage: !res.ok ? parsed?.RestException?.Message || responseText.slice(0, 250) : undefined,
        }),
      },
    }).catch(() => {});

    if (!res.ok) {
      inFlightCallLock.delete(memKey);
      console.warn('[ExotelVoice] Call API returned non-OK:', res.status, responseText);
      return {
        dispatched: false,
        reason: parsed?.RestException?.Message || `Exotel HTTP ${res.status}`,
        callSid,
        contextId,
      };
    }

    return { dispatched: true, callSid, contextId };
  } catch (err: any) {
    inFlightCallLock.delete(`${params.eventType}:${params.bookingId}`);
    console.warn('[ExotelVoice] Failed triggering reminder call:', err?.message || err);
    return { dispatched: false, reason: err?.message || 'Unexpected error' };
  }
}
