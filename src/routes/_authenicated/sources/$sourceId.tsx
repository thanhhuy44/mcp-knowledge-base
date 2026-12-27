import { createFileRoute } from "@tanstack/react-router";

import { SourceDetailPage } from "@/features/source/detail";
import { orpc } from "@/orpc/client";

const SourceDetailRoute = (): React.ReactNode => {
  const { sourceId } = Route.useParams();

  return <SourceDetailPage sourceId={sourceId} />;
};

export const Route = createFileRoute("/_authenicated/sources/$sourceId")({
  loader: async ({ params, context }) => {
    await context.queryClient.prefetchQuery(
      orpc.source.get.queryOptions({ input: { id: params.sourceId } }),
    );
  },
  component: SourceDetailRoute,
});
