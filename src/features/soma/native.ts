import { invoke } from "@tauri-apps/api/core";
import type { Checkpoint, Profile, Transport } from "./model";

export const profile = () => invoke<Profile | null>("soma_cloud_profile");
export type SignupOptions = { invite: boolean; email: boolean };
export const options = () => invoke<SignupOptions>("soma_cloud_options");
export type EmailChallenge = { challenge: string; expiresIn: number };
export const requestCode = (email: string) =>
  invoke<EmailChallenge>("soma_cloud_request_code", { email });
export const invite = (login: string, password: string, invite: string, email: string | null) =>
  invoke<Profile>("soma_cloud_invite", { login, password, invite, email });
export const requestLink = (nonce: string, email: string) =>
  invoke<EmailChallenge>("soma_cloud_request_link", { nonce, email });
export const confirmLink = (nonce: string, email: string, challenge: string, code: string) =>
  invoke<Profile>("soma_cloud_confirm_link", { nonce, email, challenge, code });
export const login = (login: string, password: string, proof?: { challenge: string; code: string }) =>
  invoke<Profile>("soma_cloud_login", { login: login.trim().toLowerCase(), password,
    challenge: proof?.challenge ?? null, code: proof?.code ?? null });
export const logout = (nonce: string, all: boolean) => invoke<void>("soma_cloud_logout", { nonce, all });

export function transport(nonce: string): Transport {
  return {
    load: () => invoke<Checkpoint | null>("soma_cloud_load", { nonce }),
    persist: (snapshot, expectedRevision) => invoke<number>("soma_cloud_save", { nonce, snapshot, expectedRevision }),
    push: command => invoke("soma_cloud_sync", { nonce, operation: { action: "save", command } }),
    pull: cursor => invoke("soma_cloud_sync", { nonce, operation: { action: "changes", cursor } }),
  };
}
