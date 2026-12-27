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

export const RevokeKeyModal = (): React.ReactNode => {
  const { action, setAction, selectedKey, setSelectedKey, revokeMutation } =
    useKeyContext();

  if (action !== "revoke" || !selectedKey) {
    return null;
  }

  const isPending = revokeMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setAction(null);
    setSelectedKey(null);
  };

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      handleClose();
    }
  };

  const handleRevoke = (): void => {
    if (isPending) {
      return;
    }
    revokeMutation.mutate({ id: selectedKey.id });
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Revoke API key?</DialogTitle>
          <DialogDescription>
            Revoking{" "}
            <span className="font-medium text-foreground">
              {selectedKey.name}
            </span>{" "}
            (
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
              {selectedKey.keyPrefix}…
            </code>
            ) immediately invalidates it. Clients using this key will
            immediately receive 401 errors. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={handleClose}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-11 px-4"
            onClick={handleRevoke}
            disabled={isPending}
          >
            {isPending ? "Revoking..." : "Revoke key"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
