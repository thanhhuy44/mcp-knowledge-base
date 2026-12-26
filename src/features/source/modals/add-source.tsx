import { useState } from "react";
import type { ChangeEvent } from "react";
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
import { cn } from "@/lib/utils";

import { useSourceContext } from "../context";
import type {
  CreatePasteInput,
  CreateUploadInput,
  CreateUrlInput,
} from "../types";

const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_EXTENSIONS = new Set(["pdf", "md", "txt"]);
const ADD_SOURCE_TABS = [
  { id: "upload", label: "Upload" },
  { id: "paste", label: "Paste" },
  { id: "url", label: "URL" },
] as const;

type AddSourceTab = (typeof ADD_SOURCE_TABS)[number]["id"];

const pasteFormSchema = z.object({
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

type PasteFormValues = z.infer<typeof pasteFormSchema>;

const getFileExtension = (fileName: string): string => {
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex === -1 ? "" : fileName.slice(dotIndex + 1).toLowerCase();
};

const uploadFormSchema = z
  .object({
    file: z.custom<File | undefined>(
      (value) => typeof File !== "undefined" && value instanceof File,
      { message: "Choose a file to upload." },
    ),
  })
  .superRefine(({ file }, ctx) => {
    if (!(file instanceof File)) {
      return;
    }
    if (!UPLOAD_EXTENSIONS.has(getFileExtension(file.name))) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: "Only .pdf, .md, and .txt files are supported.",
      });
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: "File must be 10 MB or smaller.",
      });
    }
  });

type UploadFormValues = z.infer<typeof uploadFormSchema>;

const isValidHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
};

const urlFormSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "URL is required")
    .max(2048, "URL must be 2048 characters or fewer")
    .refine(isValidHttpUrl, "Enter a valid http or https URL."),
  title: z.string().trim().max(200, "Title must be 200 characters or fewer"),
});

type UrlFormValues = z.infer<typeof urlFormSchema>;

const readFileAsBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Failed to read file"));
        return;
      }
      const commaIndex = result.indexOf(",");
      resolve(commaIndex === -1 ? result : result.slice(commaIndex + 1));
    };
    reader.onerror = (): void => {
      reject(new Error("Failed to read file"));
    };
    reader.readAsDataURL(file);
  });
};

interface FormFooterProps {
  isPending: boolean;
  onClose: () => void;
}

const FormFooter = ({
  isPending,
  onClose,
}: FormFooterProps): React.ReactNode => {
  return (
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
  );
};

interface PasteFormProps {
  isPending: boolean;
  onClose: () => void;
  onSubmit: (values: PasteFormValues) => void;
}

const PasteForm = ({
  isPending,
  onClose,
  onSubmit,
}: PasteFormProps): React.ReactNode => {
  const form = useForm<PasteFormValues>({
    resolver: zodResolver(pasteFormSchema),
    mode: "onBlur",
    defaultValues: {
      title: "",
      text: "",
    },
  });

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={form.handleSubmit((values): void => {
          if (isPending) {
            return;
          }
          onSubmit(values);
        })}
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
                  {form.watch("text").length.toLocaleString("en-US")} characters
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

        <FormFooter isPending={isPending} onClose={onClose} />
      </form>
    </Form>
  );
};

interface UploadFormProps {
  isPending: boolean;
  onClose: () => void;
  onSubmit: (input: CreateUploadInput) => void;
}

