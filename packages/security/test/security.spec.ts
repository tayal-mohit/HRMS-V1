import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AUDIT_GENESIS_HASH,
  ROLE_RANK,
  SecurityPolicyError,
  assertAccessAllowed,
  assertCanManageRole,
  assertNoSelfApproval,
  buildTotpUri,
  computeAuditRowHash,
  computeBlindIndex,
  createCsrfToken,
  decryptPiiString,
  encryptPiiField,
  generateEd25519KeyPairPem,
  generateOpaqueToken,
  generateTotpCode,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  isPasswordInHistory,
  maskAadhaar,
  maskBankAccount,
  maskPan,
  signAccessToken,
  validatePasswordStrength,
  verifyAccessToken,
  verifyAuditChain,
  verifyCsrfToken,
  verifyPassword,
  verifyTotpCode,
  type ActorSecurityProfile,
} from "../src/index.js";

const makeActor = (
  overrides: Partial<ActorSecurityProfile> = {}
): ActorSecurityProfile => ({
  userId: "u-1",
  organizationId: "org-a",
  employeeId: "emp-1",
  maxRank: ROLE_RANK.HR_EXECUTIVE,
  canViewConfidentialComp: false,
  isPlatformSuperAdmin: false,
  scopeType: "ORG",
  orgPath: "root.hr1",
  allowedLocationIds: [],
  permissions: ["hr.employees:read", "core.roles:read"],
  permVersion: 1,
  ...overrides,
});

describe("Role Rank & Zero-Trust Policy Invariants", () => {
  it("blocks cross-tenant access for non-super-admin roles", () => {
    const actor = makeActor({ maxRank: ROLE_RANK.ORG_ADMIN });
    expect(() =>
      assertAccessAllowed(actor, {
        organizationId: "org-b",
        employeeId: "emp-99",
        sensitivityRank: ROLE_RANK.EMPLOYEE,
      })
    ).toThrowError(SecurityPolicyError);
  });

  it("blocks upward and peer rank access for operational roles L0-L6", () => {
    const hr = makeActor({ maxRank: ROLE_RANK.HR_EXECUTIVE });
    // Lower rank allowed
    expect(() =>
      assertAccessAllowed(hr, {
        organizationId: "org-a",
        employeeId: "emp-2",
        sensitivityRank: ROLE_RANK.REGIONAL_MANAGER,
      })
    ).not.toThrow();

    // Peer rank L5 blocked
    expect(() =>
      assertAccessAllowed(hr, {
        organizationId: "org-a",
        employeeId: "emp-peer",
        sensitivityRank: ROLE_RANK.HR_EXECUTIVE,
      })
    ).toThrow(/peer or higher-rank/i);

    // Higher rank L7 blocked
    expect(() =>
      assertAccessAllowed(hr, {
        organizationId: "org-a",
        employeeId: "emp-cxo",
        sensitivityRank: ROLE_RANK.ORG_ADMIN,
      })
    ).toThrow(/peer or higher-rank/i);

    // Self access allowed even when sensitivityRank equals actor rank
    expect(() =>
      assertAccessAllowed(hr, {
        organizationId: "org-a",
        employeeId: "emp-1",
        sensitivityRank: ROLE_RANK.HR_EXECUTIVE,
      })
    ).not.toThrow();

    // L7 Org Admin cannot access L8 Platform Super Admin record
    const orgAdmin = makeActor({
      maxRank: ROLE_RANK.ORG_ADMIN,
      employeeId: "emp-admin",
    });
    expect(() =>
      assertAccessAllowed(orgAdmin, {
        organizationId: "org-a",
        employeeId: "emp-super",
        sensitivityRank: ROLE_RANK.SUPER_ADMIN,
      })
    ).toThrow(/higher authority tier/i);
  });

  it("enforces Executive Compensation Shield even for L6 Payroll Specialists", () => {
    const payroll = makeActor({
      maxRank: ROLE_RANK.PAYROLL_SPECIALIST,
      canViewConfidentialComp: false,
    });
    expect(() =>
      assertAccessAllowed(
        payroll,
        {
          organizationId: "org-a",
          employeeId: "emp-exec",
          sensitivityRank: ROLE_RANK.HR_EXECUTIVE,
          isConfidentialComp: true,
        },
        { requirePayrollCompAccess: true }
      )
    ).toThrow(/executive compensation/i);

    const cxo = makeActor({
      maxRank: ROLE_RANK.ORG_ADMIN,
      canViewConfidentialComp: true,
    });
    expect(() =>
      assertAccessAllowed(
        cxo,
        {
          organizationId: "org-a",
          employeeId: "emp-exec",
          sensitivityRank: ROLE_RANK.ORG_ADMIN,
          isConfidentialComp: true,
        },
        { requirePayrollCompAccess: true }
      )
    ).not.toThrow();
  });

  it("enforces Segregation of Duties (no self-approval) and role escalation guards", () => {
    const mgr = makeActor({
      employeeId: "emp-10",
      maxRank: ROLE_RANK.HR_EXECUTIVE,
      permissions: ["hr.employees:read"],
    });
    expect(() => assertNoSelfApproval(mgr, "emp-10")).toThrow(/self-approval/i);
    expect(() => assertNoSelfApproval(mgr, "emp-11")).not.toThrow();

    // Cannot assign peer/higher role
    expect(() => assertCanManageRole(mgr, ROLE_RANK.HR_EXECUTIVE)).toThrow(
      /rank equal to or above/i
    );
    // Cannot grant permission actor doesn't hold
    expect(() =>
      assertCanManageRole(mgr, ROLE_RANK.LINE_MANAGER, ["payroll.runs:manage"])
    ).toThrow(/do not hold/i);
    // Valid grant succeeds
    expect(() =>
      assertCanManageRole(mgr, ROLE_RANK.LINE_MANAGER, ["hr.employees:read"])
    ).not.toThrow();
  });
});

