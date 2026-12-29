import { type ChangeEvent, useEffect, useRef, useState } from "react";

import { SearchIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useSourceContext } from "../context";
import { SOURCE_KINDS, SOURCE_STATUSES } from "../search";
import { SOURCE_KIND_LABELS, SOURCE_STATUS_LABELS } from "../types";

const SEARCH_DEBOUNCE_MS = 500;

const getStatusValueLabel = (value: unknown): string => {
  if (value === "all") {
    return "All statuses";
  }

  const status = SOURCE_STATUSES.find((candidate) => candidate === value);
  return status ? SOURCE_STATUS_LABELS[status] : "All statuses";
};

const getKindValueLabel = (value: unknown): string => {
  if (value === "all") {
    return "All kinds";
  }

  const kind = SOURCE_KINDS.find((candidate) => candidate === value);
  return kind ? SOURCE_KIND_LABELS[kind] : "All kinds";
};

export const SourceFilter = (): React.ReactNode => {
  const { searchParams, updateFilters, clearFilters, filterResetKey } =
    useSourceContext();
  // Local draft keeps typing responsive while the URL (debounced q) remains the
  // query source of truth; null follows URL q when the user is not editing.
  const [draft, setDraft] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingSearch = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleSearchChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const nextDraft = event.target.value;
    setDraft(nextDraft);
    cancelPendingSearch();

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const nextQuery = nextDraft.trim() || undefined;
      const currentQuery = searchParams.q ?? undefined;

      if (nextQuery !== currentQuery) {
        updateFilters({ q: nextQuery });
      } else {
        setDraft(null);
      }
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleStatusChange = (value: string | null): void => {
    const nextStatus = SOURCE_STATUSES.find((status) => status === value);
    updateFilters({ status: nextStatus });
  };

  const handleKindChange = (value: string | null): void => {
    const nextKind = SOURCE_KINDS.find((kind) => kind === value);
    updateFilters({ kind: nextKind });
  };

  const handleReset = (): void => {
    cancelPendingSearch();
    setDraft("");
    clearFilters();
  };

  const hasActiveFilters = Boolean(
    draft || searchParams.q || searchParams.status || searchParams.kind,
  );

  // Follow URL q on external changes (browser navigation or table reset) and
  // cancel any pending debounce so stale draft text cannot be reapplied.
  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setDraft(null);
  }, [filterResetKey, searchParams.q]);

  // Timer cleanup effect: clears a pending search debounce on unmount.
  useEffect(() => {
    return (): void => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-2 ring-1 ring-foreground/10 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative min-w-0 flex-1 sm:min-w-56">
        <Label htmlFor="source-search" className="sr-only">
          Search sources
        </Label>
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id="source-search"
          type="search"
          placeholder="Search by title..."
          value={draft ?? searchParams.q ?? ""}
          onChange={handleSearchChange}
          className="h-11 bg-transparent pl-9"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 sm:flex-none">
          <Label htmlFor="source-status-filter" className="sr-only">
            Status
          </Label>
          <Select
            value={searchParams.status ?? "all"}
            onValueChange={handleStatusChange}
          >
            <SelectTrigger
              id="source-status-filter"
              aria-label="Status"
              className="h-11 w-full px-3 sm:w-40"
            >
              <SelectValue placeholder="All statuses">
                {(value): string => getStatusValueLabel(value)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="processing">Processing</SelectItem>
              <SelectItem value="ready">Ready</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0 flex-1 sm:flex-none">
          <Label htmlFor="source-kind-filter" className="sr-only">
            Kind
          </Label>
          <Select
            value={searchParams.kind ?? "all"}
            onValueChange={handleKindChange}
          >
            <SelectTrigger
              id="source-kind-filter"
              aria-label="Kind"
              className="h-11 w-full px-3 sm:w-36"
            >
              <SelectValue placeholder="All kinds">
                {(value): string => getKindValueLabel(value)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All kinds</SelectItem>
              <SelectItem value="paste">Paste</SelectItem>
              <SelectItem value="upload">Upload</SelectItem>
              <SelectItem value="url">URL</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            onClick={handleReset}
            className="h-11 px-3 text-muted-foreground hover:text-foreground"
          >
            <XIcon aria-hidden="true" />
            Reset
          </Button>
        ) : null}
      </div>
    </div>
  );
};
