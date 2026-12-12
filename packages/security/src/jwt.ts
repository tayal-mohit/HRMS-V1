import crypto from "node:crypto";
import { SignJWT, jwtVerify, importPKCS8, importSPKI } from "jose";
import type { RoleRankLevel } from "./roles.js";

export interface AccessTokenClaims {
  sub: string; // userId
  orgId: string;
  empId: string | null;
  rank: RoleRankLevel;
  pv: number; // permVersion
  sid: string; // sessionId
  mcp: boolean; // mustChangePassword
  mfa: boolean; // mfaVerified
  sa: boolean; // isPlatformSuperAdmin
}

export interface Ed25519KeyPairPem {
  privateKeyPem: string;
  publicKeyPem: string;
}

export function generateEd25519KeyPairPem(): Ed25519KeyPairPem {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  return {
    privateKeyPem: privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString(),
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
}

export async function signAccessToken(
  claims: AccessTokenClaims,
  privateKeyPem: string,
  ttlSeconds = 900,
  issuer = "hrms-api"
): Promise<string> {
  const key = await importPKCS8(privateKeyPem, "EdDSA");
  return new SignJWT({
    orgId: claims.orgId,
    empId: claims.empId,
    rank: claims.rank,
    pv: claims.pv,
    sid: claims.sid,
    mcp: claims.mcp,
    mfa: claims.mfa,
    sa: claims.sa,
  })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(issuer)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key);
}

export async function verifyAccessToken(
  token: string,
  publicKeyPem: string,
  issuer = "hrms-api"
): Promise<AccessTokenClaims & { jti: string; exp: number }> {
  const key = await importSPKI(publicKeyPem, "EdDSA");
  const { payload } = await jwtVerify(token, key, {
    algorithms: ["EdDSA"],
    issuer,
  });

  if (!payload.sub || typeof payload.orgId !== "string" || !payload.jti) {
    throw new Error("Malformed access token claims.");
  }

  return {
    sub: payload.sub,
    orgId: payload.orgId,
    empId: typeof payload.empId === "string" ? payload.empId : null,
    rank: Number(payload.rank) as RoleRankLevel,
    pv: Number(payload.pv),
    sid: String(payload.sid),
    mcp: Boolean(payload.mcp),
    mfa: Boolean(payload.mfa),
    sa: Boolean(payload.sa),
    jti: payload.jti,
    exp: Number(payload.exp ?? 0),
  };
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Signed Double-Submit CSRF token tied to sessionId.
 */
export function createCsrfToken(sessionId: string, secret: string): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${sessionId}.${nonce}`)
    .digest("base64url");
  return `${nonce}.${sig}`;
}

export function verifyCsrfToken(
  token: string,
  sessionId: string,
  secret: string
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [nonce, providedSig] = parts;
  if (!nonce || !providedSig) return false;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${sessionId}.${nonce}`)
    .digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
