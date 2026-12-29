import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { useKeyContext } from "../context";
import {
  buildMcpConfigSnippet,
  copyTextToClipboard,
  formatDate,
  formatLastUsed,
  PLACEHOLDER_API_KEY,
} from "../format";
import type { KeyListItem } from "../types";

export const KeyTable = (): React.ReactNode => {
  const { listQuery, setAction, setSelectedKey } = useKeyContext();

  const handleCreate = (): void => {
    setSelectedKey(null);
    setAction("create");
  };

  const handleRevoke = (key: KeyListItem): void => {
    setSelectedKey(key);
    setAction("revoke");
  };

  const handleCopyConfig = async (): Promise<void> => {
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    const snippet = buildMcpConfigSnippet(origin, PLACEHOLDER_API_KEY);
    const copied = await copyTextToClipboard(snippet);

    if (copied) {
      toast.success("MCP config copied");
    } else {
      toast.error("Failed to copy config");
    }
  };

  if (listQuery.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"
      >
        <p className="font-medium text-destructive">
          Couldn&apos;t load API keys
        </p>
        <p className="text-sm leading-6 text-muted-foreground">
          {listQuery.error?.message || "Check your connection and try again."}
        </p>
        <Button
          type="button"
          variant="outline"
          className="h-11 px-4"
          onClick={(): void => {
            void listQuery.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (listQuery.isLoading) {
    return (
      <div
        role="status"
        className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground ring-1 ring-foreground/10"
      >
        Loading API keys...
      </div>
    );
  }

  const items = listQuery.data ?? [];

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
        <div className="space-y-1">
          <p className="font-medium">No API keys yet</p>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            Create a workspace API key to connect an MCP client to /mcp. You can
            copy a ready-to-use config snippet for each active key.
          </p>
        </div>
        <Button type="button" className="h-11 px-4" onClick={handleCreate}>
          Create API key
        </Button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
      <Table aria-label="Workspace API keys">
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead
              scope="col"
              className="text-xs font-medium text-muted-foreground"
            >
              Name
            </TableHead>
            <TableHead
              scope="col"
              className="text-xs font-medium text-muted-foreground"
            >
              Key prefix
            </TableHead>
            <TableHead
              scope="col"
              className="text-xs font-medium text-muted-foreground"
            >
              Created
            </TableHead>
            <TableHead
              scope="col"
              className="text-xs font-medium text-muted-foreground"
            >
              Last used
            </TableHead>
            <TableHead
              scope="col"
              className="text-xs font-medium text-muted-foreground"
            >
              Status
            </TableHead>
            <TableHead
              scope="col"
              className="text-right text-xs font-medium text-muted-foreground"
            >
              Actions
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((key: KeyListItem) => {
            const isRevoked = key.revokedAt !== null;

            return (
              <TableRow key={key.id}>
                <TableCell className="font-medium">{key.name}</TableCell>
                <TableCell>
                  <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                    {key.keyPrefix}…
                  </code>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDate(key.createdAt)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatLastUsed(key.lastUsedAt)}
                </TableCell>
                <TableCell>
                  {isRevoked ? (
                    <Badge variant="destructive">Revoked</Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="border-transparent bg-green-600/10 text-foreground dark:bg-green-400/10"
                    >
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full bg-green-600 dark:bg-green-400"
                      />
                      Active
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {isRevoked ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 px-3"
                        aria-label={`Copy config for ${key.name}`}
                        onClick={(): void => {
                          void handleCopyConfig();
                        }}
                      >
                        Copy config
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="min-h-11 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Revoke ${key.name}`}
                        onClick={(): void => {
                          handleRevoke(key);
                        }}
                      >
                        Revoke
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
};
