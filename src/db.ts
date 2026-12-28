import "dotenv/config";
import pg from "pg";
import { readFileSync } from "node:fs";
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL required");
export const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
db.on("error", (e) => console.error(e.message));
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function migrate() {
  await tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(84001)");
    await c.query(
      readFileSync(new URL("./schema.sql", import.meta.url), "utf8"),
    );
  });
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
