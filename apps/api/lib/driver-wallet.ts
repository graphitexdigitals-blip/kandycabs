import { prisma } from '@kandy-cabs/db';
import { callRazorpayX, getRazorpayXConfig } from '@/lib/razorpayx';

export interface DriverWalletState {
  driverId: string;
  driverName: string;
  phone: string;
  payoutMethod: string;
  payoutStatus: string;
  grossTripEarnings: number;
  tripsSettledSum: number;
  rzpSettledPayouts: number;
  manualSettledPayouts: number;
  settledPayouts: number;
  pendingTransferAmount: number;
  totalWithdrawn: number;
  hasExplicitWithdrawalRecords: boolean;
  totalFines: number;
  securityDepositHeld: number;
  totalCashCollected: number;
  /** Signed withdrawable balance (grossTripEarnings - settledPayouts - totalFines - totalCashCollected - pendingTransferAmount). Negative means overdrawn/deficit. */
  rawWithdrawableBalance: number;
  /** Signed total wallet balance including held security deposit. Negative means deficit (`-₹...`). */
  rawNetBalance: number;
  /** Clamped non-negative amount eligible for RazorpayX self-withdrawal (`Math.max(0, rawWithdrawableBalance)`). */
  withdrawableBalance: number;
  /** True when the driver has already withdrawn/settled the full available wallet balance (nothing left to withdraw). */
  isFullAmountWithdrawn: boolean;
}

export function computeBookingCashCollected(booking: {
  payments?: Array<{ amount: any }> | null;
  tripEvents?: Array<{ payloadJson?: any }> | null;
}): number {
  if (booking.payments && booking.payments.length > 0) {
    return booking.payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  }
  const payload = booking.tripEvents?.[0]?.payloadJson as Record<string, any> | undefined;
  if (payload?.paymentMethod === 'CASH') {
    return Number(payload.totalBalanceCollected || 0);
  }
  return 0;
}

export async function freezeDriverPriorSettledPayout(
  driverId: string,
  amount: number,
  bookingRef?: string
): Promise<void> {
  if (!driverId || !Number.isFinite(amount) || amount <= 0) return;
  let currentRecords: any[] = [];
  try {
    const setting = await prisma.systemSetting.findUnique({
      where: { key: 'driver_deposits_fines_ledger' },
    });
    if (setting?.value) {
      currentRecords = Array.isArray(setting.value)
        ? setting.value
        : typeof setting.value === 'string'
        ? JSON.parse(setting.value)
        : [];
    }
  } catch {
    currentRecords = [];
  }

  const newRecord = {
    id: `REC-SETTLE-ADJ-${Date.now().toString().slice(-6)}`,
    driverId,
    type: 'SETTLEMENT',
    category: 'PAYOUT_WITHDRAWAL',
    title: 'Prior Settled Trip Payout Locked',
    amount: Number(amount.toFixed(2)),
    status: 'PROCESSED',
    paymentMethod: 'BANK_TRANSFER',
    utrNumber: `SETTLE-${Date.now().toString().slice(-8)}`,
    remarks: `Locked prior settled balance before admin adjustment${bookingRef ? ` (${bookingRef})` : ''}`,
    createdAt: new Date().toISOString(),
    settledAt: new Date().toISOString(),
  };

  await prisma.systemSetting.upsert({
    where: { key: 'driver_deposits_fines_ledger' },
    update: { value: [newRecord, ...currentRecords] as any },
    create: { key: 'driver_deposits_fines_ledger', value: [newRecord] as any },
  });
}

/**
 * Authoritative shared wallet balance computation for a single driver.
 * Preserves negative/minus balances (`rawWithdrawableBalance`, `rawNetBalance`)
 * when post-withdrawal deductions exceed earnings or payouts were adjusted downward.
 */