const UploadForm = ({
  isPending,
  onClose,
  onSubmit,
}: UploadFormProps): React.ReactNode => {
  const form = useForm<UploadFormValues>({
    resolver: zodResolver(uploadFormSchema),
    mode: "onBlur",
    defaultValues: {
      file: undefined,
    },
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    void form.setValue("file", event.target.files?.[0], {
      shouldValidate: form.formState.isSubmitted,
    });
  };

  const handleSubmit = async (values: UploadFormValues): Promise<void> => {
    const file = values.file;
    if (isPending || !(file instanceof File)) {
      return;
    }
    try {
      const fileBase64 = await readFileAsBase64(file);
      onSubmit({
        fileName: file.name,
        mimeType: file.type,
        fileBase64,
      });
    } catch {
      form.setError("file", {
        message: "Couldn't read the selected file.",
      });
    }
  };

  const selectedFile = form.watch("file");
  const isBusy = isPending || form.formState.isSubmitting;

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={form.handleSubmit(handleSubmit)}
        className="space-y-4"
      >
        <FormField
          control={form.control}
          name="file"
          render={({ field }) => (
            <FormItem>
              <FormLabel>File</FormLabel>
              <FormControl>
                <Input
                  ref={field.ref}
                  name={field.name}
                  type="file"
                  accept=".pdf,.md,.txt,application/pdf,text/plain,text/markdown"
                  onBlur={field.onBlur}
                  onChange={handleFileChange}
                  disabled={isPending}
                  className="h-11 py-2"
                />
              </FormControl>
              <p className="text-xs leading-5 text-muted-foreground">
                PDF, Markdown, or TXT up to 10 MB.
                {selectedFile instanceof File
                  ? ` Selected: ${selectedFile.name}`
                  : ""}
              </p>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormFooter isPending={isBusy} onClose={onClose} />
      </form>
    </Form>
  );
};

interface UrlFormProps {
  isPending: boolean;
  onClose: () => void;
  onSubmit: (input: CreateUrlInput) => void;
}

const UrlForm = ({
  isPending,
  onClose,
  onSubmit,
}: UrlFormProps): React.ReactNode => {
  const form = useForm<UrlFormValues>({
    resolver: zodResolver(urlFormSchema),
    mode: "onBlur",
    defaultValues: {
      url: "",
      title: "",
    },
  });

  const handleSubmit = (values: UrlFormValues): void => {
    if (isPending) {
      return;
    }
    const title = values.title.trim();
    onSubmit(
      title.length > 0 ? { url: values.url, title } : { url: values.url },
    );
  };

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={form.handleSubmit(handleSubmit)}
        className="space-y-4"
      >
        <FormField
          control={form.control}
          name="url"
          render={({ field }) => (
            <FormItem>
              <FormLabel>URL</FormLabel>
              <FormControl>
                <Input
                  type="url"
                  placeholder="https://example.com/handbook"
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
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Title (optional)</FormLabel>
              <FormControl>
                <Input
                  placeholder="e.g. Support handbook"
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

        <FormFooter isPending={isPending} onClose={onClose} />
      </form>
    </Form>
  );
};

interface AddSourceDialogProps {
  isPending: boolean;
  onClose: () => void;
  onCreatePaste: (input: CreatePasteInput) => void;
  onCreateUpload: (input: CreateUploadInput) => void;
  onCreateUrl: (input: CreateUrlInput) => void;
}

const AddSourceDialog = ({
  isPending,
  onClose,
  onCreatePaste,
  onCreateUpload,
  onCreateUrl,
}: AddSourceDialogProps): React.ReactNode => {
  const [activeTab, setActiveTab] = useState<AddSourceTab>("paste");

  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Add source</DialogTitle>
          <DialogDescription>
            Upload a document, paste text, or fetch a web page. Sources are
            normalized, chunked and embedded in the background.
          </DialogDescription>
        </DialogHeader>

        <div
          role="tablist"
          aria-label="Source type"
          className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1"
        >
          {ADD_SOURCE_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`add-source-tab-${tab.id}`}
                aria-selected={isActive}
                aria-controls={`add-source-panel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                disabled={isPending}
                onClick={(): void => {
                  setActiveTab(tab.id);
                }}
                className={cn(
                  "min-h-10 rounded-md px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
                  isActive
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`add-source-panel-${activeTab}`}
          aria-labelledby={`add-source-tab-${activeTab}`}
          className="pt-1"
        >
          {activeTab === "upload" ? (
            <UploadForm
              isPending={isPending}
              onClose={onClose}
              onSubmit={onCreateUpload}
            />
          ) : null}
          {activeTab === "paste" ? (
            <PasteForm
              isPending={isPending}
              onClose={onClose}
              onSubmit={(values): void => {
                onCreatePaste(values);
              }}
            />
          ) : null}
          {activeTab === "url" ? (
            <UrlForm
              isPending={isPending}
              onClose={onClose}
              onSubmit={onCreateUrl}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const AddSourceModal = (): React.ReactNode => {
  const {
    action,
    setAction,
    setSelectedSource,
    createPasteMutation,
    createUploadMutation,
    createUrlMutation,
  } = useSourceContext();

  if (action !== "create") {
    return null;
  }

  const isPending =
    createPasteMutation.isPending ||
    createUploadMutation.isPending ||
    createUrlMutation.isPending;

  const handleClose = (): void => {
    if (isPending) {
      return;
    }
    setSelectedSource(null);
    setAction(null);
  };

  const handleSubmitPaste = (values: PasteFormValues): void => {
    if (isPending) {
      return;
    }
    createPasteMutation.mutate({
      title: values.title,
      text: values.text,
    });
  };

  const handleSubmitUpload = (input: CreateUploadInput): void => {
    if (isPending) {
      return;
    }
    createUploadMutation.mutate(input);
  };

  const handleSubmitUrl = (input: CreateUrlInput): void => {
    if (isPending) {
      return;
    }
    createUrlMutation.mutate(input);
  };

  return (
    <AddSourceDialog
      isPending={isPending}
      onClose={handleClose}
      onCreatePaste={handleSubmitPaste}
      onCreateUpload={handleSubmitUpload}
      onCreateUrl={handleSubmitUrl}
    />
  );
};
