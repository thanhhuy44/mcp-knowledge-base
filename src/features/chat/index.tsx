import { ChatMain } from "./components/chat-main";
import { ChatSidebar } from "./components/sidebar";
import { ChatContextProvider } from "./context";
import { DeleteConversationModal } from "./modals/delete-conversation";

export const ChatPageContent = (): React.ReactNode => {
  return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6 lg:flex-row lg:items-start">
      <ChatSidebar />
      <ChatMain />
      <DeleteConversationModal />
    </div>
  );
};

export interface ChatPageProps {
  conversationId?: string;
}

export const ChatPage = ({
  conversationId,
}: ChatPageProps): React.ReactNode => {
  return (
    <ChatContextProvider
      key={conversationId ?? "new"}
      conversationId={conversationId}
    >
      <ChatPageContent />
    </ChatContextProvider>
  );
};
