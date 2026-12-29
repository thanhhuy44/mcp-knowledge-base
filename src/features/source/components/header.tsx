import { PlusIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useSourceContext } from "../context";

export const SourceHeader = (): React.ReactNode => {
  const { setAction, setSelectedSource } = useSourceContext();

  const handleAddSource = (): void => {
    setSelectedSource(null);
    setAction("create");
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Sources
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Add PDF, Markdown, or TXT files, paste text, or fetch a single web
          page. Sources are extracted, chunked and embedded in the background.
        </p>
      </div>
      <Button
        type="button"
        onClick={handleAddSource}
        className="h-11 w-fit shrink-0 px-4"
      >
        <PlusIcon aria-hidden="true" />
        Add source
      </Button>
    </div>
  );
};
