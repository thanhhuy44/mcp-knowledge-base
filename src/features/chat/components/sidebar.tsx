import { Link } from "@tanstack/react-router";
import { PlusIcon, Trash2Icon } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useChatContext } from "../context";
import type { ConversationListItem } from "../types";

export const ChatSidebar = (): React.ReactNode => {
  const {
    conversationId,
    conversationsQuery,
    setAction,
    setSelectedConversation,
  } = useChatContext();
  const conversations = conversationsQuery.data ?? [];
  const hasConversations = conversations.length > 0;
  const showLoading = conversationsQuery.isLoading && !hasConversations;
  const showFullError = conversationsQuery.isError && !hasConversations;
  const showDegradedError = conversationsQuery.isError && hasConversations;

  const handleDelete = (conversation: ConversationListItem): void => {
    setSelectedConversation(conversation);
    setAction("delete");
  };

  return (
    <aside
      aria-labelledby="chat-conversations-heading"
      className="flex w-full min-w-0 flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 lg:sticky lg:top-6 lg:w-64 lg:shrink-0"
    >
      <div className="flex flex-col gap-3">
        <h2
          id="chat-conversations-heading"
          className="text-base font-semibold tracking-tight"
        >
          Conversations
        </h2>
        <Link
          to="/chat"
          className={cn(
            buttonVariants({ variant: "default" }),
            "min-h-11 w-full justify-start gap-2",
          )}
        >
          <PlusIcon aria-hidden="true" />
          New chat
        </Link>
      </div>

      {showLoading ? (
        <div
          role="status"
          className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground"
        >
          Loading conversations...
        </div>
      ) : showFullError ? (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"
        >
          <div className="space-y-1">
            <p className="font-medium text-destructive">
              Couldn&apos;t load conversations
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              Try again to reload your conversation history.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={(): void => {
              void conversationsQuery.refetch();
            }}
            className="min-h-11 px-4"
          >
            Try again
          </Button>
        </div>
      ) : !hasConversations ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          No conversations yet
        </p>
      ) : (
        <>
          {showDegradedError ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <p className="font-medium">Couldn&apos;t refresh conversations</p>
              <Button
                type="button"
                variant="outline"
                onClick={(): void => {
                  void conversationsQuery.refetch();
                }}
                className="min-h-11 px-3"
              >
                Try again
              </Button>
            </div>
          ) : null}
          <nav aria-label="Conversation history" className="min-h-0">
            <ul className="max-h-72 space-y-1 overflow-y-auto pr-1 lg:max-h-[calc(100vh-18rem)]">
              {conversations.map((conversation: ConversationListItem) => {
                const isActive = conversation.id === conversationId;

                return (
                  <li key={conversation.id} className="flex items-center gap-1">
                    <Link
                      to="/chat/$conversationId"
                      params={{ conversationId: conversation.id }}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 min-w-0 flex-1 items-center rounded-lg px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                        isActive
                          ? "bg-muted font-medium text-foreground"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <span className="line-clamp-2 min-w-0 break-words">
                        {conversation.title}
                      </span>
                    </Link>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${conversation.title}`}
                      className="size-11 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={(): void => {
                        handleDelete(conversation);
                      }}
                    >
                      <Trash2Icon aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </>
      )}
    </aside>
  );
};
