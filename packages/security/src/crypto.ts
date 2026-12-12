import crypto from "node:crypto";

const AES_ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export interface EncryptedBlob {
  ciphertext: Buffer;
  keyVersion: string;
}

/**
 * Encrypts sensitive PII (Aadhaar, PAN, Bank Account, MFA secret, Face Embedding)
 * using AES-256-GCM with an authenticated key-version AAD header.
 * Wire layout: [12-byte IV][16-byte AuthTag][ciphertext]
 */
export function encryptPiiField(
  plaintext: string | Buffer,
  masterKeyBase64: string,
  keyVersion = "v1"
): EncryptedBlob {
  const key = Buffer.from(masterKeyBase64, "base64");
  if (key.length !== 32) {
    throw new Error("PII master key must decode to exactly 32 bytes (256-bit).");
  }

  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGO, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  cipher.setAAD(Buffer.from(keyVersion, "utf8"));

  const input = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
  const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: Buffer.concat([iv, authTag, encrypted]),
    keyVersion,
  };
}

/**
 * Decrypts AES-256-GCM PII blob and verifies authenticity tag + keyVersion AAD.
 */
export function decryptPiiField(
  blob: Buffer,
  masterKeyBase64: string,
  keyVersion = "v1"
): Buffer {
  const key = Buffer.from(masterKeyBase64, "base64");
  if (key.length !== 32) {
    throw new Error("PII master key must decode to exactly 32 bytes (256-bit).");
  }
  if (blob.length < IV_BYTES + AUTH_TAG_BYTES) {
    throw new Error("Invalid encrypted PII payload.");
  }

  const iv = blob.subarray(0, IV_BYTES);
  const authTag = blob.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES);
  const encrypted = blob.subarray(IV_BYTES + AUTH_TAG_BYTES);

  const decipher = crypto.createDecipheriv(AES_ALGO, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAAD(Buffer.from(keyVersion, "utf8"));
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export function decryptPiiString(
  blob: Buffer,
  masterKeyBase64: string,
  keyVersion = "v1"
): string {
  return decryptPiiField(blob, masterKeyBase64, keyVersion).toString("utf8");
}

/**
 * Computes a normalized HMAC-SHA256 blind index for exact-match deduplication
 * (Aadhaar / PAN / Fraud Blacklist) without storing plaintext values.
 */
export function computeBlindIndex(rawValue: string, pepper: string): string {
  if (!pepper || pepper.length < 16) {
    throw new Error("HMAC blind-index pepper must be at least 16 characters.");
  }
  const normalized = rawValue.replace(/[\s-]+/g, "").trim().toUpperCase();
  return crypto
    .createHmac("sha256", pepper)
    .update(normalized, "utf8")
    .digest("hex");
}

export function maskAadhaar(aadhaar: string): string {
  const digits = aadhaar.replace(/\D/g, "");
  if (digits.length < 4) return "XXXX-XXXX-XXXX";
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(pan: string): string {
  const cleaned = pan.replace(/\s+/g, "").toUpperCase();
  if (cleaned.length < 5) return "XXXXXXXXXX";
  return `XXXXX${cleaned.slice(-5, -1)}X`;
}

export function maskBankAccount(accountNumber: string): string {
  const cleaned = accountNumber.replace(/\s+/g, "");
  if (cleaned.length <= 4) return "XXXX";
  return `${"X".repeat(cleaned.length - 4)}${cleaned.slice(-4)}`;
}
