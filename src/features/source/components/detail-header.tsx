import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import { useSourceDetailContext } from "../context/detail";
import { SOURCE_KIND_LABELS, SOURCE_STATUS_LABELS } from "../types";

interface StatusBadgeStyle {
  className: string | undefined;
  dotClassName: string | null;
}

const getStatusBadgeStyle = (
  status: "pending" | "processing" | "ready" | "failed",
): StatusBadgeStyle => {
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

export const SourceDetailHeader = (): React.ReactNode => {
  const { detailQuery } = useSourceDetailContext();
  const source = detailQuery.data;
  const statusBadgeStyle = source
    ? getStatusBadgeStyle(source.status)
    : { className: undefined, dotClassName: null };

  return (
    <div className="space-y-4">
      <Link
        to="/sources"
        className="inline-flex h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        Sources
      </Link>

      {source ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
            {source.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{SOURCE_KIND_LABELS[source.kind]}</Badge>
            <Badge
              variant={source.status === "failed" ? "destructive" : "outline"}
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
          </div>
        </div>
      ) : null}
    </div>
  );
};
