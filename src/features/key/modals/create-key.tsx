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

import { useKeyContext } from "../context";

const createKeyFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(80, "Name must be 80 characters or fewer"),
});

type CreateKeyFormValues = z.infer<typeof createKeyFormSchema>;

interface CreateKeyDialogProps {
  isPending: boolean;
  onClose: () => void;
  onSubmit: (values: CreateKeyFormValues) => void;
}

const CreateKeyDialog = ({
  isPending,
  onClose,
  onSubmit,
}: CreateKeyDialogProps): React.ReactNode => {
  const form = useForm<CreateKeyFormValues>({
    resolver: zodResolver(createKeyFormSchema),
    mode: "onBlur",
    defaultValues: {
      name: "",
    },
  });

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      onClose();
    }
  };

  const handleSubmit = (values: CreateKeyFormValues): void => {
    if (isPending) {
      return;
    }
    onSubmit(values);
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create API key</DialogTitle>
          <DialogDescription>
            Name this key so you can recognize it later. The key is shown in
            full only once.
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
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. Production MCP client"
                      autoComplete="off"
                      autoFocus
                      {...field}
                      disabled={isPending}
                      className="h-11"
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
                {isPending ? "Creating..." : "Create key"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export const CreateKeyModal = (): React.ReactNode => {
  const { action, setAction, setSelectedKey, createMutation } = useKeyContext();

  if (action !== "create") {
    return null;
  }

  const isPending = createMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setSelectedKey(null);
    setAction(null);
  };

  const handleSubmit = (values: CreateKeyFormValues): void => {
    if (isPending) {
      return;
    }
    createMutation.mutate({ name: values.name });
  };

  return (
    <CreateKeyDialog
      isPending={isPending}
      onClose={handleClose}
      onSubmit={handleSubmit}
    />
  );
};
