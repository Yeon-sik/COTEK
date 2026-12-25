import { invoke } from "@tauri-apps/api/core";
import type { Checkpoint, Profile, Transport } from "./model";

export const profile = () => invoke<Profile | null>("soma_cloud_profile");
export const login = (login: string, password: string, code?: string) =>
  invoke<Profile>("soma_cloud_login", { login: login.trim().toLowerCase(), password, code: code?.trim() || null });
export const logout = (nonce: string, all: boolean) => invoke<void>("soma_cloud_logout", { nonce, all });

export function transport(nonce: string): Transport {
  return {
    load: () => invoke<Checkpoint | null>("soma_cloud_load", { nonce }),
    persist: (snapshot, expectedRevision) => invoke<number>("soma_cloud_save", { nonce, snapshot, expectedRevision }),
    push: command => invoke("soma_cloud_sync", { nonce, operation: { action: "save", command } }),
    pull: cursor => invoke("soma_cloud_sync", { nonce, operation: { action: "changes", cursor } }),
  };
}
