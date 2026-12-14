import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  addDaysIso,
  buildEmployeeOrgPath,
  calculateNoticeAndShortfall,
  computeProbationEndDate,
  evaluateAbscondingStage,
  evaluatePromotionEligibility,
  renderLetterTemplate,
  rewriteSubtreeOrgPath,
  toLtreeLabel,
} from "../src/index.js";

describe("@hrms/calc-engine HR Lifecycle & Org Tree Rules", () => {
  it("builds valid PostgreSQL ltree org_paths and rewrites subtrees cleanly on transfer", () => {
    expect(toLtreeLabel("ACME-0007")).toBe("acme_0007");
    expect(toLtreeLabel("!!!")).toBe("node");
    expect(buildEmployeeOrgPath(null, "ACME-0001")).toBe("root.acme_0001");
    expect(buildEmployeeOrgPath("root.cxo.mgr1", "ACME-0005")).toBe(
      "root.cxo.mgr1.acme_0005"
    );

    // Transferring mgr1 (and entire subtree) under a new director
    expect(
      rewriteSubtreeOrgPath(
        "root.cxo.mgr1",
        "root.cxo.mgr1",
        "root.cxo.dir2.mgr1"
      )
    ).toBe("root.cxo.dir2.mgr1");
    expect(
      rewriteSubtreeOrgPath(
        "root.cxo.mgr1.sm1.emp1",
        "root.cxo.mgr1",
        "root.cxo.dir2.mgr1"
      )
    ).toBe("root.cxo.dir2.mgr1.sm1.emp1");
    // Unrelated branch stays untouched
    expect(
      rewriteSubtreeOrgPath(
        "root.cxo.mgr2.sm2",
        "root.cxo.mgr1",
        "root.cxo.dir2.mgr1"
      )
    ).toBe("root.cxo.mgr2.sm2");
  });

  it("calculates probation end dates and notice period shortfall deterministically", () => {
    expect(computeProbationEndDate("2026-01-01", 90)).toBe("2026-04-01");
    expect(computeProbationEndDate("2026-01-01", 90, 30)).toBe("2026-05-01");

    // Full notice served (30 days): shortfall = 0
    expect(
      calculateNoticeAndShortfall("2026-04-01", "2026-05-01", 30)
    ).toEqual({
      minimumRelievingDate: "2026-05-01",
      shortfallDays: 0,
      effectiveLastWorkingDay: "2026-05-01",
    });

    // Early relieving requested (10 days after submission on 30-day notice): shortfall = 20
    expect(
      calculateNoticeAndShortfall("2026-04-01", "2026-04-11", 30)
    ).toEqual({
      minimumRelievingDate: "2026-05-01",
      shortfallDays: 20,
      effectiveLastWorkingDay: "2026-04-11",
    });

    // Backdated requested relieving clamps effective LWD to submission date
    expect(
      calculateNoticeAndShortfall("2026-04-10", "2026-04-05", 30)
    ).toEqual({
      minimumRelievingDate: "2026-05-10",
      shortfallDays: 35,
      effectiveLastWorkingDay: "2026-04-10",
    });

    // Property-based: shortfall is always >= 0 and <= noticeDays when requested >= submission
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 120 }),
        fc.integer({ min: 0, max: 120 }),
        (noticeDays, servedDays) => {
          const sub = "2026-04-01";
          const req = addDaysIso(sub, servedDays);
          const out = calculateNoticeAndShortfall(sub, req, noticeDays);
          expect(out.shortfallDays).toBe(Math.max(0, noticeDays - servedDays));
        }
      ),
      { numRuns: 200 }
    );
  });

  it("enforces the Absconding Hard Safety Rule (never auto-terminates without explicit HR decision)", () => {
    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 5,
        hrDecision: "pending",
        employeeReturned: false,
      })
    ).toEqual({
      nextStage: "detected",
      canTerminate: false,
      alertOverdueHrDecision: false,
    });

    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 7,
        hrDecision: "pending",
        employeeReturned: false,
      }).nextStage
    ).toBe("manager_escalated");

    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 10,
        hrDecision: "pending",
        employeeReturned: false,
      }).nextStage
    ).toBe("hr_review");

    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 14,
        hrDecision: "pending",
        employeeReturned: false,
      })
    ).toEqual({
      nextStage: "notice_1_sent",
      canTerminate: false,
      alertOverdueHrDecision: true,
    });

    // Day 18 with hrDecision='pending' MUST NOT terminate — blocks & alerts HR!
    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 18,
        hrDecision: "pending",
        employeeReturned: false,
      })
    ).toEqual({
      nextStage: "notice_1_sent",
      canTerminate: false,
      alertOverdueHrDecision: true,
    });

    // Day 16 with explicit HR terminate decision -> allows termination
    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 16,
        hrDecision: "terminate",
        employeeReturned: false,
      })
    ).toEqual({
      nextStage: "terminated",
      canTerminate: true,
      alertOverdueHrDecision: false,
    });

    // Employee returning resolves immediately regardless of days
    expect(
      evaluateAbscondingStage({
        consecutiveAbsentDays: 17,
        hrDecision: "pending",
        employeeReturned: true,
      }).nextStage
    ).toBe("resolved_returned");
  });

  it("evaluates self-contained Auto-Promotion eligibility cleanly", () => {
    const rule = {
      minMonthsInGrade: 12,
      requireNoActivePip: true,
      minAssessmentScore: 75,
      minAttendancePct: 90,
    };

    expect(
      evaluatePromotionEligibility(
        {
          monthsInGrade: 15,
          hasActivePip: false,
          assessmentScore: 88,
          attendancePct: 95,
        },
        rule
      )
    ).toEqual({ eligible: true, failedCriteria: [] });

    const failed = evaluatePromotionEligibility(
      {
        monthsInGrade: 6,
        hasActivePip: true,
        assessmentScore: 60,
        attendancePct: 80,
      },
      rule
    );
    expect(failed.eligible).toBe(false);
    expect(failed.failedCriteria).toHaveLength(4);
  });

  it("renders letter templates safely with XSS HTML escaping on dynamic values", () => {
    const rendered = renderLetterTemplate(
      "<p>Dear <strong>{{employeeName}}</strong> ({{employeeCode}}) — {{missing}}</p>",
      {
        employeeName: '<script>alert("xss")</script>Ananya',
        employeeCode: "ACME-0007",
      }
    );
    expect(rendered).toContain(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;Ananya"
    );
    expect(rendered).toContain("(ACME-0007)");
    expect(rendered).not.toContain("<script>");
  });
});
