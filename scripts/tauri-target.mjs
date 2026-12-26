import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareIOSEntries } from "./prepare-ios-entries.mjs";

const [target, action, ...options] = process.argv.slice(2);
const root = fileURLToPath(new URL("../", import.meta.url));
const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
// Cargo can reuse the same build script across two checkouts with one target directory.
// Mark the edition as a build input even if tauri.conf.json has an older timestamp.
process.env.COTEK_BUILD_IDENTIFIER = JSON.parse(
  readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"),
).identifier;

// Xcode and Gradle start a separate Rust compilation. Tauri forwards only
// selected environment names to that process. This is a public target name,
// never an API key or a credential. Do not forward the rest of the environment.
delete process.env.TAURI_COTEK_SOMA_PROJECT_REF;
if (target !== "windows" && process.env.COTEK_SOMA_PROJECT_REF) {
  process.env.TAURI_COTEK_SOMA_PROJECT_REF = process.env.COTEK_SOMA_PROJECT_REF;
}
if (process.env.COTEK_SOMA_PROJECT_REF && process.env.COTEK_SOMA_LOCAL === "1") {
  throw new Error("Build local and hosted SOMA separately.");
}

function run(program, ...args) {
  const result = spawnSync(program, args, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function buildAndroid() {
  // The root command builds an installable development APK by default.
  const args = options.length ? options : ["--debug", "--target", "aarch64", "--apk"];
  const targetIndex = args.indexOf("--target");
  const abi = targetIndex < 0 ? null : args[targetIndex + 1];
  const debugApkFlags = ["--debug", "--apk", "--ci", "--target", abi];
  const simpleDebugApk = args.includes("--debug") && args.includes("--apk")
    && ["aarch64", "x86_64"].includes(abi) && args.every(arg => debugApkFlags.includes(arg));
  if (process.platform === "win32" && simpleDebugApk) {
    run("powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      join(root, "scripts/build-android-arm64.ps1"), "-Target", abi);
  } else {
    run(process.execPath, cli, "android", "build", ...args);
  }
}

if (!["windows", "android", "ios"].includes(target) || !["setup", "dev", "build"].includes(action)) {
  console.error("Usage: node scripts/tauri-target.mjs <windows|android|ios> <setup|dev|build> [Tauri options]");
  process.exit(1);
}
if (target === "ios" && process.platform !== "darwin") {
  console.error("iOS 대상은 Xcode가 설치된 macOS에서 실행하세요.");
  process.exit(1);
}
if (target === "windows" && process.platform !== "win32") {
  console.error("Windows 대상은 MSVC와 WebView2가 설치된 Windows에서 실행하세요.");
  process.exit(1);
}

if (target === "android" && action === "build") {
  buildAndroid();
} else if (action !== "setup") {
  if (target === "ios") prepareIOSEntries(join(root, "src-tauri/gen/apple"));
  const platformArgs = target === "windows" ? [] : [target];
  run(process.execPath, cli, ...platformArgs, action, ...options);
} else if (target === "windows") {
  run(process.execPath, cli, "info", ...options);
} else {
  const projectFile = target === "android"
    ? "gen/android/app/src/main/AndroidManifest.xml"
    : "gen/apple/project.yml";
  if (!existsSync(join(root, "src-tauri", projectFile))) {
    run(process.execPath, cli, target, "init", ...options);
  }
  if (target === "android") {
    run(process.execPath, join(root, "scripts/prepare-android-deadline.mjs"), "--android");
  } else {
    prepareIOSEntries(join(root, "src-tauri/gen/apple"));
  }
  console.log(`Tauri ${target} 프로젝트 준비 완료`);
}
