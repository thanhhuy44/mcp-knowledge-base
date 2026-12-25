import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import { useSourceDetailContext } from "../context/detail";
import { SOURCE_KIND_LABELS, SOURCE_STATUS_LABELS } from "../types";

const statusBadgeVariant = (
  status: "pending" | "processing" | "ready" | "failed",
): "secondary" | "outline" | "destructive" => {
  if (status === "ready") {
    return "secondary";
  }

  if (status === "failed") {
    return "destructive";
  }

  return "outline";
};

export const SourceDetailHeader = (): React.ReactNode => {
  const { detailQuery } = useSourceDetailContext();
  const source = detailQuery.data;

  return (
    <div className="space-y-3">
      <Link
        to="/sources"
        className="inline-flex h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        Sources
      </Link>

      {source ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="text-2xl font-semibold tracking-tight break-words">
            {source.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{SOURCE_KIND_LABELS[source.kind]}</Badge>
            <Badge variant={statusBadgeVariant(source.status)}>
              {SOURCE_STATUS_LABELS[source.status]}
            </Badge>
          </div>
        </div>
      ) : null}
    </div>
  );
};
