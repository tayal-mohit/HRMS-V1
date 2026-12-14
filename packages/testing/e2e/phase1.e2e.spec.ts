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

async function chooseDropdownOption(
  page: Page,
  trigger: ReturnType<Page["getByRole"]>,
  optionText: string | RegExp
) {
  await trigger.click();
  const listbox = page.getByRole("listbox");
  await expect(listbox).toBeVisible();
  await listbox.getByRole("option", { name: optionText }).first().click();
  await expect(listbox).toBeHidden();
}

async function authedApi<T>(
  page: Page,
  path: string,
  method: "GET" | "POST" | "PUT" | "PATCH" = "GET",
  body?: unknown
): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ apiUrl, reqPath, reqMethod, reqBody }) => {
      const csrf =
        document.cookie
          .split("; ")
          .find((c) => c.startsWith("csrf_token="))
          ?.split("=")[1] ?? "";
      const headers: Record<string, string> = {};
      if (reqBody !== undefined) headers["Content-Type"] = "application/json";
      if (reqMethod !== "GET" && csrf) {
        headers["X-CSRF-Token"] = decodeURIComponent(csrf);
      }
      const res = await fetch(`${apiUrl}${reqPath}`, {
        method: reqMethod,
        credentials: "include",
        headers,
        body: reqBody !== undefined ? JSON.stringify(reqBody) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as T;
      return { status: res.status, data: json };
    },
    { apiUrl: API_URL, reqPath: path, reqMethod: method, reqBody: body }
  );
}

