import { useSourceDetailContext } from "../context/detail";

export const SourceDetailChunks = (): React.ReactNode => {
  const { detailQuery } = useSourceDetailContext();
  const source = detailQuery.data;

  if (!source) {
    return null;
  }

  return (
    <section
      aria-labelledby="source-chunks-heading"
      className="space-y-4 rounded-xl border p-4 sm:p-5"
    >
      <h2 id="source-chunks-heading" className="text-base font-semibold">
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
              className="space-y-2 rounded-lg border bg-muted/20 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  Chunk {chunk.ordinal}
                </span>
                <span>{chunk.charCount} chars</span>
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
