import type { FormEvent, KeyboardEvent } from "react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { useChatContext } from "../context";

const MESSAGE_INPUT_ID = "chat-message-input";
const MESSAGE_HELP_ID = "chat-message-help";
const MESSAGE_ERROR_ID = "chat-message-error";

export const Composer = (): React.ReactNode => {
  const { conversationId, sendMutation } = useChatContext();
  const [draft, setDraft] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isPending = sendMutation.isPending;
  const trimmedDraft = draft.trim();
  const canSubmit = trimmedDraft.length > 0 && !isPending;

  const submit = (): void => {
    if (!canSubmit) {
      return;
    }

    setErrorMessage(null);
    const payload = conversationId
      ? { content: trimmedDraft, conversationId }
      : { content: trimmedDraft };

    sendMutation.mutate(payload, {
      onSuccess: (): void => {
        setDraft("");
        setErrorMessage(null);
      },
      onError: (error): void => {
        setErrorMessage(error.message || "Failed to send message");
      },
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }

    if (event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    submit();
  };

  const describedBy = errorMessage
    ? `${MESSAGE_HELP_ID} ${MESSAGE_ERROR_ID}`
    : MESSAGE_HELP_ID;

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-auto space-y-2 rounded-b-2xl border-t border-border bg-card px-4 pt-4 pb-4 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6"
    >
      <div className="space-y-1.5">
        <label htmlFor={MESSAGE_INPUT_ID} className="text-sm font-medium">
          Message
        </label>
        <Textarea
          id={MESSAGE_INPUT_ID}
          value={draft}
          onChange={(event): void => {
            setDraft(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about your sources..."
          maxLength={4000}
          rows={3}
          disabled={isPending}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={describedBy}
          className="min-h-24 resize-y bg-background"
        />
      </div>

      {errorMessage ? (
        <div
          id={MESSAGE_ERROR_ID}
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="min-w-0 break-words">{errorMessage}</p>
          <Button
            type="button"
            variant="outline"
            onClick={submit}
            disabled={isPending}
            className="h-11 shrink-0 px-4"
          >
            Retry
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p
          id={MESSAGE_HELP_ID}
          className="text-xs leading-5 text-muted-foreground"
        >
          Enter sends. Shift+Enter adds a new line.
        </p>
        <Button
          type="submit"
          disabled={!canSubmit}
          aria-busy={isPending}
          className="h-11 px-4"
        >
          {isPending ? "Sending..." : "Send"}
        </Button>
      </div>
    </form>
  );
};
