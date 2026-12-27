import type { Dispatch, ReactNode, SetStateAction } from "react";
import { createContext, useContext, useState } from "react";

import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { orpc } from "@/orpc/client";

import type {
  CreatedKey,
  CreateKeyInput,
  KeyListItem,
  KeyListResponse,
  RevokeKeyInput,
} from "../types";

export type KeyAction = null | "create" | "revoke";

export interface KeyContextType {
  action: KeyAction;
  setAction: Dispatch<SetStateAction<KeyAction>>;
  selectedKey: KeyListItem | null;
  setSelectedKey: Dispatch<SetStateAction<KeyListItem | null>>;
  createdKey: CreatedKey | null;
  listQuery: UseQueryResult<KeyListResponse, Error>;
  createMutation: UseMutationResult<CreatedKey, Error, CreateKeyInput>;
  revokeMutation: UseMutationResult<KeyListItem, Error, RevokeKeyInput>;
  dismissCreatedKey: () => void;
}

const KeyContext = createContext<KeyContextType | null>(null);

const getErrorMessage = (error: unknown, fallback: string): string => {
  return error instanceof Error && error.message ? error.message : fallback;
};

export interface KeyContextProviderProps {
  children: ReactNode;
}

export const KeyContextProvider = ({
  children,
}: KeyContextProviderProps): React.ReactNode => {
  const [action, setAction] = useState<KeyAction>(null);
  const [selectedKey, setSelectedKey] = useState<KeyListItem | null>(null);
  const [createdKey, setCreatedKey] = useState<CreatedKey | null>(null);

  const queryClient = useQueryClient();

  const listQuery = useQuery(orpc.key.list.queryOptions({}));

  const createMutation = useMutation(
    orpc.key.create.mutationOptions({
      onSuccess: (data): void => {
        toast.success("API key created");
        setAction(null);
        setSelectedKey(null);
        setCreatedKey(data);
        void queryClient.invalidateQueries({
          queryKey: orpc.key.list.key(),
        });
      },
      onError: (error): void => {
        toast.error(getErrorMessage(error, "Failed to create API key"));
      },
    }),
  );

  const revokeMutation = useMutation(
    orpc.key.revoke.mutationOptions({
      onSuccess: (): void => {
        toast.success("API key revoked");
        setAction(null);
        setSelectedKey(null);
        void queryClient.invalidateQueries({
          queryKey: orpc.key.list.key(),
        });
      },
      onError: (error): void => {
        toast.error(getErrorMessage(error, "Failed to revoke API key"));
      },
    }),
  );

  const dismissCreatedKey = (): void => {
    setCreatedKey(null);
    createMutation.reset();
  };

  return (
    <KeyContext.Provider
      value={{
        action,
        setAction,
        selectedKey,
        setSelectedKey,
        createdKey,
        listQuery,
        createMutation,
        revokeMutation,
        dismissCreatedKey,
      }}
    >
      {children}
    </KeyContext.Provider>
  );
};

export const useKeyContext = (): KeyContextType => {
  const context = useContext(KeyContext);

  if (!context) {
    throw new Error("useKeyContext must be used within a KeyContextProvider");
  }

  return context;
};
