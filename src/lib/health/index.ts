import { sql } from "drizzle-orm";

import { db } from "@/db";

export const getHealthResponse = async (): Promise<Response> => {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
};
