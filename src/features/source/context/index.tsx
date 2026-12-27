import type { Dispatch, ReactNode, SetStateAction } from "react";
import { createContext, useContext, useState } from "react";

import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { toast } from "sonner";

import { orpc } from "@/orpc/client";

import {
  type SourceKind,
  type SourceSearch,
  type SourceStatus,
  toSourceListInput,
} from "../search";
import type {
  CreatePasteInput,
  CreateUploadInput,
  CreateUrlInput,
  DeleteSourceInput,
  RetrySourceInput,
  SourceListItem,
  SourceListResponse,
} from "../types";

export type SourceAction = null | "create" | "delete";

export interface SourceFilterPatch {
  status?: SourceStatus | undefined;
  kind?: SourceKind | undefined;
  q?: string | undefined;
}

export interface SourceContextType {
  action: SourceAction;
  setAction: Dispatch<SetStateAction<SourceAction>>;
  selectedSource: SourceListItem | null;
  setSelectedSource: Dispatch<SetStateAction<SourceListItem | null>>;
  searchParams: SourceSearch;
  listQuery: UseQueryResult<SourceListResponse, Error>;
  createPasteMutation: UseMutationResult<
    SourceListItem,
    Error,
    CreatePasteInput
  >;
  createUploadMutation: UseMutationResult<
    SourceListItem,
    Error,
    CreateUploadInput
  >;
  createUrlMutation: UseMutationResult<SourceListItem, Error, CreateUrlInput>;
  retryMutation: UseMutationResult<SourceListItem, Error, RetrySourceInput>;
  deleteMutation: UseMutationResult<
    { success: boolean },
    Error,
    DeleteSourceInput
  >;
  setPage: (page: number) => void;
  updateFilters: (filters: SourceFilterPatch) => void;
  clearFilters: () => void;
  filterResetKey: number;
}

const SourceContext = createContext<SourceContextType | null>(null);

const getErrorMessage = (error: unknown, fallback: string): string => {
  return error instanceof Error && error.message ? error.message : fallback;
};

export interface SourceContextProviderProps {
  children: ReactNode;
}

export const SourceContextProvider = ({
  children,
}: SourceContextProviderProps): React.ReactNode => {
  const [action, setAction] = useState<SourceAction>(null);
  const [selectedSource, setSelectedSource] = useState<SourceListItem | null>(
    null,
  );
  const [filterResetKey, setFilterResetKey] = useState<number>(0);

  const queryClient = useQueryClient();
  const searchParams = useSearch({ from: "/_authenicated/sources/" });
  const navigate = useNavigate({ from: "/sources/" });

  const listQuery = useQuery(
    orpc.source.list.queryOptions({
      input: toSourceListInput(searchParams),
      refetchInterval: (query): number | false => {
        const items = query.state.data?.data ?? [];
        return items.some(
          (item) => item.status === "pending" || item.status === "processing",
        )
          ? 2000
          : false;
      },
    }),
  );

  const handleCreateSuccess = (): void => {
    toast.success("Source added");
    setAction(null);
    setSelectedSource(null);
    void queryClient.invalidateQueries({
      queryKey: orpc.source.list.key(),
    });
  };

  const handleCreateError = (error: Error): void => {
    toast.error(getErrorMessage(error, "Failed to add source"));
  };

  const createPasteMutation = useMutation(
    orpc.source.createPaste.mutationOptions({
      onSuccess: handleCreateSuccess,
      onError: handleCreateError,
    }),
  );

  const createUploadMutation = useMutation(
    orpc.source.createUpload.mutationOptions({
      onSuccess: handleCreateSuccess,
      onError: handleCreateError,
    }),
  );

  const createUrlMutation = useMutation(
    orpc.source.createUrl.mutationOptions({
      onSuccess: handleCreateSuccess,
      onError: handleCreateError,
    }),
  );

  const retryMutation = useMutation(
    orpc.source.retry.mutationOptions({
      onSuccess: (): void => {
        toast.success("Retry queued");
        void queryClient.invalidateQueries({
          queryKey: orpc.source.list.key(),
        });
        void queryClient.invalidateQueries({
          queryKey: orpc.source.get.key(),
        });
      },
      onError: (error): void => {
        toast.error(getErrorMessage(error, "Failed to retry source"));
      },
    }),
  );

  const deleteMutation = useMutation(
    orpc.source.delete.mutationOptions({
      onSuccess: (_data, variables): void => {
        const currentPage = searchParams.page ?? 1;
        if (currentPage > 1) {
          const listOptions = orpc.source.list.queryOptions({
            input: toSourceListInput(searchParams),
          });
          const cachedList = queryClient.getQueryData<SourceListResponse>(
            listOptions.queryKey,
          );
          if (
            cachedList?.data.length === 1 &&
            cachedList.data[0]?.id === variables.id
          ) {
            void navigate({
              search: (prev) => ({ ...prev, page: currentPage - 1 }),
            });
          }
        }
        toast.success("Source deleted");
        setAction(null);
        setSelectedSource(null);
        queryClient.removeQueries({ queryKey: orpc.source.get.key() });
        void queryClient.invalidateQueries({
          queryKey: orpc.source.list.key(),
        });
      },
      onError: (error): void => {
        toast.error(getErrorMessage(error, "Failed to delete source"));
      },
    }),
  );

  const setPage = (page: number): void => {
    void navigate({
      search: (prev) => ({ ...prev, page }),
    });
  };

  const updateFilters = (filters: SourceFilterPatch): void => {
    void navigate({
      search: (prev) => ({ ...prev, ...filters, page: 1 }),
    });
  };

  const clearFilters = (): void => {
    setFilterResetKey((key) => key + 1);
    void navigate({
      search: (prev) => ({
        ...prev,
        page: 1,
        status: undefined,
        kind: undefined,
        q: undefined,
      }),
    });
  };

  return (
    <SourceContext.Provider
      value={{
        action,
        setAction,
        selectedSource,
        setSelectedSource,
        searchParams,
        listQuery,
        createPasteMutation,
        createUploadMutation,
        createUrlMutation,
        retryMutation,
        deleteMutation,
        setPage,
        updateFilters,
        clearFilters,
        filterResetKey,
      }}
    >
      {children}
    </SourceContext.Provider>
  );
};

export const useSourceContext = (): SourceContextType => {
  const context = useContext(SourceContext);

  if (!context) {
    throw new Error(
      "useSourceContext must be used within a SourceContextProvider",
    );
  }

  return context;
};
