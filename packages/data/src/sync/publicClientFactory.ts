import { localOnlySyncClient } from "./localOnlySyncClient";
import type { SupabaseConfigInput, SyncClient } from "./syncTypes";

// Keep the Supabase SDK and remote transport out of this edition's dependency graph.
export const getConfiguredUserId = () => "local-user";
export const createAppSyncClient = (_config?: SupabaseConfigInput): SyncClient => localOnlySyncClient;
