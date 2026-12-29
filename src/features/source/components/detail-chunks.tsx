import { useSourceDetailContext } from "../context/detail";

export const SourceDetailChunks = (): React.ReactNode => {
  const { detailQuery } = useSourceDetailContext();
  const source = detailQuery.data;

  if (!source) {
    return null;
  }

  return (
    <section aria-labelledby="source-chunks-heading" className="space-y-4">
      <h2
        id="source-chunks-heading"
        className="text-lg font-semibold tracking-tight"
      >
        Chunks
      </h2>
      {source.chunks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No chunks stored for this source yet.
        </p>
      ) : (
        <ol className="space-y-3">
          {source.chunks.map((chunk) => (
            <li
              key={chunk.id}
              className="space-y-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  Chunk {chunk.ordinal}
                </span>
                <span className="tabular-nums">{chunk.charCount} chars</span>
              </div>
              <pre className="font-sans text-sm leading-6 break-words whitespace-pre-wrap">
                {chunk.content}
              </pre>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
