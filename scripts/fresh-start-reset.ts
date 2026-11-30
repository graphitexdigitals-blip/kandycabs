import { prisma } from '../packages/db/src/index';

async function main() {
  console.log('🚀 Initiating Fresh Start Database & Payment Ledger Reset...\n');

  // 1. Delete all Booking related tables
  console.log('1. Deleting all Payment and Trip records...');
  const delPayments = await prisma.payment.deleteMany({});
  console.log(`   - Deleted ${delPayments.count} Payment records`);

  const delTripTracking = await prisma.tripTracking.deleteMany({});
  console.log(`   - Deleted ${delTripTracking.count} TripTracking records`);

  const delTripEvents = await prisma.tripEvent.deleteMany({});
  console.log(`   - Deleted ${delTripEvents.count} TripEvent records`);

  const delDispatches = await prisma.bookingDispatch.deleteMany({});
  console.log(`   - Deleted ${delDispatches.count} BookingDispatch records`);

  const delBookings = await prisma.booking.deleteMany({});
  console.log(`   - Deleted ${delBookings.count} Booking records`);

  // 2. Unassign drivers from vehicles & delete non-template vehicles
  console.log('2. Resetting vehicles to clean fleet templates...');
  await prisma.vehicle.updateMany({
    data: { driverId: null },
  });

  const templatePlates = [
    'KA-01-HB-1001',
    'KA-01-SD-2002',
    'KA-01-SV-3003',
    'KA-01-SP-4004',
    'KA-01-TT-5005',
  ];

  const delExtraVehicles = await prisma.vehicle.deleteMany({
    where: {
      OR: [
        { plateNumber: { notIn: templatePlates } },
        { id: { in: ['cmx0l7c55002cav461fmst864'] } }, // duplicate sedan plate
      ],
    },
  });
  console.log(`   - Cleaned up ${delExtraVehicles.count} extra/custom vehicles`);

  // 3. Delete Drivers and Customers
  console.log('3. Deleting all Customer and Driver profiles...');
  const delCustomers = await prisma.customer.deleteMany({});
  console.log(`   - Deleted ${delCustomers.count} Customer profiles`);

  const delDrivers = await prisma.driver.deleteMany({});
  console.log(`   - Deleted ${delDrivers.count} Driver profiles`);

  // 4. Delete non-admin Users
  console.log('4. Deleting test users (preserving Master Admin)...');
  const delUsers = await prisma.user.deleteMany({
    where: {
      phone: { not: '+919999999999' },
    },
  });
  console.log(`   - Deleted ${delUsers.count} non-admin Users`);

  // Ensure Master Admin exists and is clean
  await prisma.user.upsert({
    where: { phone: '+919999999999' },
    update: {
      fullName: 'Master Admin',
      roles: ['ADMIN'],
    },
    create: {
      phone: '+919999999999',
      fullName: 'Master Admin',
      roles: ['ADMIN'],
    },
  });
  console.log('   - Verified Master Admin (+919999999999)');

  // 5. Clear all Audit Logs (Payouts, Settlements, Actions)
  console.log('5. Clearing all Audit Logs & OTP verifications...');
  const delAudit = await prisma.auditLog.deleteMany({});
  console.log(`   - Deleted ${delAudit.count} AuditLog records`);

  const delOtp = await prisma.otpVerification.deleteMany({});
  console.log(`   - Deleted ${delOtp.count} OtpVerification records`);

  const delAnalytics = await prisma.analyticsEvent.deleteMany({});
  console.log(`   - Deleted ${delAnalytics.count} AnalyticsEvent records`);

  const delVisitor = await prisma.visitorSession.deleteMany({});
  console.log(`   - Deleted ${delVisitor.count} VisitorSession records`);

  // 6. Reset System Settings ledger (Razorpay / RazorpayX driver balances, fines, deposits)
  console.log('6. Resetting driver deposits & fines ledger to empty...');
  await prisma.systemSetting.upsert({
    where: { key: 'driver_deposits_fines_ledger' },
    update: { value: [] },
    create: { key: 'driver_deposits_fines_ledger', value: [] },
  });
  console.log('   - Cleared driver_deposits_fines_ledger in SystemSetting to []');

  // 7. Verify final counts
  console.log('\n--- Final Database Status ---');
  const countUsers = await prisma.user.count();
  const countCustomers = await prisma.customer.count();
  const countDrivers = await prisma.driver.count();
  const countBookings = await prisma.booking.count();
  const countPayments = await prisma.payment.count();
  const countVehicles = await prisma.vehicle.count();

  console.log({
    users: countUsers,
    customers: countCustomers,
    drivers: countDrivers,
    bookings: countBookings,
    payments: countPayments,
    vehicles: countVehicles,
  });

  console.log('\n✅ Fresh start completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Error during reset:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
