import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { resolve } from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to prepare the e2e database");
}

const parsed = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/u, ""));
if (!databaseName.endsWith("_test")) {
  throw new Error(
    `Refusing to reset e2e database "${databaseName}": name must end with _test`,
  );
}

const pool = new Pool({ connectionString: databaseUrl, max: 2 });
try {
  await migrate(drizzle(pool), {
    migrationsFolder: resolve(process.cwd(), "drizzle"),
  });

  const tables = await pool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
  );
  if (tables.rows.length > 0) {
    const names = tables.rows.map(
      ({ tablename }) => `"${tablename.replaceAll('"', '""')}"`,
    );
    await pool.query(
      `TRUNCATE TABLE ${names.join(", ")} RESTART IDENTITY CASCADE`,
    );
  }
  console.log(`Prepared e2e database ${databaseName} (migrated and reset).`);
} finally {
  await pool.end();
}
