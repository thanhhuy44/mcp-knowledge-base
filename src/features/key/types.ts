import type { RouterClient } from "@orpc/server";

import type router from "@/orpc/router";

type KeyRouterClient = RouterClient<typeof router>["key"];

export type KeyListResponse = Awaited<ReturnType<KeyRouterClient["list"]>>;
export type KeyListItem = KeyListResponse[number];
export type CreatedKey = Awaited<ReturnType<KeyRouterClient["create"]>>;
export type CreateKeyInput = Parameters<KeyRouterClient["create"]>[0];
export type RevokeKeyInput = Parameters<KeyRouterClient["revoke"]>[0];
