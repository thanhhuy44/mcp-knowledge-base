import type { RouterClient } from "@orpc/server";

import type router from "@/orpc/router";

import type { SourceKind, SourceStatus } from "./search";

type SourceRouterClient = RouterClient<typeof router>["source"];

export type SourceListResponse = Awaited<
  ReturnType<SourceRouterClient["list"]>
>;
export type SourceListItem = SourceListResponse["data"][number];
export type SourceDetail = Awaited<ReturnType<SourceRouterClient["get"]>>;
export type SourceDetailChunk = SourceDetail["chunks"][number];
export type CreatePasteInput = Parameters<SourceRouterClient["createPaste"]>[0];
export type CreateUploadInput = Parameters<
  SourceRouterClient["createUpload"]
>[0];
export type CreateUrlInput = Parameters<SourceRouterClient["createUrl"]>[0];
export type RetrySourceInput = Parameters<SourceRouterClient["retry"]>[0];
export type DeleteSourceInput = Parameters<SourceRouterClient["delete"]>[0];

export const SOURCE_STATUS_LABELS: Record<SourceStatus, string> = {
  pending: "Pending",
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
};

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  upload: "Upload",
  paste: "Paste",
  url: "URL",
};
