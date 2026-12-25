import { createFileRoute, Outlet } from "@tanstack/react-router";

import { AppShell } from "@/features/shell";
import {
  loadShellContext,
  type ShellUser,
} from "@/features/shell/route-guards";

const AuthenticatedLayout = (): React.ReactNode => {
  const { user } = Route.useRouteContext();

  return (
    <AppShell user={user}>
      <Outlet />
    </AppShell>
  );
};

export const Route = createFileRoute("/_authenicated")({
  beforeLoad: async (): Promise<{ user: ShellUser }> => {
    return await loadShellContext();
  },
  component: AuthenticatedLayout,
});
