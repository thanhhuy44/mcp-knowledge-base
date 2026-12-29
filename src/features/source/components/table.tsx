import { Link } from "@tanstack/react-router";
import { Trash2Icon } from "lucide-react";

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

import { useSourceContext } from "../context";
import { formatByteSize, formatDate, truncateText } from "../format";
import { SOURCE_PAGE_LIMIT, type SourceStatus } from "../search";
import {
  SOURCE_KIND_LABELS,
  SOURCE_STATUS_LABELS,
  type SourceListItem,
} from "../types";

interface StatusBadgeStyle {
  className: string | undefined;
  dotClassName: string | null;
}

const getStatusBadgeStyle = (status: SourceStatus): StatusBadgeStyle => {
  if (status === "ready") {
    return {
      className:
        "border-transparent bg-green-600/10 text-foreground dark:bg-green-400/10",
      dotClassName: "bg-green-600 dark:bg-green-400",
    };
  }

  if (status === "failed") {
    return { className: undefined, dotClassName: null };
  }

  return {
    className:
      "border-transparent bg-amber-600/10 text-foreground dark:bg-amber-400/10",
    dotClassName: "bg-amber-600 dark:bg-amber-400",
  };
};

export const SourceTable = (): React.ReactNode => {
  const {
    listQuery,
    searchParams,
    setAction,
    setSelectedSource,
    setPage,
    clearFilters,
    retryMutation,
  } = useSourceContext();

  const handleAddSource = (): void => {
    setSelectedSource(null);
    setAction("create");
  };

  const handleDeleteSource = (source: SourceListItem): void => {
    setSelectedSource(source);
    setAction("delete");
  };

  const handleRetrySource = (source: SourceListItem): void => {
    retryMutation.mutate({ id: source.id });
  };

  if (listQuery.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"
      >
        <p className="font-medium text-destructive">
          Couldn&apos;t load sources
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
        Loading sources...
      </div>
    );
  }

  const items = listQuery.data?.data ?? [];
  const pagination = listQuery.data?.pagination ?? {
    page: searchParams.page ?? 1,
    limit: SOURCE_PAGE_LIMIT,
    total: 0,
  };
  const totalPages = Math.max(
    1,
    Math.ceil(pagination.total / pagination.limit),
  );
  const currentPage = pagination.page;
  const hasActiveFilters = Boolean(
    searchParams.q || searchParams.status || searchParams.kind,
  );
  const isEmptyPage =
    items.length === 0 && pagination.total > 0 && currentPage > 1;

  if (isEmptyPage) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
        <div className="space-y-1">
          <p className="font-medium">No sources on this page</p>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            Page {currentPage} of {totalPages} has no sources. Go back to a
            previous page to see the rest.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={(): void => {
              setPage(1);
            }}
          >
            Go to first page
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={(): void => {
              setPage(currentPage - 1);
            }}
          >
            Previous page
          </Button>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
        <div className="space-y-1">
          <p className="font-medium">
            {hasActiveFilters
              ? "No sources match these filters"
              : "No sources yet"}
          </p>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            {hasActiveFilters
              ? "Try a different search term or reset the filters to see all sources."
              : "Add a pasted document to start building your knowledge base."}
          </p>
        </div>
        {hasActiveFilters ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={clearFilters}
          >
            Reset filters
          </Button>
        ) : (
          <Button type="button" className="h-11 px-4" onClick={handleAddSource}>
            Add source
          </Button>
        )}
      </div>
    );
  }

  const firstItem = (currentPage - 1) * pagination.limit + 1;
  const lastItem = Math.min(currentPage * pagination.limit, pagination.total);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        <Table aria-label="Workspace sources">
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead
                scope="col"
                className="text-xs font-medium text-muted-foreground"
              >
                Title
              </TableHead>
              <TableHead
                scope="col"
                className="hidden text-xs font-medium text-muted-foreground md:table-cell"
              >
                Kind
              </TableHead>
              <TableHead
                scope="col"
                className="text-xs font-medium text-muted-foreground"
              >
                Status
              </TableHead>
              <TableHead
                scope="col"
                className="hidden text-right text-xs font-medium text-muted-foreground md:table-cell"
              >
                Chunks
              </TableHead>
              <TableHead
                scope="col"
                className="hidden text-right text-xs font-medium text-muted-foreground lg:table-cell"
              >
                Size
              </TableHead>
              <TableHead
                scope="col"
                className="hidden text-xs font-medium text-muted-foreground lg:table-cell"
              >
                Updated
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
            {items.map((source) => {
              const statusBadgeStyle = getStatusBadgeStyle(source.status);

              return (
                <TableRow key={source.id}>
                  <TableCell className="max-w-xs whitespace-normal">
                    <div className="space-y-1">
                      <Link
                        to="/sources/$sourceId"
                        params={{ sourceId: source.id }}
                        className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        {source.title}
                      </Link>
                      {source.status === "failed" && source.error ? (
                        <p className="text-xs leading-5 break-words text-destructive">
                          {truncateText(source.error, 120)}
                        </p>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <Badge variant="outline">
                      {SOURCE_KIND_LABELS[source.kind]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        source.status === "failed" ? "destructive" : "outline"
                      }
                      className={statusBadgeStyle.className}
                    >
                      {statusBadgeStyle.dotClassName ? (
                        <span
                          aria-hidden="true"
                          className={`size-1.5 shrink-0 rounded-full ${statusBadgeStyle.dotClassName}`}
                        />
                      ) : null}
                      {SOURCE_STATUS_LABELS[source.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">
                    {source.chunkCount}
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums lg:table-cell">
                    {formatByteSize(source.byteSize)}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {formatDate(source.updatedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        to="/sources/$sourceId"
                        params={{ sourceId: source.id }}
                        aria-label={`View ${source.title}`}
                        className="inline-flex h-11 items-center rounded-lg px-3 text-sm font-medium text-foreground underline-offset-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        View
                      </Link>
                      {source.status === "failed" ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 px-3"
                          aria-label={`Retry ${source.title}`}
                          disabled={retryMutation.isPending}
                          onClick={(): void => {
                            handleRetrySource(source);
                          }}
                        >
                          {retryMutation.isPending &&
                          retryMutation.variables?.id === source.id
                            ? "Retrying..."
                            : "Retry"}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${source.title}`}
                        className="size-11 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={(): void => {
                          handleDeleteSource(source);
                        }}
                      >
                        <Trash2Icon aria-hidden="true" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {pagination.total > 0 ? (
        <div className="flex flex-col gap-3 px-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            Showing {firstItem}–{lastItem} of {pagination.total} sources
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-3"
              disabled={currentPage <= 1}
              onClick={(): void => {
                setPage(currentPage - 1);
              }}
            >
              Previous
            </Button>
            <span className="px-1">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              className="h-11 px-3"
              disabled={currentPage >= totalPages}
              onClick={(): void => {
                setPage(currentPage + 1);
              }}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