describe("PII Vault AES-256-GCM Encryption, Blind Index & Masking", () => {
  const keyB64 = crypto.randomBytes(32).toString("base64");
  const pepper = "super-secret-pepper-value-for-blind-index";

  it("encrypts and decrypts PII with tamper detection on ciphertext and keyVersion", () => {
    const enc = encryptPiiField("123456789012", keyB64, "v1");
    expect(decryptPiiString(enc.ciphertext, keyB64, "v1")).toBe("123456789012");

    // Tampered ciphertext fails GCM auth tag verification
    const tampered = Buffer.from(enc.ciphertext);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    expect(() => decryptPiiString(tampered, keyB64, "v1")).toThrow();

    // Wrong keyVersion AAD fails
    expect(() => decryptPiiString(enc.ciphertext, keyB64, "v2")).toThrow();

    // Malformed key & too-short ciphertext fail cleanly
    expect(() => encryptPiiField("secret", "c2hvcnQ=", "v1")).toThrow(/32 bytes/i);
    expect(() => decryptPiiString(Buffer.from("tiny"), keyB64, "v1")).toThrow(/Invalid encrypted PII payload/i);
  });

  it("produces deterministic normalized HMAC blind indexes and proper masks", () => {
    expect(computeBlindIndex("1234-5678-9012", pepper)).toBe(
      computeBlindIndex("1234 5678 9012", pepper)
    );
    expect(computeBlindIndex("abcde1234f", pepper)).toBe(
      computeBlindIndex("ABCDE1234F", pepper)
    );
    expect(maskAadhaar("1234-5678-4821")).toBe("XXXX-XXXX-4821");
    expect(maskAadhaar("12")).toBe("XXXX-XXXX-XXXX");
    expect(maskPan("ABCDE1234F")).toBe("XXXXX1234X");
    expect(maskPan("ABC")).toBe("XXXXXXXXXX");
    expect(maskBankAccount("00011223349012")).toBe("XXXXXXXXXX9012");
    expect(maskBankAccount("123")).toBe("XXXX");
  });
});

