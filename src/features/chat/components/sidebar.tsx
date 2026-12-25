import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useChatContext } from "../context";
import type { ConversationListItem } from "../types";

export const ChatSidebar = (): React.ReactNode => {
  const { conversationId, conversationsQuery } = useChatContext();
  const conversations = conversationsQuery.data ?? [];

  return (
    <aside
      aria-labelledby="chat-conversations-heading"
      className="flex w-full min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 lg:w-[264px] lg:shrink-0"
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
            buttonVariants({ variant: "outline" }),
            "min-h-11 w-full justify-start gap-2",
          )}
        >
          <PlusIcon aria-hidden="true" />
          New chat
        </Link>
      </div>

      {conversationsQuery.isLoading ? (
        <div
          role="status"
          className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
        >
          Loading conversations...
        </div>
      ) : conversationsQuery.isError ? (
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
      ) : conversations.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No conversations yet
        </p>
      ) : (
        <nav aria-label="Conversation history" className="min-h-0">
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1 lg:max-h-[calc(100vh-18rem)]">
            {conversations.map((conversation: ConversationListItem) => {
              const isActive = conversation.id === conversationId;

              return (
                <li key={conversation.id}>
                  <Link
                    to="/chat/$conversationId"
                    params={{ conversationId: conversation.id }}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center rounded-lg px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                      isActive
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <span className="line-clamp-2 min-w-0 break-words">
                      {conversation.title}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </aside>
  );
};
