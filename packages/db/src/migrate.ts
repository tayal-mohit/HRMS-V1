import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  const candidateDist = path.join(__dirname, "migrations");
  const migrationsDir = fs.existsSync(candidateDist)
    ? candidateDist
    : path.join(__dirname, "..", "src", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  try {
    for (const file of files) {
      const sqlText = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query(sqlText);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && process.argv[1].endsWith("migrate.ts")) {
  const rootEnvPath = path.resolve(__dirname, "../../../.env");
  if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnvPath);
  }
  const url =
    process.env.DATABASE_MIGRATION_URL ??
    "postgresql://hrms_admin:hrms_admin_dev_password@localhost:5432/hrms";
  runMigrations(url)
    .then(() => {
      process.stdout.write("Phase 0 PostgreSQL migrations applied successfully.\n");
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}
