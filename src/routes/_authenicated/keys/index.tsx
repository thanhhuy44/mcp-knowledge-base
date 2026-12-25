import { createFileRoute } from "@tanstack/react-router";

import { ShellPlaceholder } from "@/features/shell/components/placeholder";

const KeysPage = (): React.ReactNode => {
  return <ShellPlaceholder />;
};

export const Route = createFileRoute("/_authenicated/keys/")({
  component: KeysPage,
});
