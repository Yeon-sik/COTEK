import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// Add the checked-in files directly to Tauri's app target so Xcode indexes App Intents
// and rebuilds changes made in either Xcode or the shared repository.
export function addEntrySources(project) {
  const targets = project.indexOf("\ntargets:");
  if (targets < 0) throw new Error("iOS 프로젝트의 XcodeGen targets를 찾을 수 없습니다.");
  const template = project.slice(0, targets);
  let app = project.slice(targets);
  if (!/^\s*- path: \.\.\/\.\.\/ios\s*$/m.test(app)) {
    if (!/^([ ]+)- path: Sources\s*$/m.test(app)) throw new Error("iOS 앱의 Sources 구성을 찾을 수 없습니다.");
    app = app.replace(/^([ ]+)- path: Sources\r?$/m, "$&\n$1- path: ../../ios");
  }
  const header = "$(PROJECT_DIR)/../../ios/PersonalOSEntries.h";
  if (!app.includes(header)) {
    if (/^\s+SWIFT_OBJC_BRIDGING_HEADER:/m.test(app)) throw new Error("기존 iOS 브리징 헤더에 PersonalOSEntries.h를 연결해 주세요.");
    const settings = /^([ ]+)ENABLE_BITCODE: [^\n]+/m;
    if (!settings.test(app)) throw new Error("iOS 앱의 Xcode 빌드 설정을 찾을 수 없습니다.");
    const swift = /^\s+SWIFT_VERSION:/m.test(app) ? "" : '\n$1SWIFT_VERSION: "5.0"';
    app = app.replace(settings, '$&\n$1SWIFT_OBJC_BRIDGING_HEADER: "' + header + '"' + swift);
  }
  // Older Tauri templates include build output as resources when XcodeGen runs a second time.
  app = app.replace(/^([ ]+)- path: Externals\r?\n(?=\1- path:)/m, '$1- path: Externals\n$1  excludes: ["**/*.a"]\n');
  return template + app;
}

export function prepareIOSEntries(directory) {
  const spec = join(directory, "project.yml");
  const initial = readFileSync(spec, "utf8");
  const updated = addEntrySources(initial);
  const xcodeproj = readdirSync(directory).find(name => name.endsWith(".xcodeproj"));
  const project = xcodeproj && join(directory, xcodeproj, "project.pbxproj");
  if (initial === updated && project && existsSync(project)) {
    const generated = readFileSync(project, "utf8");
    if (["PersonalOSIntents.swift", "HomeScreenActions.m", "AppShortcuts.strings"].every(source => generated.includes(source))) return;
  }
  if (updated !== initial) writeFileSync(spec, updated);
  const result = spawnSync("xcodegen", ["generate", "--spec", spec], { cwd: directory, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("iOS 단축어를 추가한 Xcode 프로젝트를 생성하지 못했습니다.");
}
