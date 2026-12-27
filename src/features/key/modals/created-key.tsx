import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { useKeyContext } from "../context";
import { buildMcpConfigSnippet, copyTextToClipboard } from "../format";
import type { CreatedKey } from "../types";

interface CreatedKeyDialogProps {
  createdKey: CreatedKey;
  onDismiss: () => void;
}

const CreatedKeyDialog = ({
  createdKey,
  onDismiss,
}: CreatedKeyDialogProps): React.ReactNode => {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const configSnippet = buildMcpConfigSnippet(origin, createdKey.key);

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      onDismiss();
    }
  };

  const handleCopyKey = async (): Promise<void> => {
    const copied = await copyTextToClipboard(createdKey.key);

    if (copied) {
      toast.success("API key copied");
    } else {
      toast.error("Failed to copy API key");
    }
  };

  const handleCopyConfig = async (): Promise<void> => {
    const copied = await copyTextToClipboard(configSnippet);

    if (copied) {
      toast.success("MCP config copied");
    } else {
      toast.error("Failed to copy config");
    }
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>API key created</DialogTitle>
          <DialogDescription>
            Copy this key now. For security, it is shown only once and cannot be
            viewed again after you close this dialog.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Your new API key</p>
            <code
              aria-label="Full API key"
              className="block rounded-lg border bg-muted p-3 font-mono text-xs leading-5 break-all"
            >
              {createdKey.key}
            </code>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-medium">MCP client config</p>
            <pre
              aria-label="MCP client config"
              className="max-h-80 overflow-auto rounded-lg border bg-muted p-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap"
            >
              {configSnippet}
            </pre>
          </div>
        </div>

        <DialogFooter className="flex-wrap">
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={(): void => {
              void handleCopyKey();
            }}
          >
            Copy key
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={(): void => {
              void handleCopyConfig();
            }}
          >
            Copy config
          </Button>
          <Button type="button" className="h-11 px-4" onClick={onDismiss}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const CreatedKeyModal = (): React.ReactNode => {
  const { createdKey, dismissCreatedKey } = useKeyContext();

  if (!createdKey) {
    return null;
  }

  return (
    <CreatedKeyDialog createdKey={createdKey} onDismiss={dismissCreatedKey} />
  );
};
