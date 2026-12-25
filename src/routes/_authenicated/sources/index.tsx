import { createFileRoute } from "@tanstack/react-router";

import { ShellPlaceholder } from "@/features/shell/components/placeholder";

const SourcesPage = (): React.ReactNode => {
  return <ShellPlaceholder />;
};

export const Route = createFileRoute("/_authenicated/sources/")({
  component: SourcesPage,
});
