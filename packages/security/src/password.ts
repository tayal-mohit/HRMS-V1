import crypto from "node:crypto";

const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;
const SALT_BYTES = 16;

type Argon2Fn = (
  algorithm: "argon2id",
  parameters: {
    message: string | Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: (err: Error | null, derivedKey: Buffer) => void
) => void;

function deriveArgon2id(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number
): Promise<Buffer> {
  const argon2 = (crypto as unknown as { argon2?: Argon2Fn }).argon2;
  if (typeof argon2 === "function") {
    return new Promise((resolve, reject) => {
      argon2(
        "argon2id",
        {
          message: password,
          nonce: salt,
          memory,
          passes,
          parallelism,
          tagLength,
        },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });
  }

  // Fallback for Node 22 environments lacking crypto.argon2: scrypt N=32768
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      tagLength,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const hasNativeArgon2 =
    typeof (crypto as unknown as { argon2?: Argon2Fn }).argon2 === "function";

  const derived = await deriveArgon2id(
    password,
    salt,
    ARGON2_MEMORY_KIB,
    ARGON2_PASSES,
    ARGON2_PARALLELISM,
    ARGON2_TAG_LENGTH
  );

  if (hasNativeArgon2) {
    return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString("base64")}$${derived.toString("base64")}`;
  }
  return `$scrypt$N=32768,r=8,p=1$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  encodedHash: string
): Promise<boolean> {
  const parts = encodedHash.split("$");
  if (parts.length !== 6 && parts.length !== 5) return false;

  if (encodedHash.startsWith("$argon2id$")) {
    // ["", "argon2id", "v=19", "m=...,t=...,p=...", saltB64, hashB64]
    const paramStr = parts[3];
    const saltB64 = parts[4];
    const hashB64 = parts[5];
    if (!paramStr || !saltB64 || !hashB64) return false;

    const params = Object.fromEntries(
      paramStr.split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k, Number(v)];
      })
    );
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const derived = await deriveArgon2id(
      password,
      salt,
      params.m || ARGON2_MEMORY_KIB,
      params.t || ARGON2_PASSES,
      params.p || ARGON2_PARALLELISM,
      expected.length
    );
    return (
      derived.length === expected.length &&
      crypto.timingSafeEqual(derived, expected)
    );
  }

  if (encodedHash.startsWith("$scrypt$")) {
    const saltB64 = parts[3];
    const hashB64 = parts[4];
    if (!saltB64 || !hashB64) return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        password,
        salt,
        expected.length,
        { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(key))
      );
    });
    return (
      derived.length === expected.length &&
      crypto.timingSafeEqual(derived, expected)
    );
  }

  return false;
}

export interface PasswordPolicyResult {
  valid: boolean;
  reasons: string[];
}

export function validatePasswordStrength(password: string): PasswordPolicyResult {
  const reasons: string[] = [];
  if (password.length < 10) reasons.push("Must be at least 10 characters long");
  if (!/[A-Z]/.test(password)) reasons.push("Must include at least one uppercase letter");
  if (!/[a-z]/.test(password)) reasons.push("Must include at least one lowercase letter");
  if (!/[0-9]/.test(password)) reasons.push("Must include at least one digit");
  if (!/[^A-Za-z0-9]/.test(password)) reasons.push("Must include at least one special character");
  return { valid: reasons.length === 0, reasons };
}

export async function isPasswordInHistory(
  candidate: string,
  previousHashes: readonly string[]
): Promise<boolean> {
  for (const prev of previousHashes.slice(0, 5)) {
    if (await verifyPassword(candidate, prev)) {
      return true;
    }
  }
  return false;
}
