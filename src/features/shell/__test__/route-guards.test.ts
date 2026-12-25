import { isRedirect } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadShellContext, redirectSignedInUser } from "../route-guards";

const { getSessionMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
}));

vi.mock("@/lib/auth/functions", () => ({
  getSession: getSessionMock,
}));

const sessionUser = {
  id: "user-1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  image: null,
  createdAt: new Date("2026-12-25T00:00:00.000Z"),
  updatedAt: new Date("2026-12-25T00:00:00.000Z"),
};

const signedInSession = {
  session: {
    id: "session-1",
    token: "session-token",
    userId: sessionUser.id,
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-25T00:00:00.000Z"),
    updatedAt: new Date("2026-12-25T00:00:00.000Z"),
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
  },
  user: sessionUser,
};

const captureThrown = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("Expected the function to throw");
};

beforeEach(() => {
  getSessionMock.mockReset();
});

describe("loadShellContext", () => {
  it("redirects anonymous visitors to login before returning shell data", async () => {
    getSessionMock.mockResolvedValueOnce(null);

    const thrown = await captureThrown(loadShellContext);

    expect(isRedirect(thrown)).toBe(true);
    if (isRedirect(thrown)) {
      expect(thrown.options.to).toBe("/login");
    }
    expect(getSessionMock).toHaveBeenCalledTimes(1);
  });

  it("returns only the displayed shell user fields for a signed-in session", async () => {
    getSessionMock.mockResolvedValueOnce(signedInSession);

    await expect(loadShellContext()).resolves.toEqual({
      user: {
        id: "user-1",
        name: "Ada Lovelace",
        email: "ada@example.com",
      },
    });
  });
});

describe("redirectSignedInUser", () => {
  it("redirects a signed-in visitor from the public landing route to sources", async () => {
    getSessionMock.mockResolvedValueOnce(signedInSession);

    const thrown = await captureThrown(redirectSignedInUser);

    expect(isRedirect(thrown)).toBe(true);
    if (isRedirect(thrown)) {
      expect(thrown.options.to).toBe("/sources");
    }
  });

  it("returns normally for an anonymous visitor", async () => {
    getSessionMock.mockResolvedValueOnce(null);

    await expect(redirectSignedInUser()).resolves.toBeUndefined();
  });
});
