import { ShellFrame } from "./components/frame";
import { ShellContextProvider } from "./context";
import type { ShellUser } from "./route-guards";

export interface ShellProps {
  user: ShellUser;
  children: React.ReactNode;
}

export const AppShell = ({ user, children }: ShellProps): React.ReactNode => {
  return (
    <ShellContextProvider user={user}>
      <ShellFrame>{children}</ShellFrame>
    </ShellContextProvider>
  );
};
