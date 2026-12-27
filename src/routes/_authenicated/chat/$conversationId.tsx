import { createFileRoute } from "@tanstack/react-router";

import { ChatPage } from "@/features/chat";
import { orpc } from "@/orpc/client";

const ConversationChatRoute = (): React.ReactNode => {
  const { conversationId } = Route.useParams();

  return <ChatPage key={conversationId} conversationId={conversationId} />;
};

export const Route = createFileRoute("/_authenicated/chat/$conversationId")({
  loader: async ({ params, context }) => {
    await Promise.all([
      context.queryClient.prefetchQuery(
        orpc.conversation.list.queryOptions({}),
      ),
      context.queryClient.prefetchQuery(
        orpc.conversation.get.queryOptions({
          input: { id: params.conversationId },
        }),
      ),
    ]);
  },
  component: ConversationChatRoute,
});
