import type { ReactNode } from "react";
import { createContext, useContext } from "react";

import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { orpc } from "@/orpc/client";

import type { RetrySourceInput, SourceDetail, SourceListItem } from "../types";

export interface SourceDetailContextType {
  detailQuery: UseQueryResult<SourceDetail, Error>;
  retryMutation: UseMutationResult<SourceListItem, Error, RetrySourceInput>;
}

const SourceDetailContext = createContext<SourceDetailContextType | null>(null);

export interface SourceDetailContextProviderProps {
  sourceId: string;
  children: ReactNode;
}

export const SourceDetailContextProvider = ({
  sourceId,
  children,
}: SourceDetailContextProviderProps): React.ReactNode => {
  const queryClient = useQueryClient();

  const detailQuery = useQuery(
    orpc.source.get.queryOptions({
      input: { id: sourceId },
      refetchInterval: (query): number | false => {
        const status = query.state.data?.status;
        return status === "pending" || status === "processing" ? 2000 : false;
      },
    }),
  );

  const retryMutation = useMutation(
    orpc.source.retry.mutationOptions({
      onSuccess: (): void => {
        toast.success("Retry queued");
        void queryClient.invalidateQueries({
          queryKey: orpc.source.get.key(),
        });
        void queryClient.invalidateQueries({
          queryKey: orpc.source.list.key(),
        });
      },
      onError: (error): void => {
        toast.error(
          error instanceof Error && error.message
            ? error.message
            : "Failed to retry source",
        );
      },
    }),
  );

  return (
    <SourceDetailContext.Provider value={{ detailQuery, retryMutation }}>
      {children}
    </SourceDetailContext.Provider>
  );
};

export const useSourceDetailContext = (): SourceDetailContextType => {
  const context = useContext(SourceDetailContext);

  if (!context) {
    throw new Error(
      "useSourceDetailContext must be used within a SourceDetailContextProvider",
    );
  }

  return context;
};
