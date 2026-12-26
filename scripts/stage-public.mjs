// Keep the generated Gradle/Xcode projects, application IDs, WebView profiles
// and installers independent. No mutation of a developer's Personal checkout.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), "cotek-public-"));
const marker = join(dir, ".cotek-public-stage");
if (process.argv[2] && existsSync(dir) && !existsSync(marker)) {
  throw new Error("Choose a new, dedicated build directory.");
}
mkdirSync(dir, { recursive: true });
writeFileSync(marker, "com.yeonsik.cotek\n");
const native = "src-tauri/";
const read = path => readFileSync(join(root, path), "utf8");
const write = (path, value) => writeFileSync(join(dir, path), value);
const json = (path, value) => write(path, JSON.stringify(value, null, 2) + "\n");
const id = "com.yeonsik.cotek";
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z", "--",
  "index.html", "package*.json", "postcss.config.js", "tailwind.config.js", "tsconfig*.json",
  "vite.config.ts", "packages", "public", "scripts", "src", "src-tauri",
], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
for (const file of files) {
  if (/(^|\/)\.env|\.pem$|\.p12$|\.jks$|\.keystore$|\.mobileprovision$/.test(file)
      || /^src-tauri\/capabilities\/(db-editor|project-workspace)\.json$/.test(file)
      || /^src-tauri\/src\/(credentials|db_editor|github|github_loopback_test|knowledge_vault|project_workspace|provider_fixture)(\/|\.)/.test(file)) continue;
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  copyFileSync(join(root, file), join(dir, file));
}
const configFile = native + "tauri.conf.json";
const config = JSON.parse(read(configFile));
if (config.identifier !== "com.yeonsik.note") throw new Error("Review existing app ID before staging.");
config.identifier = id;
config.productName = "COTEK Public";
config.mainBinaryName = "COTEK_Public";
config.app.windows[0].title = "COTEK Public";
config.app.security.csp = config.app.security.csp.replace(" https: wss:", "");
json(configFile, config);

const cap = native + "capabilities/default.json";
const main = JSON.parse(read(cap));
main.permissions = main.permissions.filter(p => /^(core:default|notification:|allow-(soma-|deadline-|load-local-|save-local-|load-persisted-|save-persisted-|quick-capture-|show-quick-))/.test(p));
json(cap, main);
const mobile = native + "capabilities/ios-native.json";
const ios = JSON.parse(read(mobile));
ios.permissions = ios.permissions.filter(p => p !== "personal-mobile:allow-pick-vault");
json(mobile, ios);

for (const path of [
  "scripts/ios-simulator-archive.sh", "scripts/ios-simulator-smoke.sh",
  "scripts/ios-smoke/project.yml", "scripts/ios-smoke/Tests/CaptureTests.swift",
  "scripts/ios-smoke/WebTests/ProductFlows.swift", "scripts/ios-smoke/web-tests.sh",
  "scripts/prepare-android-deadline.mjs", native + "android/DeadlineAlarmPlugin.kt",
  native + "android/KeyboardInsets.kt",
  native + "src/deadline_alarm.rs", native + "Info.ios.plist", native + "ios/HomeScreenActions.m",
  native + "plugins/tauri-plugin-personal-mobile/ios/Sources/QuickCaptureShortcut.swift",
]) {
  const source = read(path);
  const updated = source.replaceAll("com.yeonsik.note", id)
    .replaceAll("com/yeonsik/note", "com/yeonsik/cotek")
    .replace("<string>COTEK</string>", "<string>COTEK Public</string>");
  if (source === updated) throw new Error("Review platform identifiers in " + path);
  write(path, updated);
}
console.log(dir);
