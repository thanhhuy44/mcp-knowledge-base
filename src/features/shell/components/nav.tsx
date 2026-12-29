import { Link } from "@tanstack/react-router";
import {
  FileTextIcon,
  KeyRoundIcon,
  LogOutIcon,
  MenuIcon,
  MessageSquareIcon,
  XIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type ShellSection, useShellContext } from "../context";

interface NavItem {
  section: ShellSection;
  label: string;
  to: "/sources" | "/chat" | "/keys";
  icon: LucideIcon;
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { section: "sources", label: "Sources", to: "/sources", icon: FileTextIcon },
  { section: "chat", label: "Chat", to: "/chat", icon: MessageSquareIcon },
  { section: "keys", label: "MCP Keys", to: "/keys", icon: KeyRoundIcon },
];

export const Nav = (): React.ReactNode => {
  const {
    user,
    activeSection,
    isMobileNavOpen,
    toggleMobileNav,
    closeMobileNav,
    logout,
    isLoggingOut,
    logoutError,
  } = useShellContext();

  return (
    <aside className="flex shrink-0 flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:w-64 md:border-r md:border-b-0">
      <div className="flex min-h-14 items-center justify-between gap-2 px-4 md:min-h-16 md:px-5">
        <span className="text-base font-semibold tracking-tight">
          MCP Knowledge Base
        </span>
        <Button
          type="button"
          variant="ghost"
          onClick={toggleMobileNav}
          aria-expanded={isMobileNavOpen}
          aria-controls="shell-navigation"
          className="h-11 min-w-11 gap-2 px-3 md:hidden"
        >
          {isMobileNavOpen ? (
            <XIcon aria-hidden="true" />
          ) : (
            <MenuIcon aria-hidden="true" />
          )}
          {isMobileNavOpen ? "Close menu" : "Open menu"}
        </Button>
      </div>

      <div
        id="shell-navigation"
        className={cn(
          "min-h-0 flex-1 flex-col",
          isMobileNavOpen ? "flex" : "hidden md:flex",
        )}
      >
        <nav aria-label="Workspace" className="flex-1 px-3 py-4">
          <p className="px-3 pb-2 text-xs font-medium text-muted-foreground">
            Workspace
          </p>
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.section;
              const Icon = item.icon;

              return (
                <Link
                  key={item.section}
                  to={item.to}
                  onClick={closeMobileNav}
                  className={cn(
                    "flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-sidebar-ring/50",
                    isActive
                      ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                      : "text-sidebar-foreground hover:bg-sidebar-accent/60",
                  )}
                  aria-current={isActive ? "page" : undefined}
                  data-active={isActive ? "true" : "false"}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-sidebar-primary"
                    />
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-sidebar-border p-3 md:p-4">
          <div className="space-y-0.5 px-2">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user.email}
            </p>
          </div>
          <p className="mt-3 px-2 text-xs font-medium text-muted-foreground">
            Personal workspace
          </p>
          {logoutError ? (
            <p role="alert" className="mt-2 text-xs leading-5 text-destructive">
              {logoutError}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={logout}
            disabled={isLoggingOut}
            aria-busy={isLoggingOut}
            className="mt-3 h-11 w-full justify-start gap-2 bg-background"
          >
            <LogOutIcon aria-hidden="true" />
            {isLoggingOut ? "Signing out..." : "Sign out"}
          </Button>
        </div>
      </div>
    </aside>
  );
};
