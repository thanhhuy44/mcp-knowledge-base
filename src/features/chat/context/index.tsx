import type { ReactNode } from "react";
import { createContext, useContext } from "react";

import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { orpc } from "@/orpc/client";

import type {
  ConversationDetail,
  ConversationListItem,
  SendMessageResult,
  SendMessageVariables,
} from "../types";

export interface ChatContextType {
  conversationId?: string;
  conversationsQuery: UseQueryResult<ConversationListItem[], Error>;
  conversationQuery: UseQueryResult<ConversationDetail, Error>;
  sendMutation: UseMutationResult<
    SendMessageResult,
    Error,
    SendMessageVariables
  >;
}

const ChatContext = createContext<ChatContextType | null>(null);

export interface ChatContextProviderProps {
  conversationId?: string;
  children: ReactNode;
}

export const ChatContextProvider = ({
  conversationId,
  children,
}: ChatContextProviderProps): React.ReactNode => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const conversationsQuery = useQuery(orpc.conversation.list.queryOptions({}));

  const conversationQuery = useQuery(
    orpc.conversation.get.queryOptions({
      input: { id: conversationId ?? "" },
      enabled: Boolean(conversationId),
    }),
  );

  const sendMutation = useMutation(
    orpc.message.send.mutationOptions({
      onSuccess: (data): void => {
        void queryClient.invalidateQueries({
          queryKey: orpc.conversation.list.key(),
        });

        const detailOptions = orpc.conversation.get.queryOptions({
          input: { id: data.conversation.id },
        });
        queryClient.setQueryData<ConversationDetail>(
          detailOptions.queryKey,
          (current): ConversationDetail => ({
            conversation: data.conversation,
            messages: current
              ? [...current.messages, data.userMessage, data.assistantMessage]
              : [data.userMessage, data.assistantMessage],
          }),
        );

        if (!conversationId) {
          void navigate({
            to: "/chat/$conversationId",
            params: { conversationId: data.conversation.id },
            replace: true,
          });
        }
      },
      onError: (error): void => {
        toast.error(error.message || "Failed to send message");
      },
    }),
  );

  return (
    <ChatContext.Provider
      value={{
        conversationId,
        conversationsQuery,
        conversationQuery,
        sendMutation,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChatContext = (): ChatContextType => {
  const context = useContext(ChatContext);

  if (!context) {
    throw new Error("useChatContext must be used within a ChatContextProvider");
  }

  return context;
};
