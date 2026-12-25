import { z } from "zod";

export const SOURCE_PAGE_LIMIT = 10;

export const SOURCE_STATUSES = [
  "pending",
  "processing",
  "ready",
  "failed",
] as const;
export const SOURCE_KINDS = ["upload", "paste", "url"] as const;

export const sourceStatusSchema = z.enum(SOURCE_STATUSES);
export const sourceKindSchema = z.enum(SOURCE_KINDS);

export type SourceStatus = z.infer<typeof sourceStatusSchema>;
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const sourceSearchSchema = z.object({
  page: z.number().int().positive().default(1).catch(1),
  status: sourceStatusSchema.optional().catch(undefined),
  kind: sourceKindSchema.optional().catch(undefined),
  q: z.string().trim().max(200).optional().catch(undefined),
});

export type SourceSearch = z.infer<typeof sourceSearchSchema>;

export interface SourceListInput {
  page: number;
  limit: number;
  status?: SourceStatus;
  kind?: SourceKind;
  q?: string;
}

export const toSourceListInput = (search: SourceSearch): SourceListInput => {
  return {
    page: search.page ?? 1,
    limit: SOURCE_PAGE_LIMIT,
    status: search.status,
    kind: search.kind,
    q: search.q?.trim() || undefined,
  };
};
