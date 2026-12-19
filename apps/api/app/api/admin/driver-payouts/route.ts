import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@kandy-cabs/db';
import { BookingStatus, VehicleCategory } from '@kandy-cabs/shared';
import { callRazorpayX, getRazorpayXConfig } from '@/lib/razorpayx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { accountNumber } = getRazorpayXConfig();

    // 1. Fetch all non-deleted drivers with user and vehicle info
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

    // 2. Fetch all completed bookings to compute exact driver trip earnings & cash collected
    let allCompletedBookings: any[] = [];
    try {
      allCompletedBookings = await prisma.booking.findMany({
        where: {
          status: BookingStatus.TRIP_COMPLETED,
          assignedDriverId: { not: null },
          deletedAt: null,
        },
        select: {
          id: true,
          humanReadableRef: true,
          assignedDriverId: true,
          distanceKm: true,
          estimatedFare: true,
          driverPayeeAmount: true,
          driverAllowance: true,
          driverPaymentStatus: true,
          scheduledAt: true,
          createdAt: true,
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
        orderBy: { createdAt: 'desc' },
      });
    } catch (e) {
      console.warn('Could not query completed bookings for driver payouts:', e);
    }

    // 3. Fetch global ledger records (settlements, fines, deposits)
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

    // 4. Fetch live payouts, contacts, and fund accounts directly from RazorpayX for accurate driver attribution
    const [rzpRes, rzpContactsRes, rzpFaRes] = accountNumber
      ? await Promise.all([
          callRazorpayX(`/v1/payouts?account_number=${encodeURIComponent(accountNumber)}&count=100`, 'GET'),
          callRazorpayX('/v1/contacts?count=100', 'GET'),
          callRazorpayX('/v1/fund_accounts?count=100', 'GET'),
        ])
      : [
          { ok: false, data: null },
          { ok: false, data: null },
          { ok: false, data: null },
        ];
    const rzpPayouts: any[] = rzpRes.ok && Array.isArray(rzpRes.data?.items) ? rzpRes.data.items : [];
    const rzpContacts: any[] = rzpContactsRes.ok && Array.isArray(rzpContactsRes.data?.items) ? rzpContactsRes.data.items : [];
    const rzpFundAccounts: any[] = rzpFaRes.ok && Array.isArray(rzpFaRes.data?.items) ? rzpFaRes.data.items : [];

    // Also fetch local database audit logs for DriverPayout
    let driverPayoutLogs: any[] = [];
    try {
      driverPayoutLogs = await prisma.auditLog.findMany({
        where: { entityType: 'DriverPayout' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    } catch (e) {
      console.warn('Could not query auditLog for DriverPayout:', e);
    }

    // Build drivers list
    const driversData = allDbDrivers.map((d) => {
      const rawPhone = d.payoutPhone || d.user?.phone || '';
      return {
        id: d.id,
        userId: d.userId,
        name: d.user?.fullName || 'Driver Partner',
        phone: d.user?.phone || '',
        phone10: rawPhone.replace(/\D/g, '').slice(-10),
        plateNumber: d.vehicles?.[0]?.plateNumber || 'No Plate',
        category: d.vehicles?.[0]?.category || 'SEDAN',
        verificationStatus: d.verificationStatus || 'VERIFIED',
        payoutMethod: d.payoutMethod || 'BANK',
        bankHolderName: d.bankAccountHolderName || d.user?.fullName || '',
        bankAccountNumber: d.bankAccountNumber || '',
        bankIfsc: d.bankIfsc || '',
        bankName: d.bankName || 'HDFC Bank',
        payoutUpiId: d.payoutUpiId || '',
        fundAccountId: d.fundAccountId || '',
        onlineStatus: d.onlineStatus,
      };
    });

    // Map RazorpayX contact_id & fund_account_id -> driverId (matches /api/driver/wallet/withdraw)
    const contactToDriverId = new Map<string, string>();
    rzpContacts.forEach((c: any) => {
      if (!c?.id) return;
      const cPhone10 = String(c.contact || '').replace(/\D/g, '').slice(-10);
      const matched = driversData.find(
        (d) =>
          c.reference_id === `DRV_${d.id}` ||
          (d.phone10 && cPhone10 && d.phone10 === cPhone10)
      );
      if (matched) {
        contactToDriverId.set(c.id, matched.id);
      }
    });

    const faToDriverId = new Map<string, string>();
    const faDetailsMap = new Map<string, any>();
    driversData.forEach((d) => {
      if (d.fundAccountId) {
        faToDriverId.set(d.fundAccountId, d.id);
      }
    });
    rzpFundAccounts.forEach((fa: any) => {
      if (!fa?.id) return;
      faDetailsMap.set(fa.id, fa);
      if (fa.contact_id && contactToDriverId.has(fa.contact_id)) {
        faToDriverId.set(fa.id, contactToDriverId.get(fa.contact_id)!);
        return;
      }
      const matched = driversData.find(
        (d) =>
          (d.bankAccountNumber && fa.bank_account?.account_number === d.bankAccountNumber) ||
          (d.payoutUpiId && fa.vpa?.address && fa.vpa.address.toLowerCase() === d.payoutUpiId.toLowerCase())
      );
      if (matched) {
        faToDriverId.set(fa.id, matched.id);
      }
    });

    const localPayoutDriverMap = new Map<string, string>();
    driverPayoutLogs.forEach((log) => {
      try {
        if (!log.reason) return;
        const parsed = JSON.parse(log.reason);
        const pid = parsed.payoutId || log.entityId;
        if (pid && parsed.driverId) {
          localPayoutDriverMap.set(pid, parsed.driverId);
        }
      } catch {}
    });

    // 5. Automated Real-Time Withdrawal Tracking (Merged with Live RazorpayX)
    const driverActions: any[] = [];
    const seenActionIds = new Set<string>();

    // A. Parse live RazorpayX payouts first (authoritative source of truth)
    rzpPayouts.forEach((p) => {
      seenActionIds.add(p.id);
      const amt = Number(p.amount) / 100;
      const rzpStatus = String(p.status || '').toLowerCase();
      const isProcessed = rzpStatus === 'processed';
      const isCancelled = rzpStatus === 'cancelled' || rzpStatus === 'reversed' || rzpStatus === 'rejected' || rzpStatus === 'failed';

      const actionStatus: 'PROCESSED' | 'PENDING' | 'CANCELLED' = isProcessed
        ? 'PROCESSED'
        : isCancelled
        ? 'CANCELLED'
        : 'PENDING';

      const dateObj = p.created_at ? new Date(p.created_at * 1000) : new Date();
      const faObj = p.fund_account || (p.fund_account_id ? faDetailsMap.get(p.fund_account_id) : null);

      const mappedDriverId =
        localPayoutDriverMap.get(p.id) ||
        p.notes?.driverId ||
        (p.fund_account_id ? faToDriverId.get(p.fund_account_id) : undefined) ||
        (p.contact_id ? contactToDriverId.get(p.contact_id) : undefined) ||
        (faObj?.contact_id ? contactToDriverId.get(faObj.contact_id) : undefined);

      const notePhone10 = p.notes?.driverPhone ? String(p.notes.driverPhone).replace(/\D/g, '').slice(-10) : '';
      const matchedDriver =
        (mappedDriverId ? driversData.find((d) => d.id === mappedDriverId) : undefined) ||
        driversData.find(
          (d) =>
            (p.reference_id && (p.reference_id.includes(d.id) || p.reference_id.includes(d.id.slice(-8)))) ||
            (d.phone10 && notePhone10 && d.phone10 === notePhone10) ||
            (d.bankAccountNumber && faObj?.bank_account?.account_number === d.bankAccountNumber) ||
            (d.payoutUpiId && faObj?.vpa?.address && faObj.vpa.address.toLowerCase() === d.payoutUpiId.toLowerCase())
        );

      const dest = p.mode === 'UPI'
        ? (faObj?.vpa?.address || matchedDriver?.payoutUpiId || 'UPI VPA')
        : `${faObj?.bank_account?.bank_name || matchedDriver?.bankName || 'Bank Account'} (•••• ${String(faObj?.bank_account?.account_number || matchedDriver?.bankAccountNumber || '0000').slice(-4)})`;

      driverActions.push({
        id: p.id,
        logId: p.id,
        driverId: matchedDriver?.id || mappedDriverId || 'unlinked',
        driverName: p.notes?.driverName || faObj?.bank_account?.name || matchedDriver?.name || 'Driver Partner',
        driverPhone: matchedDriver?.phone || p.notes?.driverPhone || '',
        plateNumber: matchedDriver?.plateNumber || '',
        actionType: 'WITHDRAWAL',
        title: p.mode === 'UPI' ? 'Instant UPI Withdrawal (RazorpayX)' : 'Bank Payout Withdrawal (RazorpayX)',
        amount: amt,
        status: actionStatus,
        destination: dest,
        utrNumber: p.utr || (isProcessed ? p.id : '—'),
        createdAt: dateObj.toISOString(),
        remarks: isCancelled
          ? 'Payout was cancelled by RazorpayX / Bank • Funds credited back to wallet'
          : isProcessed
          ? `Auto-settled via RazorpayX ${p.mode || 'IMPS'} • UTR: ${p.utr || p.id}`
          : 'Self-withdrawal submitted by driver. RazorpayX is processing bank transfer.',
        mode: p.mode || 'IMPS',
        rawStatus: p.status,
      });
    });

    // B. Also merge local audit logs (in case of offline/local simulated logs)
    driverPayoutLogs.forEach((log) => {
      try {
        if (!log.reason) return;
        const p = JSON.parse(log.reason);
        const payoutId = p.payoutId || log.entityId || log.id;

        if (seenActionIds.has(payoutId)) {
          return;
        }

        seenActionIds.add(payoutId);
        const matchedDriver = driversData.find((d) => d.id === p.driverId);
        const statusLower = String(p.status || '').toLowerCase();
        const isProcessed = statusLower === 'processed';
        const isCancelled = statusLower === 'cancelled' || statusLower === 'reversed' || statusLower === 'failed';
        const actionStatus: 'PROCESSED' | 'PENDING' | 'CANCELLED' = isProcessed ? 'PROCESSED' : isCancelled ? 'CANCELLED' : 'PENDING';

        driverActions.push({
          id: payoutId,
          logId: log.id,
          driverId: p.driverId || matchedDriver?.id || 'unlinked',
          driverName: p.recipientName || matchedDriver?.name || 'Driver Partner',
          driverPhone: matchedDriver?.phone || p.driverPhone || '',
          plateNumber: matchedDriver?.plateNumber || '',
          actionType: 'WITHDRAWAL',
          title: p.mode === 'UPI' ? 'Instant UPI Withdrawal (RazorpayX)' : 'Bank Payout Withdrawal (RazorpayX)',
          amount: Number(p.amount || 0),
          status: actionStatus,
          destination: p.destination || (matchedDriver ? `${matchedDriver.bankName} (•••• ${matchedDriver.bankAccountNumber.slice(-4)})` : 'Bank Account'),
          utrNumber: p.utr || (isProcessed ? `RZPX${payoutId.slice(-8)}` : '—'),
          createdAt: p.createdAt || log.createdAt,
          remarks: p.remarks || (isCancelled ? 'Payout cancelled • Amount not deducted' : 'Driver self-withdrawal'),
          mode: p.mode || 'IMPS',
          rawStatus: p.status,
        });
      } catch (err) {
        // silent parse skip
      }
    });

    // 6. Compute per-driver wallet metrics (exact same formula as Driver App wallet)
    let totalFleetWalletBalance = 0;
    let totalFleetGrossEarnings = 0;
    let totalFleetSettledPayouts = 0;
    let totalFleetFines = 0;
    let totalPendingWithdrawalsAmount = 0;
    let totalPendingWithdrawalsCount = 0;

    driverActions.forEach((act) => {
      if (act.status === 'PENDING') {
        totalPendingWithdrawalsCount += 1;
        totalPendingWithdrawalsAmount += act.amount;
      }
    });

    const driversWithWallet = driversData.map((d) => {
      const driverBookings = allCompletedBookings.filter((b) => b.assignedDriverId === d.id);

      let grossTripEarnings = 0;
      let tripsSettledSum = 0;
      let totalCashCollected = 0;
      let lastTripDate: string | null = null;

      driverBookings.forEach((b) => {
        const rawPayee = Number(b.driverPayeeAmount || 0);
        const allowance = Number(b.driverAllowance || 0);
        const tripEarned = rawPayee + allowance;
        grossTripEarnings += tripEarned;

        if (b.driverPaymentStatus === 'PAID') {
          tripsSettledSum += tripEarned;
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

        const tripDate = b.scheduledAt || b.createdAt;
        if (tripDate && (!lastTripDate || new Date(tripDate) > new Date(lastTripDate))) {
          lastTripDate = tripDate.toString();
        }
      });

      // Filter real ledger records for this driver (exclude drv-demo-* seed rows)
      const driverLedgers = allLedgerRecords.filter((r) => {
        if (String(r.driverId || '').startsWith('drv-demo-')) return false;
        if (r.driverId === d.id) return true;
        const rPhone10 = r.driverPhone ? String(r.driverPhone).replace(/\D/g, '').slice(-10) : '';
        return Boolean(d.phone10 && rPhone10 && d.phone10 === rPhone10);
      });

      let manualSettledPayouts = 0;
      let totalFines = 0;
      let securityDepositHeld = 0;
      let lastSettlementDate: string | null = null;

      driverLedgers.forEach((r) => {
        const amt = Number(r.amount || 0);
        if (r.type === 'SETTLEMENT' || r.category === 'PAYOUT_WITHDRAWAL') {
          if (r.status !== 'CANCELLED') {
            manualSettledPayouts += amt;
            const sDate = r.settledAt || r.createdAt;
            if (sDate && (!lastSettlementDate || new Date(sDate) > new Date(lastSettlementDate))) {
              lastSettlementDate = sDate.toString();
            }
          }
        } else if (r.type === 'FINE' || r.category === 'VIOLATION_PENALTY') {
          if (r.status !== 'WAIVED') {
            totalFines += amt;
          }
        } else if (r.type === 'DEPOSIT' || r.category === 'ESCROW_DEPOSIT') {
          if (r.status === 'PAID' || r.status === 'DEDUCTED') {
            securityDepositHeld += amt;
          }
        }
      });

      // Include live RazorpayX / mobile app withdrawals strictly for this driver
      const driverWithdrawals = driverActions.filter((act) => act.driverId === d.id);

      let rzpSettledPayouts = 0;
      let driverPendingTransfer = 0;
      driverWithdrawals.forEach((w) => {
        if (w.status === 'PROCESSED') {
          rzpSettledPayouts += w.amount;
          if (w.createdAt && (!lastSettlementDate || new Date(w.createdAt) > new Date(lastSettlementDate))) {
            lastSettlementDate = w.createdAt;
          }
        } else if (w.status === 'PENDING') {
          driverPendingTransfer += w.amount;
        }
      });

      let settledPayouts = rzpSettledPayouts + manualSettledPayouts;
      if (settledPayouts === 0 && tripsSettledSum > 0) {
        settledPayouts = tripsSettledSum;
      }

      grossTripEarnings = Number(grossTripEarnings.toFixed(2));
      settledPayouts = Number(settledPayouts.toFixed(2));
      totalFines = Number(totalFines.toFixed(2));
      securityDepositHeld = Number(securityDepositHeld.toFixed(2));
      totalCashCollected = Number(totalCashCollected.toFixed(2));
      driverPendingTransfer = Number(driverPendingTransfer.toFixed(2));

      // Signed wallet balance (preserves negative/minus balances when payouts exceed adjusted earnings):
      // (Trip Earnings + Security Deposit) - Payouts Settled - Fines - Cash Collected - Pending Transfers
      const availableBalance = Number(
        (
          grossTripEarnings +
          securityDepositHeld -
          settledPayouts -
          totalFines -
          totalCashCollected -
          driverPendingTransfer
        ).toFixed(2)
      );

      totalFleetWalletBalance = Number((totalFleetWalletBalance + availableBalance).toFixed(2));
      totalFleetGrossEarnings = Number((totalFleetGrossEarnings + grossTripEarnings).toFixed(2));
      totalFleetSettledPayouts = Number((totalFleetSettledPayouts + settledPayouts).toFixed(2));
      totalFleetFines = Number((totalFleetFines + totalFines).toFixed(2));

      return {
        ...d,
        completedTripsCount: driverBookings.length,
        grossTripEarnings,
        settledPayouts,
        totalCashCollected,
        totalFines,
        securityDepositHeld,
        availableBalance,
        pendingTransferAmount: driverPendingTransfer,
        lastSettlementDate,
        lastTripDate,
      };
    });

    return NextResponse.json({
      success: true,
      summary: {
        totalFleetWalletBalance,
        totalFleetGrossEarnings,
        totalFleetSettledPayouts,
        totalFleetFines,
        totalPendingWithdrawalsCount,
        totalPendingWithdrawalsAmount,
        totalDrivers: driversWithWallet.length,
        driversWithBalanceCount: driversWithWallet.filter((d) => d.availableBalance > 0).length,
      },
      drivers: driversWithWallet,
      driverActions,
    });
  } catch (error: any) {
    console.error('Error fetching driver payouts summary:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// POST: Execute and record a payout settlement or update a driver's withdrawal action
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, driverId, amount, paymentMethod, utrNumber, remarks, actionId, status } = body;

    // Action 1: Admin updates a driver's withdrawal request (Approve/Processed or Cancel/Reject)
    if (action === 'UPDATE_WITHDRAWAL_STATUS') {
      if (!actionId || !status) {
        return NextResponse.json(
          { success: false, message: 'actionId and target status are required' },
          { status: 400 }
        );
      }

      // Check if audit log exists for this action
      const existingLog = await prisma.auditLog.findFirst({
        where: { entityId: actionId, entityType: 'DriverPayout' },
      }).catch(() => null);

      if (existingLog && existingLog.reason) {
        try {
          const parsed = JSON.parse(existingLog.reason);
          parsed.status = status;
          parsed.transferred = status === 'PROCESSED';
          if (utrNumber) parsed.utr = utrNumber;
          if (remarks) parsed.remarks = remarks;
          if (status === 'CANCELLED') {
            parsed.subtitle = 'Your payout has been cancelled • Amount not deducted';
          }

          await prisma.auditLog.update({
            where: { id: existingLog.id },
            data: {
              action: status === 'PROCESSED' ? 'DRIVER_PAYOUT_PROCESSED' : 'DRIVER_PAYOUT_CANCELLED',
              reason: JSON.stringify(parsed),
            },
          });
        } catch {}
      } else {
        // Record new audit log for updated status
        await prisma.auditLog.create({
          data: {
            action: status === 'PROCESSED' ? 'DRIVER_PAYOUT_PROCESSED' : 'DRIVER_PAYOUT_CANCELLED',
            entityType: 'DriverPayout',
            entityId: actionId,
            reason: JSON.stringify({
              payoutId: actionId,
              driverId: driverId || 'drv-demo-1',
              amount: Number(amount || 2000),
              status: status,
              transferred: status === 'PROCESSED',
              utr: utrNumber || `RZPX${new Date().getFullYear()}${String(Date.now()).slice(-8)}`,
              destination: remarks || 'HDFC Bank (•••• 2345)',
              recipientName: 'Driver Partner',
              subtitle: status === 'CANCELLED' ? 'Your payout has been cancelled • Amount not deducted' : undefined,
              createdAt: new Date().toISOString(),
            }),
          },
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: `Driver withdrawal status updated to ${status}`,
      });
    }

    // Action 2: Standard Manual Payout Settlement by Admin
    const numericAmount = Number(amount);
    if (!driverId || isNaN(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        { success: false, message: 'Driver and a valid positive settlement amount are required' },
        { status: 400 }
      );
    }

    // Read current ledger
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
      title: paymentMethod === 'UPI' ? 'Instant UPI Payout Settlement' : 'Bank Transfer Payout Settlement',
      amount: numericAmount,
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
    console.error('Error processing driver payout settlement:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
