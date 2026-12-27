import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { useChatContext } from "../context";

export const DeleteConversationModal = (): React.ReactNode => {
  const {
    action,
    setAction,
    selectedConversation,
    setSelectedConversation,
    deleteMutation,
  } = useChatContext();

  if (action !== "delete" || !selectedConversation) {
    return null;
  }

  const isPending = deleteMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setAction(null);
    setSelectedConversation(null);
  };

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      handleClose();
    }
  };

  const handleDelete = (): void => {
    if (isPending) {
      return;
    }
    deleteMutation.mutate({ id: selectedConversation.id });
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete conversation?</DialogTitle>
          <DialogDescription>
            Deleting{" "}
            <span className="font-medium text-foreground">
              {selectedConversation.title}
            </span>{" "}
            permanently removes its messages and citations. This action cannot
            be undone.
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
            onClick={handleDelete}
            disabled={isPending}
          >
            {isPending ? "Deleting..." : "Delete conversation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
