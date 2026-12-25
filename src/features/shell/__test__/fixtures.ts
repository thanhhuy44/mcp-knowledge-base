import { vi } from "vitest";

import type { ShellContextType } from "../context";
import type { ShellUser } from "../route-guards";

export const shellUser: ShellUser = {
  id: "user-1",
  name: "Ada Lovelace",
  email: "ada@example.com",
};

export const createShellContextValue = (
  overrides: Partial<ShellContextType> = {},
): ShellContextType => ({
  user: shellUser,
  activeSection: "sources",
  isMobileNavOpen: false,
  toggleMobileNav: vi.fn(),
  closeMobileNav: vi.fn(),
  logout: vi.fn(),
  isLoggingOut: false,
  logoutError: null,
  ...overrides,
});
