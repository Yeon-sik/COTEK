// Inspect production frontend output without logging URLs, keys or document data.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [platform, edition] = process.argv.slice(2);
assert(["windows", "android", "ios", "web"].includes(platform));
assert(["public", "personal"].includes(edition));
const read = path => readFileSync(path, "utf8");
const config = JSON.parse(read("src-tauri/tauri.conf.json"));
const isPublic = edition === "public";
const identifier = isPublic ? "com.yeonsik.cotek" : "com.yeonsik.note";
assert.equal(config.identifier, identifier);
const assets = join("dist", platform, "assets");
const js = readdirSync(assets).filter(file => file.endsWith(".js")).map(file => read(join(assets, file))).join("\n");
assert(js.includes(isPublic ? "COTEK Public" : "COTEK 개인용"), "incorrect settings screen");
for (const cmd of ["save_local_snapshot", "load_local_snapshot", "load_persisted_device"]) {
  assert(js.includes(cmd), "missing core command " + cmd);
}
const main = JSON.parse(read("src-tauri/capabilities/default.json")).permissions;
for (const method of ["profile", "login", "logout", "sync", "load", "save"]) {
  const command = "soma_cloud_" + method;
  assert(main.includes("allow-" + command.replaceAll("_", "-")), "missing cloud command " + method);
  if (process.env.COTEK_SOMA_PROJECT_REF) assert(js.includes(command), "cloud login not bundled");
}
if (process.env.COTEK_SOMA_PROJECT_REF) {
  assert(!js.includes(process.env.COTEK_SOMA_PROJECT_REF), "project target leaked to WebView");
}
for (const cmd of ["soma_login", "soma_profile", "soma_sign_out"]) {
  assert(main.includes("allow-" + cmd.replaceAll("_", "-")), "missing account capability");
  assert.equal(js.includes(cmd), process.env.COTEK_SOMA_LOCAL === "1", "incorrect lab mode");
}
for (const term of ["github_config_status", "github_device_flow_start", "github_read_commit_history",
  "open_db_editor_window", "db_editor_save_pat", "load_runtime_config", "knowledge_vault_get_config",
  "open_project_workspace_window", "plugin:personal-mobile|pick_vault", "supabase.auth"]) {
  assert.equal(js.includes(term), !isPublic, "unexpected edition for " + term);
}
if (isPublic) {
  assert(!/[a-z0-9]{20}\.supabase\.co|sb_(publishable|secret)_|eyJ[\w-]+\.[\w-]+\.[\w-]+/.test(js), "server credentials or project reference in Public");
  assert(!main.some(p => /github|vault|editor|workspace|runtime-config/.test(p)));
  assert(!existsSync("src-tauri/capabilities/db-editor.json"));
  assert(!existsSync("src-tauri/capabilities/project-workspace.json"));
  assert(!read("src-tauri/capabilities/ios-native.json").includes("pick-vault"));
  assert(!read("src-tauri/tauri.conf.json").includes("https: wss:"));
}
for (const path of ["src-tauri/Info.ios.plist", "src-tauri/ios/HomeScreenActions.m",
  "src-tauri/android/DeadlineAlarmPlugin.kt", "src-tauri/src/deadline_alarm.rs"]) {
  assert(read(path).includes(identifier), "wrong application identifier in " + path);
}
console.log("PASS " + platform + " " + edition + " frontend, permissions, native identifiers and lab flag");
