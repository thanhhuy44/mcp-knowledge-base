import { createFileRoute } from "@tanstack/react-router";

import { SourcesPage } from "@/features/source";
import {
  sourceSearchSchema,
  toSourceListInput,
} from "@/features/source/search";
import { orpc } from "@/orpc/client";

export const Route = createFileRoute("/_authenicated/sources/")({
  validateSearch: sourceSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    await context.queryClient.prefetchQuery(
      orpc.source.list.queryOptions({
        input: toSourceListInput(deps),
      }),
    );
  },
  component: SourcesPage,
});
