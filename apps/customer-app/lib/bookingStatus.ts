import { BookingStatus } from '@kandy-cabs/shared';

const NON_CANCELLABLE_STATUSES = new Set<string>([
  BookingStatus.TRIP_STARTED,
  BookingStatus.TRIP_COMPLETED,
  BookingStatus.CANCELLED,
  'TRIP_IN_PROGRESS',
  'IN_PROGRESS',
  'ON_TRIP',
  'COMPLETED',
  'TRIP_ENDED',
]);

/**
 * Returns true only while a booking has not yet started, completed, or been cancelled.
 * Guards against all active/in-progress status aliases and started trip timestamps/events.
 */
export function canCustomerCancelRide(booking: any): boolean {
  if (!booking) return false;
  const normalizedStatus = String(booking.status || '').trim().toUpperCase();
  if (NON_CANCELLABLE_STATUSES.has(normalizedStatus)) {
    return false;
  }
  if (booking.actualStartedAt || booking.completedAt) {
    return false;
  }
  if (
    Array.isArray(booking.tripEvents) &&
    booking.tripEvents.some(
      (evt: any) => evt?.type === 'TRIP_STARTED' || evt?.type === 'TRIP_COMPLETED'
    )
  ) {
    return false;
  }
  return true;
}
