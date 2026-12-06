/**
 * Safely parse a scheduled date string, normalizing 2-digit years to 2000+.
 */
export function parseSafeScheduledDate(rawDate: any): Date | null {
  if (!rawDate) return null;
  const d = new Date(rawDate);
  if (isNaN(d.getTime())) return null;
  if (d.getFullYear() < 100) {
    d.setFullYear(2000 + d.getFullYear());
  }
  return d;
}

/**
 * Determine whether the customer's phone number is released/visible to the driver.
 * Matches Driver App visibility rules:
 * 1. Explicitly released by admin (`customerPhoneReleased === true`)
 * 2. Driver is already en-route, on trip, or completed
 * 3. Auto-released within 5 hours before pickup (up to 4 hours after)
 */
export function isBookingPhoneReleased(booking: any): boolean {
  if (!booking) return false;
  if (Boolean(booking.customerPhoneReleased)) return true;
  if (['DRIVER_EN_ROUTE', 'TRIP_STARTED', 'ON_TRIP', 'COMPLETED'].includes(booking.status)) {
    return true;
  }
  if (!booking.scheduledAt) return false;
  const schedDate = parseSafeScheduledDate(booking.scheduledAt);
  if (!schedDate || isNaN(schedDate.getTime())) return false;
  const now = new Date();
  const diffHours = (schedDate.getTime() - now.getTime()) / (1000 * 60 * 60);
  return diffHours <= 5 && diffHours >= -4;
}
