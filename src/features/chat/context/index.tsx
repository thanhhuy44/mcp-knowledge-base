import type { Dispatch, ReactNode, SetStateAction } from "react";
import { createContext, useContext, useState } from "react";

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
  DeleteConversationInput,
  SendMessageResult,
  SendMessageVariables,
} from "../types";

export type ChatAction = null | "delete";

export interface ChatContextType {
  conversationId?: string;
  conversationsQuery: UseQueryResult<ConversationListItem[], Error>;
  conversationQuery: UseQueryResult<ConversationDetail, Error>;
  sendMutation: UseMutationResult<
    SendMessageResult,
    Error,
    SendMessageVariables
  >;
  action: ChatAction;
  setAction: Dispatch<SetStateAction<ChatAction>>;
  selectedConversation: ConversationListItem | null;
  setSelectedConversation: Dispatch<
    SetStateAction<ConversationListItem | null>
  >;
  deleteMutation: UseMutationResult<
    { success: boolean },
    Error,
    DeleteConversationInput
  >;
}

const ChatContext = createContext<ChatContextType | null>(null);

const getErrorMessage = (error: unknown, fallback: string): string => {
  return error instanceof Error && error.message ? error.message : fallback;
};

export interface ChatContextProviderProps {
  conversationId?: string;
  children: ReactNode;
}

export const ChatContextProvider = ({
  conversationId,
  children,
}: ChatContextProviderProps): React.ReactNode => {
  const [action, setAction] = useState<ChatAction>(null);
  const [selectedConversation, setSelectedConversation] =
    useState<ConversationListItem | null>(null);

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
      onSuccess: async (data): Promise<void> => {
        void queryClient.invalidateQueries({
          queryKey: orpc.conversation.list.key(),
        });

        const detailOptions = orpc.conversation.get.queryOptions({
          input: { id: data.conversation.id },
        });
        await queryClient.cancelQueries({
          queryKey: detailOptions.queryKey,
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
        toast.error(getErrorMessage(error, "Failed to send message"));
      },
    }),
  );

  const deleteMutation = useMutation(
    orpc.conversation.delete.mutationOptions({
      onSuccess: (_data, variables): void => {
        toast.success("Conversation deleted");
        setAction(null);
        setSelectedConversation(null);
        queryClient.removeQueries({
          queryKey: orpc.conversation.get.key(),
        });
        void queryClient.invalidateQueries({
          queryKey: orpc.conversation.list.key(),
        });
        if (conversationId === variables.id) {
          void navigate({ to: "/chat", replace: true });
        }
      },
      onError: (error): void => {
        toast.error(getErrorMessage(error, "Failed to delete conversation"));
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
        action,
        setAction,
        selectedConversation,
        setSelectedConversation,
        deleteMutation,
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
