import { Button } from "@/components/ui/button";

import { SourceDetailChunks } from "./components/detail-chunks";
import { SourceDetailHeader } from "./components/detail-header";
import { SourceDetailOverview } from "./components/detail-overview";
import {
  SourceDetailContextProvider,
  useSourceDetailContext,
} from "./context/detail";

export const SourceDetailContent = (): React.ReactNode => {
  const { detailQuery } = useSourceDetailContext();

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <SourceDetailHeader />

      {detailQuery.isLoading ? (
        <div
          role="status"
          className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground ring-1 ring-foreground/10"
        >
          Loading source...
        </div>
      ) : detailQuery.isError || !detailQuery.data ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center"
        >
          <p className="font-medium text-destructive">Source unavailable</p>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">
            This source could not be loaded. It may have been deleted or may not
            belong to this workspace.
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-11 px-4"
            onClick={(): void => {
              void detailQuery.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <>
          <SourceDetailOverview />
          <SourceDetailChunks />
        </>
      )}
    </div>
  );
};

export interface SourceDetailPageProps {
  sourceId: string;
}

export const SourceDetailPage = ({
  sourceId,
}: SourceDetailPageProps): React.ReactNode => {
  return (
    <SourceDetailContextProvider sourceId={sourceId}>
      <SourceDetailContent />
    </SourceDetailContextProvider>
  );
};
