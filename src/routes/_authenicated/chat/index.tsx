import { createFileRoute } from "@tanstack/react-router";

import { ShellPlaceholder } from "@/features/shell/components/placeholder";

const ChatPage = (): React.ReactNode => {
  return <ShellPlaceholder />;
};

export const Route = createFileRoute("/_authenicated/chat/")({
  component: ChatPage,
});