test.describe.serial("HRMS Phase 1 — Multi-Tenant Masters (M0) & Employee Lifecycle (M1) Browser E2E", () => {
  const runStamp = Date.now().toString().slice(-6);
  const deptCode = `E2E_DEPT_${runStamp}`;
  const deptName = `E2E Logistics ${runStamp}`;
  const testEmail = `kiran.e2e.${runStamp}@acme.local`;
  const testAadhaar = `99${runStamp}4321`; // 12 digits
  const testPan = `ABCDE${runStamp.slice(-4)}Z`;
  const testBankAcc = `501009${runStamp}`;

  let createdEmpId = "";
  let cxoEmpId = "";

  test("1. Masters Hub (/masters) — Create tenant master, preview Hindi Devanagari template & verify Org B isolation", async ({
    page,
  }) => {
    await loginAs(page, "cxo@acme.local");

    await page.getByRole("link", { name: "Org Masters" }).click();
    await page.waitForURL("**/masters");
    await expect(page.getByText("Organization Masters Hub (M0)")).toBeVisible();

    // Verify custom branded dropdown inside Create Location drawer (no native <select>!)
    await page.getByRole("button", { name: "New Location" }).click();
    const locDialog = page.getByRole("dialog", { name: "Create Location" });
    await expect(locDialog.locator("select")).toHaveCount(0);
    await chooseDropdownOption(
      page,
      locDialog.getByRole("combobox", { name: "State" }),
      "Karnataka"
    );
    await expect(
      locDialog.getByRole("combobox", { name: "State" })
    ).toContainText("Karnataka");
    await locDialog.getByRole("button", { name: "Cancel" }).click();

    // Create new department in Org A
    await page.getByRole("button", { name: "Departments" }).click();
    await page.getByRole("button", { name: "New Department" }).click();
    const dialog = page.getByRole("dialog", { name: "Create Department" });
    await dialog.getByPlaceholder("e.g. ENG_OPS").fill(deptCode);
    await dialog.getByPlaceholder("Display name").fill(deptName);
    await dialog.getByRole("button", { name: "Save Master" }).click();

    await expect(page.getByText(deptName).first()).toBeVisible();

    // Preview seeded Devanagari Hindi letter template
    await page.getByRole("button", { name: "Letter Templates" }).click();
    await expect(page.getByText(/Hindi \(देवनागरी\)/i).first()).toBeVisible();

    // Verify Org B (Globex) NEVER sees Org A's newly created department
    await logout(page);
    await loginAs(page, "admin@globex.local");
    await page.getByRole("link", { name: "Org Masters" }).click();
    await page.waitForURL("**/masters");
    await page.getByRole("button", { name: "Departments" }).click();
    await expect(page.getByText(deptName)).toHaveCount(0);

    await logout(page);
  });

  test("2. Employee Onboarding, AES-256-GCM PII Vault & Duplicate Aadhaar 409 Conflict Block", async ({
    page,
  }) => {
    await loginAs(page, "cxo@acme.local");

    await page.getByRole("link", { name: "Employees" }).click();
    await page.waitForURL("**/hr/employees");
    await expect(
      page.getByText("Employee Directory & Onboarding (M1)")
    ).toBeVisible();

    // Onboard new employee with encrypted Aadhaar, PAN & Bank details
    await page.getByRole("button", { name: "New Employee" }).click();
    const dialog = page.getByRole("dialog", { name: "Onboard New Employee" });
    const inputs = dialog.locator("input");
    await inputs.nth(0).fill("Kiran");
    await inputs.nth(1).fill(`Verma ${runStamp}`);
    await inputs.nth(2).fill(testEmail);
    await inputs.nth(3).fill("+919820112233");
    await inputs.nth(4).fill("2026-04-15");
    await dialog.getByPlaceholder("234567890123").fill(testAadhaar);
    await dialog.getByPlaceholder("ABCDE1234F").fill(testPan);
    await dialog.getByPlaceholder("HDFC Bank").fill("HDFC Bank");
    await dialog.getByPlaceholder("501001234567").fill(testBankAcc);
    await dialog.getByPlaceholder("HDFC0001234").fill("HDFC0001234");
    await dialog.getByRole("button", { name: "Onboard Employee" }).click();

    await expect(dialog).toBeHidden();

    // Verify fixed sidebar Sign out stays inside viewport AND table sorting + pagination work cleanly
    const signOutBox = await page
      .getByRole("button", { name: "Sign out" })
      .first()
      .boundingBox();
    expect(signOutBox).not.toBeNull();
    expect(signOutBox!.y + signOutBox!.height).toBeLessThanOrEqual(900);

    await expect(page.getByText(/Page 1 of/i)).toBeVisible();
    await page.getByRole("button", { name: "Rank", exact: true }).click();
    await expect(
      page.locator('th[aria-sort="ascending"]', { hasText: "Rank" })
    ).toBeVisible();

    // Search for newly onboarded employee (tests search + auto-reset to page 1)
    const searchInput = page.getByPlaceholder("Search name, code, email...");
    await searchInput.fill(`Kiran Verma ${runStamp}`);
    await expect(page.getByText(`Kiran Verma ${runStamp}`).first()).toBeVisible();
    await searchInput.fill("");

    // Resolve created employee ID & CXO ID for subsequent assertions
    const dirRes = await authedApi<{
      employees: Array<{ id: string; workEmail: string; employeeCode: string }>;
    }>(page, "/api/v1/hr/employees");
    createdEmpId =
      dirRes.data.employees.find((e) => e.workEmail === testEmail)?.id ?? "";
    cxoEmpId =
      dirRes.data.employees.find((e) => e.employeeCode === "ACME-0001")?.id ??
      "";
    expect(createdEmpId).toBeTruthy();
    expect(cxoEmpId).toBeTruthy();

    // Attempt duplicate Aadhaar onboarding -> must be blocked with 409 Conflict!
    await page.getByRole("button", { name: "New Employee" }).click();
    const dupDialog = page.getByRole("dialog", {
      name: "Onboard New Employee",
    });
    const dupInputs = dupDialog.locator("input");
    await dupInputs.nth(0).fill("Duplicate");
    await dupInputs.nth(1).fill("Candidate");
    await dupInputs.nth(2).fill(`dup.${runStamp}@acme.local`);
    await dupInputs.nth(3).fill("+919820998877");
    await dupDialog.getByPlaceholder("234567890123").fill(testAadhaar);
    await dupDialog.getByRole("button", { name: "Onboard Employee" }).click();

    await expect(dupDialog.getByRole("alert")).toContainText(/Aadhaar/i);
    await dupDialog.getByRole("button", { name: "Cancel" }).click();

    await logout(page);
  });

  test("3. Employee 360, Audited PII Unmask (SHA-256 Chain Intact) & Strict HR Bank/Rank Denial (403)", async ({
    page,
  }) => {
    expect(createdEmpId).toBeTruthy();
    await loginAs(page, "cxo@acme.local");

    await page.goto(`/hr/employees/${createdEmpId}`);
    await expect(page.getByText(`Kiran Verma ${runStamp}`).first()).toBeVisible();

    // Switch to PII Vault tab -> confirm masked by default
    await page.getByRole("button", { name: "Encrypted PII Vault" }).click();
    await expect(
      page.getByText(`XXXX-XXXX-${testAadhaar.slice(-4)}`)
    ).toBeVisible();

    // Perform audited unmask with reason
    await page.getByRole("button", { name: "Audited Unmask" }).click();
    const unmaskDialog = page.getByRole("dialog", {
      name: "Audited PII Unmask Request",
    });
    await unmaskDialog.getByText(/Bank Account Number/i).click();
    await unmaskDialog
      .locator("textarea")
      .fill("Statutory EPFO KYC verification for E2E audit check");
    await unmaskDialog
      .getByRole("button", { name: "Unmask & Audit Log" })
      .click();

    await expect(page.getByTestId("unmasked-aadhaar")).toHaveText(testAadhaar);
    await expect(page.getByTestId("unmasked-pan")).toHaveText(testPan);
    await expect(page.getByTestId("unmasked-bank")).toHaveText(testBankAcc);

    // Verify immutable SHA-256 audit log recorded pii.unmasked and chain is INTACT
    await page.getByRole("link", { name: "Security Audit" }).click();
    await page.waitForURL("**/admin/audit");
    await expect(page.getByText("pii.unmasked").first()).toBeVisible();
    await page.getByRole("button", { name: "Verify SHA-256 Chain" }).click();
    await expect(page.getByText(/Integrity check: INTACT/i)).toBeVisible();

    // Logout & sign in as L5 HR Executive -> verify bank unmask (no pii.bank:unmask) and L7 CXO access are DENIED
    await logout(page);
    await loginAs(page, "hr@acme.local");

    const hrBankAttempt = await authedApi(
      page,
      `/api/v1/hr/employees/${createdEmpId}/pii/unmask`,
      "POST",
      {
        fields: ["bankAccount"],
        reason: "Unauthorized bank check by L5 HR",
      }
    );
    expect(hrBankAttempt.status).toBe(403);

    const hrCxoAttempt = await authedApi(
      page,
      `/api/v1/hr/employees/${cxoEmpId}/pii/unmask`,
      "POST",
      {
        fields: ["aadhaar"],
        reason: "Unauthorized CXO rank escalation check",
      }
    );
    expect(hrCxoAttempt.status).toBe(403);

    await logout(page);
  });

  test("4. Interactive Org Chart (ltree) & 3-Stage Bulk Employee Excel/CSV Import", async ({
    page,
  }) => {
    await loginAs(page, "cxo@acme.local");

    // Org Chart check
    await page.getByRole("link", { name: "Org Chart" }).click();
    await page.waitForURL("**/hr/org-chart");
    await expect(
      page.getByText("Interactive Organization Hierarchy")
    ).toBeVisible();
    await expect(page.getByText("ACME-0001")).toBeVisible();
    await expect(page.getByText("ACME-0007")).toBeVisible();

    // 3-Stage Bulk Import check (Sample -> Validate 1 valid + 1 invalid -> Commit)
    await page.getByRole("link", { name: "Employees" }).click();
    await page.waitForURL("**/hr/employees");
    await page.getByRole("button", { name: "Bulk Import" }).click();
    const impDialog = page.getByRole("dialog", {
      name: "3-Stage Bulk Employee Import",
    });
    await impDialog
      .getByRole("button", { name: /Load Demo CSV/i })
      .click();
    await impDialog
      .getByRole("button", { name: /Stage 2: Validate & Preview/i })
      .click();

    await expect(impDialog.getByText("Valid: 1")).toBeVisible();
    await expect(impDialog.getByText("Errors: 1")).toBeVisible();
    await expect(impDialog.getByText(/Row 3/i)).toBeVisible();

    await impDialog
      .getByRole("button", { name: /Stage 3: Commit 1 Valid Row/i })
      .click();
    await expect(
      impDialog.getByText(/Imported 1 employee\(s\) successfully/i)
    ).toBeVisible();

    await impDialog.getByRole("button", { name: "Close panel" }).click();
    await logout(page);
  });

  test("5. Lifecycle Workflows — Transfer, SoD Self-Approval Block, Absconding Human-HR Safety Rule & Hindi Letter", async ({
    page,
  }) => {
    expect(createdEmpId).toBeTruthy();
    await loginAs(page, "cxo@acme.local");

    // Verify Segregation of Duties: CXO cannot create a PIP against themselves (403 SELF_APPROVAL_FORBIDDEN)
    const sodRes = await authedApi<{ code?: string }>(
      page,
      "/api/v1/hr/pips",
      "POST",
      {
        employeeId: cxoEmpId,
        startDate: "2026-05-01",
        endDate: "2026-06-30",
        reason: "Self PIP SoD check",
        improvementGoals: "Should be rejected by SoD guard",
        milestones: [],
      }
    );
    expect(sodRes.status).toBe(403);
    expect(sodRes.data.code).toBe("SELF_APPROVAL_FORBIDDEN");

    // Transfer workflow in UI
    await page.getByRole("link", { name: "HR Lifecycle" }).click();
    await page.waitForURL("**/hr/lifecycle");
    await page.getByRole("button", { name: "New Transfer" }).click();
    const trDialog = page.getByRole("dialog", {
      name: "Create Transfer Request",
    });
    await trDialog.locator("textarea").fill("Permanent branch expansion transfer");
    await chooseDropdownOption(
      page,
      trDialog.getByRole("combobox", { name: "Employee" }),
      `Kiran Verma ${runStamp}`
    );
    await trDialog.getByRole("button", { name: "Submit" }).click();
    await expect(trDialog).toBeHidden();

    const transferRow = page
      .locator("tr", { hasText: `Kiran Verma ${runStamp}` })
      .first();
    await expect(transferRow).toBeVisible();
    await transferRow.getByRole("button", { name: "Approve" }).click();
    await expect(
      page.getByText(/Transfer approved and employee org path updated/i)
    ).toBeVisible();

    // Absconding Hard Safety Rule: +5 Days never auto-terminates without explicit HR decision
    await page.getByRole("button", { name: "Absconding" }).click();
    await page.getByRole("button", { name: "Log Absconding" }).click();
    const absDialog = page.getByRole("dialog", { name: "Log Absconding Case" });
    await chooseDropdownOption(
      page,
      absDialog.getByRole("combobox", { name: "Employee" }),
      `Kiran Verma ${runStamp}`
    );
    await absDialog.getByRole("button", { name: "Submit" }).click();
    await expect(absDialog).toBeHidden();

    const absRow = page
      .locator("tr", { hasText: `Kiran Verma ${runStamp}` })
      .first();
    await absRow.getByRole("button", { name: "+5 Days" }).click();
    await expect(
      page.getByText(/never auto-terminated without HR decision/i)
    ).toBeVisible();
    await absRow.getByRole("button", { name: "Returned" }).click();
    await expect(
      page.getByText(/Marked employee returned to duty/i)
    ).toBeVisible();

    // Issue Devanagari Hindi Letter & verify UTF-8 render
    await page.getByRole("button", { name: "HR Letters" }).click();
    await page.getByRole("button", { name: "Issue Letter" }).click();
    const ltrDialog = page.getByRole("dialog", {
      name: "Issue Dynamic HR Letter",
    });
    await chooseDropdownOption(
      page,
      ltrDialog.getByRole("combobox", { name: "Employee" }),
      `Kiran Verma ${runStamp}`
    );
    await chooseDropdownOption(
      page,
      ltrDialog.getByRole("combobox", { name: "Letter Template" }),
      /\(HI\)/
    );
    await ltrDialog.getByRole("button", { name: "Submit" }).click();
    await expect(ltrDialog).toBeHidden();

    const ltrRow = page
      .locator("tr", { hasText: `Kiran Verma ${runStamp}` })
      .first();
    await ltrRow.getByRole("button", { name: "Preview" }).click();
    await expect(page.getByRole("dialog")).toContainText("सूचना");
    await page.getByRole("button", { name: "Close panel" }).click();

    await logout(page);
  });

  test("6. Full Exit Separation — Resignation -> HR Approve (Auto-Clearance) -> 4 Dept Sign-offs -> FnF & Relieving Letter", async ({
    page,
  }) => {
    expect(createdEmpId).toBeTruthy();
    await loginAs(page, "cxo@acme.local");

    // Log resignation on behalf of Kiran Verma directly via HR Lifecycle UI
    await page.getByRole("link", { name: "HR Lifecycle" }).click();
    await page.waitForURL("**/hr/lifecycle");
    await page.getByRole("button", { name: "Resignations" }).click();
    await page.getByRole("button", { name: "Log Resignation" }).click();
    const resigDialog = page.getByRole("dialog", {
      name: "Log Resignation (On Behalf)",
    });
    await chooseDropdownOption(
      page,
      resigDialog.getByRole("combobox", { name: "Employee" }),
      `Kiran Verma ${runStamp}`
    );
    await resigDialog.locator('input[type="date"]').fill("2026-06-30");
    await resigDialog.locator("textarea").fill("Relocating to another city");
    await resigDialog.getByRole("button", { name: "Submit" }).click();
    await expect(resigDialog).toBeHidden();

    const resRow = page
      .locator("tr", { hasText: `Kiran Verma ${runStamp}` })
      .first();
    await expect(resRow).toBeVisible();
    await resRow.getByRole("button", { name: "HR Approve" }).click();
    await expect(
      page.getByText(/auto-spawned departmental clearances/i)
    ).toBeVisible();

    // Sign off every departmental clearance review then complete FnF Exit
    await page.getByRole("button", { name: "Clearances & FnF" }).click();
    const clearanceCard = page
      .locator("div.rounded-xl", { hasText: `Kiran Verma ${runStamp}` })
      .filter({ has: page.getByRole("button", { name: /Complete FnF/i }) })
      .first();
    await expect(clearanceCard).toBeVisible();

    const clearButtons = clearanceCard.getByRole("button", {
      name: "Clear",
      exact: true,
    });
    const count = await clearButtons.count();
    expect(count).toBeGreaterThanOrEqual(4);
    for (let remaining = count; remaining > 0; remaining -= 1) {
      await clearButtons.first().click();
      await expect(clearButtons).toHaveCount(remaining - 1);
    }

    await clearanceCard
      .getByRole("button", { name: /Complete FnF & Exit/i })
      .click();
    await expect(
      page.getByText(/FnF completed: employee exited, sessions revoked/i)
    ).toBeVisible();

    // Confirm auto-issued Relieving Letter exists
    await page.getByRole("button", { name: "HR Letters" }).click();
    await expect(
      page.getByText(`Relieving Letter — Kiran Verma ${runStamp}`).first()
    ).toBeVisible();

    await logout(page);
  });

  test("7. Employee Self-Service (/me) on Mobile 390px — Zero Horizontal Overflow, Profile Edit & Digital Letter Signature", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "employee@acme.local");

    // Navigate via mobile bottom navigation bar
    await page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await page.waitForURL("**/me");
    await expect(page.getByText("My HR Letters")).toBeVisible();

    // Zero horizontal overflow invariant on 390px mobile viewport
    const meOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(meOverflow).toBeLessThanOrEqual(1);

    // Update self-service emergency contact
    await page.getByRole("button", { name: "Save Details" }).click();
    await expect(
      page.getByText("Contact & emergency details saved.")
    ).toBeVisible();

    // Digitally sign / verify Appointment Letter
    const reviewSignBtn = page
      .getByRole("button", { name: "Review & Sign" })
      .first();
    if (await reviewSignBtn.isVisible()) {
      await reviewSignBtn.click();
      const signDialog = page.getByRole("dialog");
      await signDialog
        .getByRole("button", { name: /Acknowledge & Digitally Sign Letter/i })
        .click();
      await expect(signDialog).toBeHidden();
    }
    await expect(page.getByText("acknowledged").first()).toBeVisible();

    // Verify Org Chart on Mobile 390px also has zero horizontal overflow
    await page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("link", { name: "Chart" })
      .click();
    await page.waitForURL("**/hr/org-chart");
    await expect(
      page.getByText("Interactive Organization Hierarchy")
    ).toBeVisible();

    const chartOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(chartOverflow).toBeLessThanOrEqual(1);

    await logout(page);
  });
});
