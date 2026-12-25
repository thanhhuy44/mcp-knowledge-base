import { createFileRoute } from "@tanstack/react-router";

import { ChatPage } from "@/features/chat";
import { orpc } from "@/orpc/client";

export const Route = createFileRoute("/_authenicated/chat/")({
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      orpc.conversation.list.queryOptions({}),
    );
  },
  component: ChatPage,
});
