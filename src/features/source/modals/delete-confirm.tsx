import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { useSourceContext } from "../context";

export const DeleteConfirmModal = (): React.ReactNode => {
  const {
    action,
    setAction,
    selectedSource,
    setSelectedSource,
    deleteMutation,
  } = useSourceContext();

  if (action !== "delete" || !selectedSource) {
    return null;
  }

  const isPending = deleteMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setAction(null);
    setSelectedSource(null);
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
    deleteMutation.mutate({ id: selectedSource.id });
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete source?</DialogTitle>
          <DialogDescription>
            Deleting{" "}
            <span className="font-medium text-foreground">
              {selectedSource.title}
            </span>{" "}
            permanently removes its chunks and queued ingestion job. This action
            cannot be undone.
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
            {isPending ? "Deleting..." : "Delete source"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
