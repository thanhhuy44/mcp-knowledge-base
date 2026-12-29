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
    <div className="flex flex-col gap-6">
      <section aria-labelledby="source-text-heading" className="space-y-3">
        <h2
          id="source-text-heading"
          className="text-lg font-semibold tracking-tight"
        >
          Source text
        </h2>
        {source.rawTextPreview === null ? (
          <p className="text-sm text-muted-foreground">
            No extracted text stored.
          </p>
        ) : (
          <>
            <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-card p-4 font-sans text-sm leading-6 break-words whitespace-pre-wrap">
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

      {source.error ? (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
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

      <section
        aria-label="Source metadata"
        className="border-t border-border pt-5"
      >
        <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Created</dt>
            <dd className="mt-1 font-medium">{formatDate(source.createdAt)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Updated</dt>
            <dd className="mt-1 font-medium">{formatDate(source.updatedAt)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Ready</dt>
            <dd className="mt-1 font-medium">{formatDate(source.readyAt)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Size</dt>
            <dd className="mt-1 font-medium">
              {formatByteSize(source.byteSize)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Chunks</dt>
            <dd className="mt-1 font-medium">{source.chunkCount}</dd>
          </div>
          {source.embeddingProvider ? (
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                Embedding provider
              </dt>
              <dd className="mt-1 font-medium break-words">
                {source.embeddingProvider}
              </dd>
            </div>
          ) : null}
          {source.embeddingModel ? (
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Embedding model</dt>
              <dd className="mt-1 font-medium break-words">
                {source.embeddingModel}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>
    </div>
  );
};
