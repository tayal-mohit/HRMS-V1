import { expect, test, type Page } from "@playwright/test";

const API_URL = process.env.E2E_API_URL ?? "http://localhost:4000";
const DEFAULT_PASS = "Admin@12345!";

async function loginAs(page: Page, email: string, password = DEFAULT_PASS) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByText(/Welcome back,/i)).toBeVisible();
}

async function logout(page: Page) {
  const signOutBtn = page.getByRole("button", { name: "Sign out" }).first();
  await signOutBtn.click();
  await page.waitForURL("**/login");
}

test.describe("HRMS Phase 0 — Full-Stack Zero-Trust & White-Label Browser E2E", () => {
  test("1. API healthz/readyz, Swagger docs, security headers, and unauthenticated deny-by-default", async ({
    page,
    request,
  }) => {
    const health = await request.get(`${API_URL}/api/v1/healthz`);
    expect(health.ok()).toBe(true);
    const healthJson = (await health.json()) as { status: string };
    expect(healthJson.status).toBe("ok");

    const ready = await request.get(`${API_URL}/api/v1/readyz`);
    expect(ready.ok()).toBe(true);
    const readyJson = (await ready.json()) as {
      status: string;
      checks: { postgres: boolean; redis: boolean };
    };
    expect(readyJson.status).toBe("ready");
    expect(readyJson.checks.postgres).toBe(true);
    expect(readyJson.checks.redis).toBe(true);

    // Unauthenticated API call must fail closed with 401
    const unauthApi = await request.get(`${API_URL}/api/v1/core/employees`);
    expect(unauthApi.status()).toBe(401);

    // Swagger UI must load cleanly via @fastify/static
    const docsRes = await page.goto(`${API_URL}/api/docs`);
    expect(docsRes?.ok()).toBe(true);
    await expect(page).toHaveTitle(/Swagger UI/i);

    // Unauthenticated web route redirects to /login with hardened headers
    const dashRes = await page.goto("/dashboard");
    expect(page.url()).toContain("/login");
    expect(dashRes?.headers()["x-frame-options"]).toBe("DENY");
    expect(dashRes?.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("2. Rejects invalid credentials cleanly without leaking user enumeration", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.locator("#email").fill("cxo@acme.local");
    await page.locator("#password").fill("WrongPass@999!");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(
      page.getByText(/Invalid email or password/i)
    ).toBeVisible();
    expect(page.url()).toContain("/login");
  });

  test("3. CXO (L7) full governance: RLS view, BullMQ job, custom role, escalation guard, audit SHA-256 chain, white-label settings & CSRF", async ({
    page,
  }) => {
    await loginAs(page, "cxo@acme.local");

    // Verify L7 security tier & full Org A visibility (zero Globex rows!)
    await expect(page.getByText("Exec Comp Shield: Authorized")).toBeVisible();
    await expect(page.getByText("ACME-0001")).toBeVisible();
    await expect(page.getByText("ACME-0007")).toBeVisible();
    await expect(page.getByText("GLOBEX-0001")).toHaveCount(0);

    // Verify CXO sees executive net pay (₹3,47,500)
    await expect(page.getByText("3,47,500")).toBeVisible();

    // Verify CSRF protection: state-changing POST without X-CSRF-Token MUST return 403 CSRF_INVALID
    const csrfBlocked = await page.evaluate(async (apiUrl) => {
      const res = await fetch(`${apiUrl}/api/v1/core/sequences/next`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sequenceKey: "employee_code" }),
      });
      return { status: res.status, body: await res.json() };
    }, API_URL);
    expect(csrfBlocked.status).toBe(403);
    expect((csrfBlocked.body as { code: string }).code).toBe("CSRF_INVALID");

    // With valid double-submit CSRF cookie header -> atomic sequence succeeds!
    const csrfAllowed = await page.evaluate(async (apiUrl) => {
      const prefix = "csrf_token=";
      const match = document.cookie
        .split("; ")
        .find((c) => c.startsWith(prefix));
      const token = match ? decodeURIComponent(match.slice(prefix.length)) : "";
      const res = await fetch(`${apiUrl}/api/v1/core/sequences/next`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ sequenceKey: "employee_code" }),
      });
      return { status: res.status, body: await res.json() };
    }, API_URL);
    expect(csrfAllowed.status).toBe(201);
    expect((csrfAllowed.body as { formatted: string }).formatted).toMatch(
      /^ACME-\d{4}$/
    );

    // Trigger BullMQ Demo Async Job & watch real worker complete it (10/10)
    await page.getByRole("button", { name: /Run Demo Async Job/i }).click();
    await expect(page.getByText("demo.health_batch").first()).toBeVisible();
    await expect(page.getByText("10/10").first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("completed").first()).toBeVisible({
      timeout: 15_000,
    });

    // Roles Admin: create custom role + test privilege escalation rejection
    await page.getByRole("link", { name: "Roles & RBAC" }).first().click();
    await page.waitForURL("**/admin/roles");
    await expect(
      page.getByText("9-Tier Role Rank Hierarchy (L0–L8)")
    ).toBeVisible();

    const uniqueCode = `E2E_ROLE_${Date.now().toString().slice(-5)}`;
    await page.getByRole("button", { name: "New Role" }).click();
    await page.getByPlaceholder("AREA_HR").fill(uniqueCode);
    await page.getByPlaceholder("Area HR Coordinator").fill("E2E Coordinator");
    await page.locator('input[type="number"]').fill("2");
    await page.getByRole("button", { name: "Create Role" }).click();
    await expect(page.getByText(uniqueCode, { exact: true })).toBeVisible();

    // Attempt privilege escalation: L7 trying to create rank 8 (Super Admin) must be blocked!
    await page.getByRole("button", { name: "New Role" }).click();
    await page.getByPlaceholder("AREA_HR").fill("ILLEGAL_L8");
    await page.getByPlaceholder("Area HR Coordinator").fill("Illegal Escalation");
    await page.locator('input[type="number"]').fill("8");
    await page.getByRole("button", { name: "Create Role" }).click();
    await expect(
      page.getByText(/rank equal to or above your own/i)
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    // Users & Scopes Admin: confirm Org A users shown, 0 Globex users
    await page.getByRole("link", { name: "Users & Scopes" }).first().click();
    await page.waitForURL("**/admin/users");
    await expect(page.getByText("cxo@acme.local").first()).toBeVisible();
    await expect(page.getByText("admin@globex.local")).toHaveCount(0);

    // Security Audit Trail: verify live SHA-256 hash chain is INTACT
    await page.getByRole("link", { name: "Security Audit" }).first().click();
    await page.waitForURL("**/admin/audit");
    await expect(page.getByText("auth.login_success").first()).toBeVisible();
    await page.getByRole("button", { name: /Verify SHA-256 Chain/i }).click();
    await expect(page.getByText(/Integrity check:.*INTACT/i)).toBeVisible();

    // White-Label Tenant Settings: update brand color -> verify live CSS token updates -> restore
    await page.getByRole("link", { name: "Tenant Settings" }).first().click();
    await page.waitForURL("**/admin/settings");
    const hexInput = page.locator('input.font-mono');
    await hexInput.fill("#7C3AED");
    await page.getByRole("button", { name: /Save Tenant Settings/i }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement)
            .getPropertyValue("--brand-primary")
            .trim()
            .toUpperCase()
        )
      )
      .toBe("#7C3AED");

    // Restore default Acme blue
    await hexInput.fill("#2563EB");
    await page.getByRole("button", { name: /Save Tenant Settings/i }).click();
    await expect(page.getByText("Saved")).toBeVisible();

    await logout(page);
  });

  test("4. Payroll Specialist (L6) — Executive Comp Shield hides CXO salary & Org Settings", async ({
    page,
  }) => {
    await loginAs(page, "payroll@acme.local");

    await expect(page.getByText("Exec Comp Shield: Protected")).toBeVisible();
    // Standard workforce slips visible (HR, Manager, Site Mgrs, Employees)
    await expect(page.getByText("ACME-0003")).toBeVisible();
    // CXO employee & CXO confidential ₹3,47,500 pay MUST NOT appear!
    await expect(page.getByText("ACME-0001")).toHaveCount(0);
    await expect(page.getByText("3,47,500")).toHaveCount(0);

    // Tenant Settings nav link hidden for L6
    await expect(
      page.getByRole("link", { name: "Tenant Settings" })
    ).toHaveCount(0);

    // Direct API mutation to org settings must return 403 FORBIDDEN_PERMISSION
    const forbiddenStatus = await page.evaluate(async (apiUrl) => {
      const prefix = "csrf_token=";
      const match = document.cookie
        .split("; ")
        .find((c) => c.startsWith(prefix));
      const token = match ? decodeURIComponent(match.slice(prefix.length)) : "";
      const res = await fetch(`${apiUrl}/api/v1/core/organization`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ name: "Unauthorized Rename" }),
      });
      return res.status;
    }, API_URL);
    expect(forbiddenStatus).toBe(403);

    await logout(page);
  });

  test("5. HR Executive (L5) — Rank ceiling hides L6 Payroll & L7 CXO and shows only own payslip", async ({
    page,
  }) => {
    await loginAs(page, "hr@acme.local");

    // Sees lower ranks (L0-L4) + self
    await expect(page.getByText("ACME-0003")).toBeVisible();
    await expect(page.getByText("ACME-0004")).toBeVisible();
    await expect(page.getByText("ACME-0007")).toBeVisible();
    // Higher ranks strictly hidden by PostgreSQL FORCE RLS
    await expect(page.getByText("ACME-0001")).toHaveCount(0);
    await expect(page.getByText("ACME-0002")).toHaveCount(0);
    // Only own paid slip (₹82,500) visible; never CXO's or Payroll's
    await expect(page.getByText("82,500")).toBeVisible();
    await expect(page.getByText("1,17,500")).toHaveCount(0);

    await logout(page);
  });

  test("6. Employee (L1) on Mobile 390px — Self-only isolation, zero horizontal overflow, bottom nav & dark mode", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "employee@acme.local");

    // Mobile fixed bottom navigation visible; desktop sidebar hidden
    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" })
    ).toBeVisible();

    // Zero horizontal overflow invariant on 390px mobile viewport
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Self-only isolation: own paid slip (₹39,500) visible, employee directory API denied (403)
    await expect(page.getByText("39,500")).toBeVisible();
    const dirStatus = await page.evaluate(async (apiUrl) => {
      const res = await fetch(`${apiUrl}/api/v1/core/employees`, {
        credentials: "include",
      });
      return res.status;
    }, API_URL);
    expect(dirStatus).toBe(403);

    // Toggle dark mode cleanly
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    const isDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    );
    expect(isDark).toBe(true);
    await page.getByRole("button", { name: "Toggle color theme" }).click();

    await logout(page);
  });

  test("7. Cross-Tenant White-Label Isolation — Org B (Globex Corp) gets own green theme & 0 Acme rows", async ({
    page,
  }) => {
    await loginAs(page, "admin@globex.local");

    await expect(page.getByText("Globex Corporation").first()).toBeVisible();
    await expect(page.getByText("GLOBEX-0001")).toBeVisible();
    await expect(page.getByText("ACME-0001")).toHaveCount(0);
    await expect(page.getByText("ACME-0007")).toHaveCount(0);

    // Dynamic white-label primary color switches automatically to Globex green (#059669)
    await expect
      .poll(async () =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement)
            .getPropertyValue("--brand-primary")
            .trim()
            .toUpperCase()
        )
      )
      .toBe("#059669");

    await logout(page);
  });
});
