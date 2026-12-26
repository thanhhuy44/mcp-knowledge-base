import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { vi } from "vitest";

import type { KeyContextType } from "../context";
import type {
  CreatedKey,
  CreateKeyInput,
  KeyListItem,
  KeyListResponse,
  RevokeKeyInput,
} from "../types";

export const keyListItemFixture: KeyListItem = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Production key",
  keyPrefix: "mkb_abcd1234",
  createdAt: new Date("2026-01-15T10:00:00.000Z"),
  lastUsedAt: null,
  revokedAt: null,
};

export const createKeyListItem = (
  overrides: Partial<KeyListItem> = {},
): KeyListItem => {
  return { ...keyListItemFixture, ...overrides };
};

export const createdKeyFixture: CreatedKey = {
  ...keyListItemFixture,
  key: `mkb_${"a".repeat(43)}`,
};

export const createCreatedKey = (
  overrides: Partial<CreatedKey> = {},
): CreatedKey => {
  return { ...createdKeyFixture, ...overrides };
};

export const createKeyListQuery = (
  overrides: Partial<UseQueryResult<KeyListResponse, Error>> = {},
): UseQueryResult<KeyListResponse, Error> => {
  return {
    data: [],
    isLoading: false,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as UseQueryResult<KeyListResponse, Error>;
};

export const createMutationFixture = <TData, TVariables>(
  overrides: {
    mutate?: ReturnType<typeof vi.fn>;
    reset?: ReturnType<typeof vi.fn>;
    data?: TData;
    isPending?: boolean;
    isError?: boolean;
    error?: Error | null;
  } = {},
): UseMutationResult<TData, Error, TVariables> => {
  return {
    mutate: overrides.mutate ?? vi.fn(),
    reset: overrides.reset ?? vi.fn(),
    data: overrides.data,
    isPending: overrides.isPending ?? false,
    isError: overrides.isError ?? false,
    error: overrides.error ?? null,
  } as unknown as UseMutationResult<TData, Error, TVariables>;
};

export const createKeyContextValue = (
  overrides: Partial<KeyContextType> = {},
): KeyContextType => {
  return {
    action: null,
    setAction: vi.fn(),
    selectedKey: null,
    setSelectedKey: vi.fn(),
    createdKey: null,
    listQuery: createKeyListQuery(),
    createMutation: createMutationFixture<CreatedKey, CreateKeyInput>(),
    revokeMutation: createMutationFixture<KeyListItem, RevokeKeyInput>(),
    dismissCreatedKey: vi.fn(),
    ...overrides,
  };
};

export const installClipboardMock = (
  writeText: (text: string) => Promise<void>,
): void => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};
