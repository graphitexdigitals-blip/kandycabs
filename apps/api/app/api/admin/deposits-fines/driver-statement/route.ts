import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { BookingStatus } from '@kandy-cabs/shared';
import { callRazorpayX, getRazorpayXConfig } from '@/lib/razorpayx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const driverId = searchParams.get('driverId');

    // 1. Fetch all drivers for the selector dropdown
    const allDbDrivers = await prisma.driver.findMany({
      where: { deletedAt: null },
      include: {
        user: { select: { id: true, fullName: true, phone: true } },
        vehicles: {
          where: { deletedAt: null },
          select: { id: true, category: true, plateNumber: true },
        },
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    const driversList = allDbDrivers.map((d) => {
      const rawPhone = d.payoutPhone || d.user?.phone || '';
      return {
        id: d.id,
        userId: d.userId,
        name: d.user?.fullName || 'Driver',
        phone: d.user?.phone || '',
        phone10: rawPhone.replace(/\D/g, '').slice(-10),
        plateNumber: d.vehicles?.[0]?.plateNumber || 'No Vehicle',
        category: d.vehicles?.[0]?.category || 'SEDAN',
        payoutMethod: d.payoutMethod || 'BANK',
        bankHolderName: d.bankAccountHolderName || d.user?.fullName || '',
        bankAccountNumber: d.bankAccountNumber || '',
        bankIfsc: d.bankIfsc || '',
        bankName: d.bankName || 'Bank Account',
        payoutUpiId: d.payoutUpiId || '',
        fundAccountId: d.fundAccountId || '',
        verificationStatus: d.verificationStatus || 'VERIFIED',
      };
    });

    if (driversList.length === 0) {
      return NextResponse.json({
        success: true,
        drivers: [],
        selectedDriver: null,
        summary: {
          grossTripEarnings: 0,
          settledPayouts: 0,
          totalCashCollected: 0,
          securityDepositHeld: 0,
          totalFines: 0,
          pendingFines: 0,
          availableBalance: 0,
          pendingTransferAmount: 0,
          totalCompletedTrips: 0,
        },
        history: [],
        counts: { all: 0, trips: 0, settlements: 0, fines: 0, deposits: 0 },
      });
    }

    const activeDriver = driverId
      ? driversList.find((d) => d.id === driverId) || driversList[0]
      : driversList[0];

    // 2. Fetch all completed bookings assigned to this driver
    let completedBookings: any[] = [];
    try {
      completedBookings = await prisma.booking.findMany({
        where: {
          assignedDriverId: activeDriver.id,
          status: BookingStatus.TRIP_COMPLETED,
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        include: {
          customer: {
            include: {
              user: { select: { fullName: true, phone: true } },
            },
          },
          payments: {
            where: { type: 'BALANCE' },
            select: { amount: true, paymentMethod: true, status: true },
          },
          tripEvents: {
            where: { type: 'TRIP_COMPLETED' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { payloadJson: true },
          },
        },
      });
    } catch (e) {
      console.warn('Could not query driver bookings:', e);
    }

    // 3. Fetch global ledger records (fines, deposits, settlements)
    let allLedgerRecords: any[] = [];
    try {
      const rows = (await prisma.$queryRawUnsafe(`
        SELECT "value" FROM "SystemSetting" WHERE "key" = 'driver_deposits_fines_ledger' LIMIT 1;
      `)) as any[];
      if (rows && rows.length > 0 && rows[0].value) {
        allLedgerRecords = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
      }
    } catch (e) {
      console.warn('Could not load ledger from SystemSetting:', e);
    }

    // Filter real ledger records for this driver (exclude drv-demo-* seed rows)
    const driverLedgerRecords = allLedgerRecords.filter((r) => {
      if (String(r.driverId || '').startsWith('drv-demo-')) return false;
      if (r.driverId === activeDriver.id) return true;
      const rPhone10 = r.driverPhone ? String(r.driverPhone).replace(/\D/g, '').slice(-10) : '';
      return Boolean(activeDriver.phone10 && rPhone10 && activeDriver.phone10 === rPhone10);
    });

    // 4. Compute Totals (exact same formula as Driver App wallet):
    // A. Gross Earnings & Cash Collected from completed trips
    let grossTripEarnings = 0;
    let tripsSettledSum = 0;
    let totalCashCollected = 0;
    const tripTransactions: any[] = [];
    const cashTransactions: any[] = [];

    completedBookings.forEach((b) => {
      const distanceKm = Number(b.actualDistanceKm || b.distanceKm || 0);
      const isReasonableDistance = distanceKm > 0 && distanceKm <= 5000;
      const rawPayee = Number(b.driverPayeeAmount || 0);
      const allowance = Number(b.driverAllowance || 0);
      const totalPayout = rawPayee + allowance;

      grossTripEarnings += totalPayout;
      if (b.driverPaymentStatus === 'PAID') {
        tripsSettledSum += totalPayout;
      }

      let cashCollectedForTrip = 0;
      const cashPayments = (b.payments || []).filter(
        (p: any) => p.paymentMethod === 'CASH' && p.status === 'PAID'
      );
      if (cashPayments.length > 0) {
        cashCollectedForTrip = cashPayments.reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
      } else if (b.tripEvents?.[0]?.payloadJson) {
        const rawEv =
          typeof b.tripEvents[0].payloadJson === 'string'
            ? JSON.parse(b.tripEvents[0].payloadJson)
            : b.tripEvents[0].payloadJson;
        if (rawEv?.paymentMethod === 'CASH') {
          cashCollectedForTrip = Number(rawEv.totalBalanceCollected || 0);
        }
      }
      totalCashCollected += cashCollectedForTrip;

      const txDate = b.scheduledAt || b.createdAt;

      tripTransactions.push({
        id: `TX-TRIP-${b.id}`,
        type: 'EARNING',
        category: 'TRIP_PAYOUT',
        title: `Trip Earnings • ${b.humanReadableRef || 'KC-TRIP'}`,
        subtitle: `${b.pickupAddress?.split(',')[0] || 'Pickup'} → ${b.dropAddress?.split(',')[0] || 'Drop'}`,
        amount: totalPayout,
        bookingRef: b.humanReadableRef,
        date: txDate,
        status: b.driverPaymentStatus === 'PAID' ? 'SETTLED' : 'COMPLETED',
        distanceKm: isReasonableDistance ? distanceKm : undefined,
        fare: Number(b.estimatedFare || 0),
        allowance,
      });

      if (cashCollectedForTrip > 0) {
        cashTransactions.push({
          id: `TX-CASH-${b.id}`,
          type: 'SETTLEMENT',
          category: 'CASH_COLLECTED',
          title: `Cash Collected • ${b.humanReadableRef || 'KC-TRIP'}`,
          subtitle: 'Cash collected directly from passenger (deducted from wallet)',
          amount: -cashCollectedForTrip,
          bookingRef: b.humanReadableRef,
          date: txDate,
          status: 'PROCESSED',
          paymentMethod: 'CASH',
        });
      }
    });

    // B. Security Deposits
    let securityDepositHeld = 0;
    const depositTransactions: any[] = [];
    driverLedgerRecords
      .filter((r) => r.type === 'DEPOSIT')
      .forEach((r) => {
        const amt = Number(r.amount || 0);
        if (r.status === 'PAID' || r.status === 'DEDUCTED') {
          securityDepositHeld += amt;
        }
        depositTransactions.push({
          id: r.id,
          type: 'DEPOSIT',
          category: r.category || 'SECURITY_DEPOSIT',
          title: r.title,
          subtitle: r.remarks || 'Onboarding Escrow Deposit',
          amount: amt,
          date: r.createdAt,
          status: r.status,
          paymentMethod: r.paymentMethod,
        });
      });

    // C. Fines & Penalties
    let totalFines = 0;
    let pendingFines = 0;
    const fineTransactions: any[] = [];
    driverLedgerRecords
      .filter((r) => r.type === 'FINE')
      .forEach((r) => {
        const amt = Number(r.amount || 0);
        if (r.status !== 'WAIVED') {
          totalFines += amt;
          if (r.status === 'PENDING') pendingFines += amt;
        }
        fineTransactions.push({
          id: r.id,
          type: 'FINE',
          category: r.category || 'VIOLATION_PENALTY',
          title: r.title,
          subtitle: r.remarks || 'Driver Infraction Fine',
          amount: -amt,
          bookingRef: r.bookingRef,
          date: r.createdAt,
          status: r.status,
          waiverReason: r.waiverReason,
        });
      });

    // D. Settled / Withdrawn Payouts (strictly matching this driver's RazorpayX + AuditLog + Admin settlements)
    let rzpSettledPayouts = 0;
    let manualSettledPayouts = 0;
    let pendingTransferAmount = 0;
    const settlementTransactions: any[] = [];
    const seenStatementPayoutIds = new Set<string>();

    // Query AuditLog for driver mobile app withdrawals
    let driverPayoutLogs: any[] = [];
    try {
      driverPayoutLogs = await prisma.auditLog.findMany({
        where: { entityType: 'DriverPayout' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    } catch {}

    const localPayoutsMap = new Map<string, any>();
    driverPayoutLogs.forEach((log) => {
      try {
        if (!log.reason) return;
        const parsed = JSON.parse(log.reason);
        const pid = parsed.payoutId || log.entityId;
        if (pid && parsed.driverId === activeDriver.id) {
          localPayoutsMap.set(pid, parsed);
        }
      } catch {}
    });

    // Resolve this driver's RazorpayX contactId & fundAccountIds (same logic as /api/driver/wallet/withdraw)
    const { accountNumber } = getRazorpayXConfig();
    let contactId: string | null = null;
    const driverFaIds = new Set<string>();
    const faDetailsMap = new Map<string, any>();
    if (activeDriver.fundAccountId) {
      driverFaIds.add(activeDriver.fundAccountId);
    }

    if (accountNumber) {
      const searchRes = await callRazorpayX(`/v1/contacts?reference_id=DRV_${activeDriver.id}`, 'GET');
      if (searchRes.ok && searchRes.data?.items?.length > 0) {
        contactId = searchRes.data.items[0].id;
      } else if (activeDriver.phone10) {
        const phoneSearch = await callRazorpayX(`/v1/contacts?contact=${activeDriver.phone10}`, 'GET');
        if (phoneSearch.ok && phoneSearch.data?.items?.length > 0) {
          contactId = phoneSearch.data.items[0].id;
        }
      }

      if (contactId) {
        const faListRes = await callRazorpayX(`/v1/fund_accounts?contact_id=${contactId}`, 'GET');
        if (faListRes.ok && Array.isArray(faListRes.data?.items)) {
          faListRes.data.items.forEach((item: any) => {
            if (item.id) {
              driverFaIds.add(item.id);
              faDetailsMap.set(item.id, item);
            }
          });
        }
      }
    }

    const rzpRes = accountNumber
      ? await callRazorpayX(`/v1/payouts?account_number=${encodeURIComponent(accountNumber)}&count=100`, 'GET')
      : { ok: false, data: null };
    const rzpPayouts: any[] = rzpRes.ok && Array.isArray(rzpRes.data?.items) ? rzpRes.data.items : [];

    rzpPayouts.forEach((p) => {
      const notePhone10 = p.notes?.driverPhone ? String(p.notes.driverPhone).replace(/\D/g, '').slice(-10) : '';
      const isDriverPayout =
        (p.fund_account_id && driverFaIds.has(p.fund_account_id)) ||
        (contactId && (p.fund_account?.contact_id === contactId || p.contact_id === contactId)) ||
        p.notes?.driverId === activeDriver.id ||
        p.reference_id?.includes(activeDriver.id) ||
        p.reference_id?.includes(activeDriver.id.slice(-8)) ||
        localPayoutsMap.has(p.id) ||
        (driverFaIds.size === 0 &&
          ((activeDriver.phone10 && notePhone10 === activeDriver.phone10) ||
            (activeDriver.bankAccountNumber && p.fund_account?.bank_account?.account_number === activeDriver.bankAccountNumber)));

      if (!isDriverPayout) return;

      seenStatementPayoutIds.add(p.id);
      const amt = Number(p.amount) / 100;
      const rzpStatus = String(p.status || '').toLowerCase();
      const isProcessed = rzpStatus === 'processed';
      const isCancelled = rzpStatus === 'cancelled' || rzpStatus === 'reversed' || rzpStatus === 'rejected' || rzpStatus === 'failed';
      const isPending = !isCancelled && (rzpStatus === 'processing' || rzpStatus === 'queued' || rzpStatus === 'pending');

      if (isProcessed) {
        rzpSettledPayouts += amt;
      } else if (isPending) {
        pendingTransferAmount += amt;
      }

      const faObj = p.fund_account || (p.fund_account_id ? faDetailsMap.get(p.fund_account_id) : null);
      const dateObj = p.created_at ? new Date(p.created_at * 1000) : new Date();
      const dest = p.mode === 'UPI'
        ? (faObj?.vpa?.address || activeDriver.payoutUpiId || 'UPI VPA')
        : `${faObj?.bank_account?.bank_name || activeDriver.bankName || 'Bank Account'} (•••• ${String(faObj?.bank_account?.account_number || activeDriver.bankAccountNumber || '0000').slice(-4)})`;

      settlementTransactions.push({
        id: p.id,
        type: 'SETTLEMENT',
        category: 'PAYOUT_WITHDRAWAL',
        title: p.mode === 'UPI' ? 'Instant UPI Withdrawal (RazorpayX)' : 'Bank Payout Withdrawal (RazorpayX)',
        subtitle: isCancelled
          ? 'Your payout has been cancelled • Amount not deducted'
          : isProcessed
          ? `Transferred to ${dest}`
          : `Transfer to ${dest} (Processing Bank Transfer)`,
        amount: -amt,
        date: dateObj.toISOString(),
        status: isCancelled ? 'PAYOUT_CANCELLED' : isProcessed ? 'PROCESSED' : 'PENDING_TRANSFER',
        paymentMethod: p.mode || 'IMPS',
        utrNumber: p.utr || (isProcessed ? p.id : undefined),
      });
    });

    // Include local AuditLog payouts for this driver not yet in RazorpayX list
    localPayoutsMap.forEach((p, pid) => {
      if (seenStatementPayoutIds.has(pid)) return;
      seenStatementPayoutIds.add(pid);

      const statusUpper = String(p.status || '').toUpperCase();
      const isCancelled = statusUpper === 'CANCELLED' || statusUpper === 'REVERSED' || statusUpper === 'REJECTED' || statusUpper === 'FAILED';
      const isProcessed = statusUpper === 'PROCESSED';
      const amt = Number(p.amount || 0);

      if (isProcessed) {
        rzpSettledPayouts += amt;
      } else if (!isCancelled) {
        pendingTransferAmount += amt;
      }

      settlementTransactions.push({
        id: pid,
        type: 'SETTLEMENT',
        category: 'PAYOUT_WITHDRAWAL',
        title: p.mode === 'UPI' ? 'Instant UPI Withdrawal (RazorpayX)' : 'Bank Payout Withdrawal (RazorpayX)',
        subtitle: isCancelled
          ? (p.subtitle || 'Your payout has been cancelled • Amount not deducted')
          : isProcessed
          ? `Transferred to ${p.destination || activeDriver.bankName}`
          : `Transfer to ${p.destination || activeDriver.bankName} (Processing Bank Transfer)`,
        amount: -amt,
        date: p.createdAt || new Date().toISOString(),
        status: isCancelled ? 'PAYOUT_CANCELLED' : isProcessed ? 'PROCESSED' : 'PENDING_TRANSFER',
        paymentMethod: p.mode || 'IMPS',
        utrNumber: p.utr,
      });
    });

    // Manual settlements recorded by Admin
    driverLedgerRecords
      .filter((r) => r.type === 'SETTLEMENT')
      .forEach((r) => {
        const amt = Number(r.amount || 0);
        if (r.status !== 'CANCELLED') {
          manualSettledPayouts += amt;
        }
        settlementTransactions.push({
          id: r.id,
          type: 'SETTLEMENT',
          category: 'PAYOUT_WITHDRAWAL',
          title: r.title || 'Bank Payout Settlement',
          subtitle: r.remarks || `Transferred to ${activeDriver.bankName || 'Bank'}`,
          amount: -amt,
          date: r.createdAt,
          status: r.status || 'PROCESSED',
          paymentMethod: r.paymentMethod || 'BANK_TRANSFER',
          utrNumber: r.utrNumber || `UTR${String(r.id).slice(-6)}`,
        });
      });

    let settledPayouts = rzpSettledPayouts + manualSettledPayouts;
    if (settledPayouts === 0 && tripsSettledSum > 0) {
      settledPayouts = tripsSettledSum;
    }

    grossTripEarnings = Number(grossTripEarnings.toFixed(2));
    settledPayouts = Number(settledPayouts.toFixed(2));
    totalCashCollected = Number(totalCashCollected.toFixed(2));
    securityDepositHeld = Number(securityDepositHeld.toFixed(2));
    totalFines = Number(totalFines.toFixed(2));
    pendingFines = Number(pendingFines.toFixed(2));
    pendingTransferAmount = Number(pendingTransferAmount.toFixed(2));

    // E. Net Available Payable Balance (exact same formula as Driver App wallet)
    const availableBalance = Math.max(
      0,
      Number(
        (
          grossTripEarnings +
          securityDepositHeld -
          settledPayouts -
          totalFines -
          totalCashCollected -
          pendingTransferAmount
        ).toFixed(2)
      )
    );

    const allSettlementAndCash = [...settlementTransactions, ...cashTransactions];

    // Merge all unified history sorted by date desc
    const allHistory = [
      ...tripTransactions,
      ...depositTransactions,
      ...fineTransactions,
      ...allSettlementAndCash,
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return NextResponse.json({
      success: true,
      drivers: driversList,
      selectedDriver: activeDriver,
      summary: {
        grossTripEarnings,
        settledPayouts,
        totalCashCollected,
        securityDepositHeld,
        totalFines,
        pendingFines,
        availableBalance,
        pendingTransferAmount,
        totalCompletedTrips: completedBookings.length,
      },
      history: allHistory,
      counts: {
        all: allHistory.length,
        trips: tripTransactions.length,
        settlements: allSettlementAndCash.length,
        fines: fineTransactions.length,
        deposits: depositTransactions.length,
      },
    });
  } catch (error: any) {
    console.error('Error fetching driver payout statement:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// POST: Record a new Payout Settlement / Withdrawal for this driver
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { driverId, amount, paymentMethod, utrNumber, remarks } = body;

    if (!driverId || !amount || amount <= 0) {
      return NextResponse.json({ success: false, message: 'Driver and valid settlement amount are required' }, { status: 400 });
    }

    // Fetch existing ledger records
    let currentRecords: any[] = [];
    try {
      const rows = (await prisma.$queryRawUnsafe(`
        SELECT "value" FROM "SystemSetting" WHERE "key" = 'driver_deposits_fines_ledger' LIMIT 1;
      `)) as any[];
      if (rows && rows.length > 0 && rows[0].value) {
        currentRecords = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
      }
    } catch (e) {
      console.warn('Could not read driver_deposits_fines_ledger:', e);
    }

    const newSettlementRecord = {
      id: `REC-SETTLE-${Date.now().toString().slice(-6)}`,
      driverId,
      type: 'SETTLEMENT',
      category: 'PAYOUT_WITHDRAWAL',
      title: paymentMethod === 'UPI' ? 'Instant UPI Payout Settlement' : 'Weekly Bank Payout Settlement',
      amount: Number(amount),
      status: 'PROCESSED',
      paymentMethod: paymentMethod || 'BANK_TRANSFER',
      utrNumber: utrNumber || `UTR${Date.now().toString().slice(-8)}`,
      remarks: remarks || `Settled via ${paymentMethod || 'BANK_TRANSFER'} by Admin Console`,
      createdAt: new Date().toISOString(),
      settledAt: new Date().toISOString(),
    };

    const updatedList = [newSettlementRecord, ...currentRecords];
    const serialized = JSON.stringify(updatedList).replace(/'/g, "''");

    await prisma.$executeRawUnsafe(`
      INSERT INTO "SystemSetting" ("key", "value", "updatedAt")
      VALUES ('driver_deposits_fines_ledger', '${serialized}'::jsonb, NOW())
      ON CONFLICT ("key")
      DO UPDATE SET
        "value" = EXCLUDED."value",
        "updatedAt" = NOW();
    `);

    return NextResponse.json({ success: true, record: newSettlementRecord });
  } catch (error: any) {
    console.error('Error recording payout settlement:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
