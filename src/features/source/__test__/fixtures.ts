import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { vi } from "vitest";

import type { SourceContextType } from "../context";
import type { SourceDetailContextType } from "../context/detail";
import type {
  CreateUploadInput,
  CreateUrlInput,
  RetrySourceInput,
  SourceDetail,
  SourceDetailChunk,
  SourceListItem,
  SourceListResponse,
} from "../types";

const fixtureDate = (iso: string): Date => new Date(iso);

export const sourceListItemFixture: SourceListItem = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Refund Policy",
  kind: "paste",
  status: "ready",
  error: null,
  chunkCount: 4,
  byteSize: 2048,
  sourceUrl: null,
  fileName: null,
  mimeType: null,
  embeddingProvider: "mock",
  embeddingModel: "mock-hash-v1",
  createdAt: fixtureDate("2026-01-15T10:00:00.000Z"),
  updatedAt: fixtureDate("2026-01-15T10:05:00.000Z"),
  readyAt: fixtureDate("2026-01-15T10:05:00.000Z"),
};

export const createSourceListItem = (
  overrides: Partial<SourceListItem> = {},
): SourceListItem => {
  return { ...sourceListItemFixture, ...overrides };
};

export const sourceDetailChunkFixture: SourceDetailChunk = {
  id: "22222222-2222-4222-8222-222222222222",
  ordinal: 0,
  content: "Customers can request a refund within 30 days of purchase.",
  charCount: 56,
  createdAt: fixtureDate("2026-01-15T10:05:00.000Z"),
};

export const createSourceDetailChunk = (
  overrides: Partial<SourceDetailChunk> = {},
): SourceDetailChunk => {
  return { ...sourceDetailChunkFixture, ...overrides };
};

export const sourceDetailFixture: SourceDetail = {
  ...sourceListItemFixture,
  rawTextPreview: "Customers can request a refund within 30 days of purchase.",
  rawTextTruncated: false,
  chunks: [sourceDetailChunkFixture],
};

export const createSourceDetail = (
  overrides: Partial<SourceDetail> = {},
): SourceDetail => {
  return { ...sourceDetailFixture, ...overrides };
};

export const createListQuery = (
  overrides: Partial<UseQueryResult<SourceListResponse, Error>> = {},
): UseQueryResult<SourceListResponse, Error> => {
  const defaultValue: SourceListResponse = {
    data: [],
    pagination: { page: 1, limit: 10, total: 0 },
  };

  return {
    data: defaultValue,
    isLoading: false,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as UseQueryResult<SourceListResponse, Error>;
};

export const createDetailQuery = (
  overrides: Partial<UseQueryResult<SourceDetail, Error>> = {},
): UseQueryResult<SourceDetail, Error> => {
  return {
    data: sourceDetailFixture,
    isLoading: false,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as UseQueryResult<SourceDetail, Error>;
};

export const createMutationFixture = <TData, TVariables>(
  overrides: {
    mutate?: ReturnType<typeof vi.fn>;
    isPending?: boolean;
    isError?: boolean;
    error?: Error | null;
  } = {},
): UseMutationResult<TData, Error, TVariables> => {
  return {
    mutate: overrides.mutate ?? vi.fn(),
    isPending: overrides.isPending ?? false,
    isError: overrides.isError ?? false,
    error: overrides.error ?? null,
  } as unknown as UseMutationResult<TData, Error, TVariables>;
};

export const createSourceContextValue = (
  overrides: Partial<SourceContextType> = {},
): SourceContextType => {
  return {
    action: null,
    setAction: vi.fn(),
    selectedSource: null,
    setSelectedSource: vi.fn(),
    searchParams: { page: 1 },
    listQuery: createListQuery(),
    createPasteMutation: createMutationFixture(),
    createUploadMutation: createMutationFixture<
      SourceListItem,
      CreateUploadInput
    >(),
    createUrlMutation: createMutationFixture<SourceListItem, CreateUrlInput>(),
    retryMutation: createMutationFixture<SourceListItem, RetrySourceInput>(),
    deleteMutation: createMutationFixture(),
    setPage: vi.fn(),
    updateFilters: vi.fn(),
    clearFilters: vi.fn(),
    filterResetKey: 0,
    ...overrides,
  };
};

export const createSourceDetailContextValue = (
  overrides: Partial<SourceDetailContextType> = {},
): SourceDetailContextType => {
  return {
    detailQuery: createDetailQuery(),
    retryMutation: createMutationFixture<SourceListItem, RetrySourceInput>(),
    ...overrides,
  };
};
