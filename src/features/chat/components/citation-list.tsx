import { Link } from "@tanstack/react-router";

import { extractCitationMarkers } from "../format";
import type { ChatCitation } from "../types";

export interface CitationListProps {
  content: string;
  citations: ReadonlyArray<ChatCitation>;
}

export const CitationList = ({
  content,
  citations,
}: CitationListProps): React.ReactNode => {
  if (citations.length === 0) {
    return null;
  }

  const markers = extractCitationMarkers(content);

  return (
    <ul
      aria-label="Sources cited"
      className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2"
    >
      {citations.map((citation, index) => {
        const number = markers[index] ?? index + 1;

        return (
          <li key={`${citation.chunkId}-${index}`} className="min-w-0">
            <Link
              to="/sources/$sourceId"
              params={{ sourceId: citation.sourceId }}
              className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg border bg-background p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                [{number}]
              </span>
              <span className="min-w-0 space-y-1">
                <span className="block break-words text-sm font-medium text-foreground">
                  {citation.sourceTitle}
                </span>
                <span className="line-clamp-2 block break-words text-xs leading-5 text-muted-foreground">
                  {citation.snippet}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