export async function computeDriverWalletState(driverId: string): Promise<DriverWalletState | null> {
  const driver = await prisma.driver.findUnique({
    where: { id: driverId },
    include: {
      user: { select: { fullName: true, phone: true } },
    },
  });

  if (!driver) return null;

  const phone = driver.payoutPhone || driver.user?.phone || '';
  const phone10 = phone.replace(/\D/g, '').slice(-10);

  const [completedTrips, ledgerSettingRow, driverPayoutLogs] = await Promise.all([
    prisma.booking.findMany({
      where: {
        assignedDriverId: driverId,
        deletedAt: null,
        status: 'TRIP_COMPLETED',
      },
      select: {
        id: true,
        driverAllowance: true,
        driverPayeeAmount: true,
        driverPaymentStatus: true,
        payments: {
          where: { type: 'BALANCE', paymentMethod: 'CASH', status: 'PAID' },
          select: { amount: true },
        },
        tripEvents: {
          where: { type: 'TRIP_COMPLETED' },
          select: { payloadJson: true },
          take: 1,
        },
      },
    }),
    prisma.systemSetting
      .findUnique({ where: { key: 'driver_deposits_fines_ledger' } })
      .catch(() => null),
    prisma.auditLog
      .findMany({
        where: { entityType: 'DriverPayout' },
        orderBy: { createdAt: 'desc' },
        take: 250,
      })
      .catch(() => []),
  ]);

  let grossTripEarnings = 0;
  let tripsSettledSum = 0;
  let totalCashCollected = 0;

  for (const trip of completedTrips) {
    const tripTotal = Number(trip.driverPayeeAmount || 0) + Number(trip.driverAllowance || 0);
    grossTripEarnings += tripTotal;
    if (trip.driverPaymentStatus === 'PAID') {
      tripsSettledSum += tripTotal;
    }
    totalCashCollected += computeBookingCashCollected(trip);
  }

  let allLedgerRecords: any[] = [];
  try {
    if (ledgerSettingRow?.value) {
      allLedgerRecords = Array.isArray(ledgerSettingRow.value)
        ? ledgerSettingRow.value
        : typeof ledgerSettingRow.value === 'string'
        ? JSON.parse(ledgerSettingRow.value)
        : [];
    }
  } catch {
    allLedgerRecords = [];
  }

  const driverLedgers = allLedgerRecords.filter((r) => {
    if (String(r?.driverId || '').startsWith('drv-demo-')) return false;
    if (r?.driverId === driver.id) return true;
    const rPhone10 = r?.driverPhone ? String(r.driverPhone).replace(/\D/g, '').slice(-10) : '';
    return Boolean(phone10 && rPhone10 && phone10 === rPhone10);
  });

  let manualSettledPayouts = 0;
  let totalFines = 0;
  let securityDepositHeld = 0;

  for (const r of driverLedgers) {
    const amt = Number(r?.amount || 0);
    if (r?.type === 'SETTLEMENT' || r?.category === 'PAYOUT_WITHDRAWAL') {
      if (r?.status !== 'CANCELLED') {
        manualSettledPayouts += amt;
      }
    } else if (r?.type === 'FINE' || r?.category === 'VIOLATION_PENALTY') {
      if (r?.status !== 'WAIVED') {
        totalFines += amt;
      }
    } else if (r?.type === 'DEPOSIT' || r?.category === 'ESCROW_DEPOSIT') {
      if (r?.status === 'PAID' || r?.status === 'DEDUCTED') {
        securityDepositHeld += amt;
      }
    }
  }

  // Reconcile RazorpayX + AuditLog(DriverPayout) withdrawals cleanly (avoiding double count)
  const localPayoutsMap = new Map<string, any>();
  for (const log of driverPayoutLogs) {
    try {
      if (!log.reason) continue;
      const parsed = JSON.parse(log.reason);
      const pid = parsed.payoutId || log.entityId;
      if (pid && parsed.driverId === driver.id) {
        localPayoutsMap.set(pid, parsed);
      }
    } catch {}
  }

  let rzpSettledPayouts = 0;
  let pendingTransferAmount = 0;
  const seenPayoutIds = new Set<string>();

  const { accountNumber } = getRazorpayXConfig();
  if (accountNumber) {
    let contactId: string | null = null;
    const driverFaIds = new Set<string>();
    if (driver.fundAccountId) driverFaIds.add(driver.fundAccountId);

    const searchRes = await callRazorpayX(`/v1/contacts?reference_id=DRV_${driver.id}`, 'GET');
    if (searchRes.ok && searchRes.data?.items?.length > 0) {
      contactId = searchRes.data.items[0].id;
    } else if (phone10) {
      const phoneSearch = await callRazorpayX(`/v1/contacts?contact=${phone10}`, 'GET');
      if (phoneSearch.ok && phoneSearch.data?.items?.length > 0) {
        contactId = phoneSearch.data.items[0].id;
      }
    }

    if (contactId) {
      const faListRes = await callRazorpayX(`/v1/fund_accounts?contact_id=${contactId}`, 'GET');
      if (faListRes.ok && Array.isArray(faListRes.data?.items)) {
        for (const fa of faListRes.data.items) {
          if (fa?.id) driverFaIds.add(fa.id);
        }
      }
    }

    const rzpRes = await callRazorpayX(
      `/v1/payouts?account_number=${encodeURIComponent(accountNumber)}&count=100`,
      'GET'
    );
    const rzpPayouts: any[] = rzpRes.ok && Array.isArray(rzpRes.data?.items) ? rzpRes.data.items : [];

    for (const p of rzpPayouts) {
      const notePhone10 = p.notes?.driverPhone ? String(p.notes.driverPhone).replace(/\D/g, '').slice(-10) : '';
      const isMatch =
        (p.fund_account_id && driverFaIds.has(p.fund_account_id)) ||
        (contactId && (p.fund_account?.contact_id === contactId || p.contact_id === contactId)) ||
        p.notes?.driverId === driver.id ||
        p.reference_id?.includes(driver.id) ||
        p.reference_id?.includes(driver.id.slice(-8)) ||
        localPayoutsMap.has(p.id) ||
        (driverFaIds.size === 0 &&
          ((phone10 && notePhone10 === phone10) ||
            (driver.bankAccountNumber && p.fund_account?.bank_account?.account_number === driver.bankAccountNumber) ||
            (driver.payoutUpiId &&
              p.fund_account?.vpa?.address &&
              p.fund_account.vpa.address.toLowerCase() === driver.payoutUpiId.toLowerCase())));

      if (!isMatch) continue;
      seenPayoutIds.add(p.id);

      const amt = Number(p.amount) / 100;
      const st = String(p.status || '').toLowerCase();
      if (st === 'processed') {
        rzpSettledPayouts += amt;
      } else if (st !== 'cancelled' && st !== 'reversed' && st !== 'rejected' && st !== 'failed') {
        pendingTransferAmount += amt;
      }
    }
  }

  localPayoutsMap.forEach((local, id) => {
    if (seenPayoutIds.has(id)) return;
    seenPayoutIds.add(id);
    const amt = Number(local.amount || 0);
    const st = String(local.status || '').toUpperCase();
    if (st === 'PROCESSED') {
      rzpSettledPayouts += amt;
    } else if (st !== 'CANCELLED' && st !== 'REVERSED' && st !== 'REJECTED' && st !== 'FAILED') {
      pendingTransferAmount += amt;
    }
  });

  const explicitSettledPayouts = rzpSettledPayouts + manualSettledPayouts;
  const hasExplicitWithdrawalRecords = explicitSettledPayouts > 0 || pendingTransferAmount > 0;
  const settledPayouts =
    explicitSettledPayouts > 0 ? explicitSettledPayouts : tripsSettledSum > 0 ? tripsSettledSum : 0;

  const totalWithdrawn = Number((settledPayouts + pendingTransferAmount).toFixed(2));
  const rawWithdrawableBalance = Number(
    (
      grossTripEarnings -
      settledPayouts -
      totalFines -
      totalCashCollected -
      pendingTransferAmount
    ).toFixed(2)
  );
  const rawNetBalance = Number(
    (
      grossTripEarnings +
      securityDepositHeld -
      settledPayouts -
      totalFines -
      totalCashCollected -
      pendingTransferAmount
    ).toFixed(2)
  );

  return {
    driverId: driver.id,
    driverName: driver.bankAccountHolderName || driver.user?.fullName || 'Driver Partner',
    phone,
    payoutMethod: driver.payoutMethod || 'BANK',
    payoutStatus: driver.payoutStatus || 'PENDING',
    grossTripEarnings: Number(grossTripEarnings.toFixed(2)),
    tripsSettledSum: Number(tripsSettledSum.toFixed(2)),
    rzpSettledPayouts: Number(rzpSettledPayouts.toFixed(2)),
    manualSettledPayouts: Number(manualSettledPayouts.toFixed(2)),
    settledPayouts: Number(settledPayouts.toFixed(2)),
    pendingTransferAmount: Number(pendingTransferAmount.toFixed(2)),
    totalWithdrawn,
    hasExplicitWithdrawalRecords,
    totalFines: Number(totalFines.toFixed(2)),
    securityDepositHeld: Number(securityDepositHeld.toFixed(2)),
    totalCashCollected: Number(totalCashCollected.toFixed(2)),
    rawWithdrawableBalance,
    rawNetBalance,
    withdrawableBalance: Math.max(0, rawWithdrawableBalance),
    isFullAmountWithdrawn: totalWithdrawn > 0 && rawWithdrawableBalance <= 0,
  };
}
