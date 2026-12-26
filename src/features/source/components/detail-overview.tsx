import { Button } from "@/components/ui/button";

import { useSourceDetailContext } from "../context/detail";
import { formatByteSize, formatDate } from "../format";

export const SourceDetailOverview = (): React.ReactNode => {
  const { detailQuery, retryMutation } = useSourceDetailContext();
  const source = detailQuery.data;

  if (!source) {
    return null;
  }

  return (
    <div className="space-y-6">
      <section
        aria-label="Source metadata"
        className="space-y-4 rounded-xl border p-4 sm:p-5"
      >
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Created</dt>
            <dd className="mt-1 font-medium">{formatDate(source.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Updated</dt>
            <dd className="mt-1 font-medium">{formatDate(source.updatedAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Ready</dt>
            <dd className="mt-1 font-medium">{formatDate(source.readyAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Size</dt>
            <dd className="mt-1 font-medium">
              {formatByteSize(source.byteSize)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Chunks</dt>
            <dd className="mt-1 font-medium">{source.chunkCount}</dd>
          </div>
          {source.embeddingProvider ? (
            <div>
              <dt className="text-muted-foreground">Embedding provider</dt>
              <dd className="mt-1 font-medium break-words">
                {source.embeddingProvider}
              </dd>
            </div>
          ) : null}
          {source.embeddingModel ? (
            <div>
              <dt className="text-muted-foreground">Embedding model</dt>
              <dd className="mt-1 font-medium break-words">
                {source.embeddingModel}
              </dd>
            </div>
          ) : null}
        </dl>

        {source.error ? (
          <div
            role="alert"
            className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <div>
              <p className="font-medium">Processing error</p>
              <p className="mt-1 break-words whitespace-pre-wrap">
                {source.error}
              </p>
            </div>
            {source.status === "failed" ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 px-4"
                disabled={retryMutation.isPending}
                onClick={(): void => {
                  retryMutation.mutate({ id: source.id });
                }}
              >
                {retryMutation.isPending ? "Retrying..." : "Retry source"}
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="source-text-heading"
        className="space-y-3 rounded-xl border p-4 sm:p-5"
      >
        <h2 id="source-text-heading" className="text-base font-semibold">
          Source text
        </h2>
        {source.rawTextPreview === null ? (
          <p className="text-sm text-muted-foreground">
            No extracted text stored.
          </p>
        ) : (
          <>
            <pre className="max-h-96 overflow-auto rounded-lg bg-muted/50 p-3 font-sans text-sm leading-6 break-words whitespace-pre-wrap">
              {source.rawTextPreview}
            </pre>
            {source.rawTextTruncated ? (
              <p className="text-xs leading-5 text-muted-foreground">
                Preview is limited to the first 5,000 characters.
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
};