describe("Argon2id Passwords, EdDSA JWTs, CSRF, TOTP & Audit Chain", () => {
  it("hashes and verifies passwords with Argon2id and checks history & strength", async () => {
    const strong = "Str0ng!Pass#2026";
    expect(validatePasswordStrength(strong).valid).toBe(true);
    expect(validatePasswordStrength("weak").valid).toBe(false);

    const hash = await hashPassword(strong);
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(strong, hash)).toBe(true);
    expect(await verifyPassword("Wrong!Pass#2026", hash)).toBe(false);
    expect(await verifyPassword(strong, "malformed-hash")).toBe(false);
    expect(await verifyPassword(strong, "$unknown$a$b$c")).toBe(false);
    expect(await isPasswordInHistory(strong, [hash])).toBe(true);
    expect(await isPasswordInHistory("Other!Pass#2026", [hash])).toBe(false);

    // Verify scrypt compatibility branch (Node 22 fallback hashes)
    const salt = crypto.randomBytes(16);
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        strong,
        salt,
        32,
        { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(key))
      );
    });
    const scryptEncoded = `$scrypt$N=32768,r=8,p=1$${salt.toString("base64")}$${derived.toString("base64")}`;
    expect(await verifyPassword(strong, scryptEncoded)).toBe(true);
    expect(await verifyPassword("Wrong!Pass#2026", scryptEncoded)).toBe(false);
  });

  it("signs and verifies Ed25519 access tokens and CSRF tokens", async () => {
    const { privateKeyPem, publicKeyPem } = generateEd25519KeyPairPem();
    const jwt = await signAccessToken(
      {
        sub: "user-1",
        orgId: "org-1",
        empId: "emp-1",
        rank: ROLE_RANK.ORG_ADMIN,
        pv: 2,
        sid: "sess-1",
        mcp: false,
        mfa: true,
        sa: false,
      },
      privateKeyPem,
      900
    );
    const verified = await verifyAccessToken(jwt, publicKeyPem);
    expect(verified.sub).toBe("user-1");
    expect(verified.rank).toBe(ROLE_RANK.ORG_ADMIN);

    const csrf = createCsrfToken("sess-1", "csrf-secret-key-123456");
    expect(verifyCsrfToken(csrf, "sess-1", "csrf-secret-key-123456")).toBe(true);
    expect(verifyCsrfToken(csrf, "sess-2", "csrf-secret-key-123456")).toBe(false);

    const opaque = generateOpaqueToken();
    expect(hashOpaqueToken(opaque)).toHaveLength(64);
  });

  it("generates and verifies RFC-6238 TOTP MFA codes", () => {
    const secret = generateTotpSecret();
    const uri = buildTotpUri(secret, "admin@acme.com", "HRMS");
    expect(uri).toContain("otpauth://totp/");
    const now = 1_750_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 29_000)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now)).toBe(false);
  });

  it("verifies intact SHA-256 audit hash chains and detects tampering", () => {
    const row1Base = {
      prevRowHash: AUDIT_GENESIS_HASH,
      organizationId: "org-1",
      occurredAtIso: "2026-04-01T10:00:00.000Z",
      actorUserId: "u-1",
      impersonatedUserId: null,
      action: "auth.login",
      resourceType: "auth_session",
      resourceId: "s-1",
      httpStatus: 200,
      diffJson: { method: "password" },
    };
    const row1 = { ...row1Base, rowHash: computeAuditRowHash(row1Base) };

    const row2Base = {
      ...row1Base,
      prevRowHash: row1.rowHash,
      action: "role.update",
      diffJson: { b: 2, a: 1 },
    };
    const row2 = { ...row2Base, rowHash: computeAuditRowHash(row2Base) };

    expect(verifyAuditChain([row1, row2])).toEqual({
      valid: true,
      brokenAtIndex: null,
    });

    // Tamper with row1 action & test broken prevRowHash link
    const tampered = [{ ...row1, action: "auth.bypass" }, row2];
    expect(verifyAuditChain(tampered)).toEqual({
      valid: false,
      brokenAtIndex: 0,
    });
    const brokenLink = [
      row1,
      { ...row2, prevRowHash: "0".repeat(64) },
    ];
    expect(verifyAuditChain(brokenLink)).toEqual({
      valid: false,
      brokenAtIndex: 1,
    });
    // Canonical JSON with arrays & nested null values
    const arrayHash = computeAuditRowHash({
      ...row1Base,
      diffJson: [{ z: 1, a: null }, [3, 2, 1]],
    });
    expect(arrayHash).toHaveLength(64);
  });
});
