import { createContext, type ReactNode, useContext, useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { authClient } from "@/lib/auth/client";

import type { ShellUser } from "../route-guards";

export type ShellSection = "sources" | "chat" | "keys";

export const LOGOUT_ERROR_MESSAGE =
  "We couldn't sign you out. Check your connection and try again.";

export const getShellSection = (pathname: string): ShellSection => {
  if (pathname === "/chat" || pathname.startsWith("/chat/")) {
    return "chat";
  }

  if (pathname === "/keys" || pathname.startsWith("/keys/")) {
    return "keys";
  }

  return "sources";
};

export interface ShellContextType {
  user: ShellUser;
  activeSection: ShellSection;
  isMobileNavOpen: boolean;
  toggleMobileNav: () => void;
  closeMobileNav: () => void;
  logout: () => void;
  isLoggingOut: boolean;
  logoutError: string | null;
}

export interface ShellContextProviderProps {
  user: ShellUser;
  children: ReactNode;
}

const ShellContext = createContext<ShellContextType | null>(null);

export const ShellContextProvider = ({
  user,
  children,
}: ShellContextProviderProps): React.ReactNode => {
  // Local disclosure state for the phone navigation panel. It is user-driven
  // UI state and is intentionally not derived from route or server data.
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);

  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const activeSection = getShellSection(location.pathname);

  const logoutMutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const result = await authClient.signOut();

      if (result.error) {
        throw new Error(result.error.message ?? "Sign out failed");
      }
    },
    onSuccess: async (): Promise<void> => {
      queryClient.clear();
      await navigate({ to: "/login", replace: true });
    },
  });

  const toggleMobileNav = (): void => {
    setIsMobileNavOpen((isOpen) => !isOpen);
  };

  const closeMobileNav = (): void => {
    setIsMobileNavOpen(false);
  };

  const logout = (): void => {
    if (logoutMutation.isPending) {
      return;
    }
    logoutMutation.mutate();
  };

  return (
    <ShellContext.Provider
      value={{
        user,
        activeSection,
        isMobileNavOpen,
        toggleMobileNav,
        closeMobileNav,
        logout,
        isLoggingOut: logoutMutation.isPending,
        logoutError: logoutMutation.isError ? LOGOUT_ERROR_MESSAGE : null,
      }}
    >
      {children}
    </ShellContext.Provider>
  );
};

export const useShellContext = (): ShellContextType => {
  const context = useContext(ShellContext);

  if (!context) {
    throw new Error(
      "useShellContext must be used within a ShellContextProvider",
    );
  }

  return context;
};
