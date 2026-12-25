import { useForm } from "react-hook-form";

import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useSourceContext } from "../context";

const addSourceFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(200, "Title must be 200 characters or fewer"),
  text: z
    .string()
    .min(1, "Text is required")
    .max(1_000_000, "Text must be 1,000,000 characters or fewer"),
});

type AddSourceFormValues = z.infer<typeof addSourceFormSchema>;

interface AddSourceDialogProps {
  isPending: boolean;
  onClose: () => void;
  onSubmit: (values: AddSourceFormValues) => void;
}

const AddSourceDialog = ({
  isPending,
  onClose,
  onSubmit,
}: AddSourceDialogProps): React.ReactNode => {
  const form = useForm<AddSourceFormValues>({
    resolver: zodResolver(addSourceFormSchema),
    mode: "onBlur",
    defaultValues: {
      title: "",
      text: "",
    },
  });

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      onClose();
    }
  };

  const handleSubmit = (values: AddSourceFormValues): void => {
    if (isPending) {
      return;
    }
    onSubmit(values);
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add source</DialogTitle>
          <DialogDescription>
            Paste text to add a source. It will be normalized, chunked and
            embedded in the background.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            noValidate
            onSubmit={form.handleSubmit(handleSubmit)}
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. Refund policy"
                      autoComplete="off"
                      {...field}
                      disabled={isPending}
                      className="h-11"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="text"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-2">
                    <FormLabel>Text</FormLabel>
                    <span className="text-xs text-muted-foreground">
                      {form.watch("text").length.toLocaleString("en-US")}{" "}
                      characters
                    </span>
                  </div>
                  <FormControl>
                    <Textarea
                      rows={8}
                      placeholder="Paste source text..."
                      {...field}
                      disabled={isPending}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11 px-4"
                onClick={onClose}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" className="h-11 px-4" disabled={isPending}>
                {isPending ? "Adding source..." : "Add source"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export const AddSourceModal = (): React.ReactNode => {
  const { action, setAction, setSelectedSource, createPasteMutation } =
    useSourceContext();

  if (action !== "create") {
    return null;
  }

  const isPending = createPasteMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setSelectedSource(null);
    setAction(null);
  };

  const handleSubmit = (values: AddSourceFormValues): void => {
    if (isPending) {
      return;
    }
    createPasteMutation.mutate({
      title: values.title,
      text: values.text,
    });
  };

  return (
    <AddSourceDialog
      isPending={isPending}
      onClose={handleClose}
      onSubmit={handleSubmit}
    />
  );
};
