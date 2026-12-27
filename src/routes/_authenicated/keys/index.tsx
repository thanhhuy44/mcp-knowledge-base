import { createFileRoute } from "@tanstack/react-router";

import { KeysPage } from "@/features/key";
import { orpc } from "@/orpc/client";

export const Route = createFileRoute("/_authenicated/keys/")({
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(orpc.key.list.queryOptions({}));
  },
  component: KeysPage,
});
