export interface DriverPayoutOverrides {
  driverBaseRatePerKm?: number;
  driverExtraKmRate?: number;
  driverAllowanceDaily?: number;
  driverNightCharge?: number;
  driverLocalPackage4hrBase?: number;
  driverLocalPackage4hrExtraKmRate?: number;
  driverLocalPackage8hrBase?: number;
  driverLocalPackage8hrExtraKmRate?: number;
  driverLocalPackage12hrBase?: number;
  driverLocalPackage12hrExtraKmRate?: number;
  driverExtraHourRate?: number;
}

const optionalNum = (val: unknown): number | undefined => {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Extracts driver payout overrides from a `driver_pricing_rules` map entry.
 */
export function extractDriverPayoutOverrides(
  driverRulesMap: Record<string, any> | null | undefined,
  ruleKey: string
): DriverPayoutOverrides {
  const dRule = (driverRulesMap && driverRulesMap[ruleKey]) || {};
  return {
    driverBaseRatePerKm: optionalNum(dRule.driverBaseRatePerKm),
    driverExtraKmRate: optionalNum(dRule.driverExtraKmRate),
    driverAllowanceDaily: optionalNum(dRule.driverAllowanceDaily),
    driverNightCharge: optionalNum(dRule.driverNightCharge),
    driverLocalPackage4hrBase: optionalNum(dRule.driverLocalPackage4hrBase),
    driverLocalPackage4hrExtraKmRate: optionalNum(dRule.driverLocalPackage4hrExtraKmRate),
    driverLocalPackage8hrBase: optionalNum(dRule.driverLocalPackage8hrBase),
    driverLocalPackage8hrExtraKmRate: optionalNum(dRule.driverLocalPackage8hrExtraKmRate),
    driverLocalPackage12hrBase: optionalNum(dRule.driverLocalPackage12hrBase),
    driverLocalPackage12hrExtraKmRate: optionalNum(dRule.driverLocalPackage12hrExtraKmRate),
    driverExtraHourRate: optionalNum(dRule.driverExtraHourRate),
  };
}
