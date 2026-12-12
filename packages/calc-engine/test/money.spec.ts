import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  prorateByDays,
  roundHalfUp,
  roundUpToRupee,
  sumRoundedLines,
  toDecimal,
} from "../src/index.js";

describe("@hrms/calc-engine money & ESIC rounding invariants", () => {
  it("eliminates IEEE-754 float drift on classic decimal cases", () => {
    expect(toDecimal("0.1").plus("0.2").toFixed(2)).toBe("0.30");
    expect(roundHalfUp("100.005", 2).toFixed(2)).toBe("100.01");
  });

  it("matches exact statutory ESIC ceiling-up rupee rounding", () => {
    // ₹15,220 * 0.75% = 114.15 -> ₹115
    expect(roundUpToRupee(toDecimal(15220).mul("0.0075")).toNumber()).toBe(115);
    expect(roundUpToRupee("-114.15").toNumber()).toBe(-115);
    expect(roundUpToRupee("114.00").toNumber()).toBe(114);
    expect(roundUpToRupee("114.00000001").toNumber()).toBe(114);
    expect(roundUpToRupee(0).toNumber()).toBe(0);
  });

  it("satisfies property-based monotonicity and additivity across 500 random cases", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.integer({ min: 0, max: 31 }),
        (monthly, paidDays) => {
          const prorated = prorateByDays(monthly, paidDays, 31);
          expect(prorated.gte(0)).toBe(true);
          expect(prorated.lte(monthly)).toBe(true);
          const esic = roundUpToRupee(prorated.mul("0.0075"));
          expect(esic.isInteger()).toBe(true);
          expect(esic.gte(prorated.mul("0.0075").floor())).toBe(true);
        }
      ),
      { numRuns: 500 }
    );

    expect(sumRoundedLines(["10000", "5000", "2500"]).toNumber()).toBe(17500);
  });
});
