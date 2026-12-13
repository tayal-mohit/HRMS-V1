import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { generateEd25519KeyPairPem } from "@hrms/security";

const envDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(envDir, "../../../../.env");
if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(rootEnvPath);
}

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://hrms_app:hrms_app_dev_password@localhost:5432/hrms"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  PII_MASTER_KEY_BASE64: z
    .string()
    .min(32)
    .default("MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="),
  PII_HMAC_PEPPER: z
    .string()
    .min(16)
    .default("dev-only-change-in-production-hmac-pepper-64-chars-minimum-value"),
  CSRF_HMAC_SECRET: z
    .string()
    .min(16)
    .default("dev-only-change-in-production-csrf-hmac-secret-64-chars-minimum"),
  JWT_ED25519_PRIVATE_KEY_PEM: z.string().optional(),
  JWT_ED25519_PUBLIC_KEY_PEM: z.string().optional(),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(3600).default(604800),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("hrms-private"),
  S3_ACCESS_KEY_ID: z.string().default("hrms_minio"),
  S3_SECRET_ACCESS_KEY: z.string().default("hrms_minio_dev_password"),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
});

export type ApiEnv = z.infer<typeof EnvSchema> & {
  jwtPrivateKeyPem: string;
  jwtPublicKeyPem: string;
  accessCookieName: string;
  refreshCookieName: string;
  csrfCookieName: string;
};

let cachedEnv: ApiEnv | null = null;

export function loadApiEnv(): ApiEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = EnvSchema.parse(process.env);

  let jwtPrivateKeyPem = parsed.JWT_ED25519_PRIVATE_KEY_PEM?.trim();
  let jwtPublicKeyPem = parsed.JWT_ED25519_PUBLIC_KEY_PEM?.trim();

  if (!jwtPrivateKeyPem || !jwtPublicKeyPem) {
    if (parsed.NODE_ENV === "production") {
      throw new Error(
        "JWT_ED25519_PRIVATE_KEY_PEM and JWT_ED25519_PUBLIC_KEY_PEM are mandatory in production."
      );
    }
    const generated = generateEd25519KeyPairPem();
    jwtPrivateKeyPem = generated.privateKeyPem;
    jwtPublicKeyPem = generated.publicKeyPem;
  }

  const secure = parsed.COOKIE_SECURE || parsed.NODE_ENV === "production";
  cachedEnv = {
    ...parsed,
    jwtPrivateKeyPem,
    jwtPublicKeyPem,
    accessCookieName: secure ? "__Host-access_token" : "hrms_access_token",
    refreshCookieName: secure ? "__Host-refresh_token" : "hrms_refresh_token",
    csrfCookieName: "csrf_token",
  };
  return cachedEnv;
}
