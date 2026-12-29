import { PlusIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useKeyContext } from "../context";

export const KeyHeader = (): React.ReactNode => {
  const { setAction, setSelectedKey } = useKeyContext();

  const handleCreate = (): void => {
    setSelectedKey(null);
    setAction("create");
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          MCP Keys
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Create workspace API keys for external MCP clients. Keys authenticate
          the /mcp Streamable HTTP endpoint and are shown in full only once.
        </p>
      </div>
      <Button
        type="button"
        onClick={handleCreate}
        className="h-11 w-fit shrink-0 px-4"
      >
        <PlusIcon aria-hidden="true" />
        Create API key
      </Button>
    </div>
  );
};
