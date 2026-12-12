import { Decimal } from "decimal.js";

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type NumericInput = number | string | Decimal;

export function toDecimal(value: NumericInput): Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}

/**
 * Standard financial half-up rounding to N decimals (default 0 for whole-rupee payslips, 2 for paise).
 */
export function roundHalfUp(value: NumericInput, decimals = 2): Decimal {
  return toDecimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

/**
 * ESIC statutory ceiling-up rounding away from zero to the next higher whole rupee.
 * E.g. 15220 * 0.75% = 114.15 -> 115; -114.15 -> -115; 114.00000001 -> 114.
 */
export function roundUpToRupee(value: NumericInput): Decimal {
  const d = toDecimal(value);
  if (d.isZero()) return new Decimal(0);
  const absVal = d.abs();
  const adjusted = absVal.minus(new Decimal("0.000001"));
  const ceiled = adjusted.lte(0) ? new Decimal(0) : adjusted.ceil();
  return d.isNegative() ? ceiled.negated() : ceiled;
}

/**
 * Exact proportional proration across period days using arbitrary-precision decimal arithmetic.
 */
export function prorateByDays(
  monthlyAmount: NumericInput,
  payableDays: NumericInput,
  daysInMonth: NumericInput
): Decimal {
  const dim = toDecimal(daysInMonth);
  if (dim.lte(0)) return new Decimal(0);
  return toDecimal(monthlyAmount).mul(toDecimal(payableDays)).div(dim);
}

/**
 * Payslip Additivity Invariant: sums already-rounded line items so payslip totals
 * never drift by ₹1 from the visible line breakdown.
 */
export function sumRoundedLines(lines: readonly NumericInput[]): Decimal {
  return lines.reduce<Decimal>(
    (acc, cur) => acc.plus(toDecimal(cur)),
    new Decimal(0)
  );
}
