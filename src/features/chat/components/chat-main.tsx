import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

import { useChatContext } from "../context";
import type { ChatMessage } from "../types";
import { CitationList } from "./citation-list";
import { Composer } from "./composer";
import { MarkdownMessage } from "./markdown-message";

export const ChatMain = (): React.ReactNode => {
  const { conversationId, conversationQuery } = useChatContext();
  const data = conversationQuery.data;
  const heading = data?.conversation.title ?? "New chat";
  const messages = data?.messages ?? [];

  return (
    <section
      aria-labelledby="chat-main-heading"
      className="flex min-h-[60vh] min-w-0 flex-1 flex-col gap-5 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-6"
    >
      <h1
        id="chat-main-heading"
        className="text-xl font-semibold tracking-tight break-words sm:text-2xl"
      >
        {heading}
      </h1>

      {!conversationId ? (
        <>
          <div className="flex flex-1 flex-col justify-center gap-2 py-8 sm:py-12">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Ask your sources
            </h2>
            <p className="max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
              Answers are grounded in your workspace sources and include
              citations. Add a source first if you have not added one yet.
            </p>
          </div>
          <Composer />
        </>
      ) : conversationQuery.isLoading && !data ? (
        <div
          role="status"
          className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground"
        >
          Loading conversation...
        </div>
      ) : !data ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"
        >
          <p className="font-medium text-destructive">
            Couldn&apos;t load this conversation
          </p>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            It may have been deleted or may not belong to this workspace.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 px-4"
              onClick={(): void => {
                void conversationQuery.refetch();
              }}
            >
              Try again
            </Button>
            <Link
              to="/chat"
              className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              New chat
            </Link>
          </div>
        </div>
      ) : (
        <>
          {conversationQuery.isError ? (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="min-w-0">
                Couldn&apos;t refresh this conversation. Showing the last loaded
                messages.
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0 px-4"
                onClick={(): void => {
                  void conversationQuery.refetch();
                }}
              >
                Try again
              </Button>
            </div>
          ) : null}
          {messages.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">
              No messages yet
            </div>
          ) : (
            <ol aria-label="Messages" className="flex flex-1 flex-col gap-6">
              {messages.map((message: ChatMessage) => (
                <li
                  key={message.id}
                  className={
                    message.role === "user"
                      ? "flex min-w-0 flex-col items-end gap-1.5"
                      : "flex min-w-0 flex-col items-start gap-1.5"
                  }
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    {message.role === "user" ? "You" : "Assistant"}
                  </span>
                  {message.role === "user" ? (
                    <div className="max-w-[90%] rounded-2xl bg-muted px-4 py-3 text-sm leading-6 break-words whitespace-pre-wrap">
                      {message.content}
                    </div>
                  ) : (
                    <div className="w-full min-w-0">
                      <MarkdownMessage content={message.content} />
                      <CitationList
                        content={message.content}
                        citations={message.citations}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          <Composer />
        </>
      )}
    </section>
  );
};
