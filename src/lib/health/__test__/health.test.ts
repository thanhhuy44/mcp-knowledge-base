import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getHealthResponse } from "../index";

const executeMock = vi.hoisted(() => vi.fn());

vi.mock("@/db", () => ({
  db: {
    execute: executeMock,
  },
}));

describe("getHealthResponse", () => {
  beforeEach(() => {
    executeMock.mockReset();
  });

  it("executes a SQL query before returning ok", async () => {
    executeMock.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

    const response = await getHealthResponse();

    expect(executeMock).toHaveBeenCalledTimes(1);
    const [query] = executeMock.mock.calls[0] as [SQL];
    expect(new PgDialect().sqlToQuery(query)).toEqual({
      sql: "select 1",
      params: [],
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("returns a sanitized 500 response when the database query fails", async () => {
    executeMock.mockRejectedValueOnce(
      new Error("connection refused to postgresql://user:secret@db.internal"),
    );

    const response = await getHealthResponse();

    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toBe("application/json");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ ok: false });
    expect(body).not.toContain("connection refused");
    expect(body).not.toContain("secret");
  });
});
