import { fileURLToPath } from "node:url";
import { basename } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import base from "./src-tauri/tauri.conf.json";
import android from "./src-tauri/tauri.android.conf.json";
import ios from "./src-tauri/tauri.ios.conf.json";
import windows from "./src-tauri/tauri.windows.conf.json";

const nativeBuilds: Record<string, { devUrl?: string; frontendDist: string }> = {
  android: android.build,
  ios: ios.build,
  windows: windows.build,
};
const build = nativeBuilds[process.env.TAURI_ENV_PLATFORM ?? ""] ?? base.build;
const configDirectory = new URL("./src-tauri/", import.meta.url);
const frontendDist = fileURLToPath(new URL(build.frontendDist, configDirectory));

export default defineConfig({
  plugins: [react()],
  // Only the isolated public project has this bundle identifier.
  envDir: base.identifier === "com.yeonsik.cotek" ? false : undefined,
  resolve: {
    alias: base.identifier === "com.yeonsik.cotek" ? [{
      find: /^\.\/syncClientFactory$/,
      replacement: fileURLToPath(new URL("./packages/data/src/sync/publicClientFactory.ts", import.meta.url)),
    }] : [],
  },
  define: {
    "import.meta.env.COTEK_PUBLIC": JSON.stringify(base.identifier === "com.yeonsik.cotek"),
    "import.meta.env.COTEK_SOMA_LOCAL": JSON.stringify(process.env.COTEK_SOMA_LOCAL === "1"),
    // The frontend knows availability only. The endpoint is fixed in Rust.
    "import.meta.env.COTEK_SOMA_CLOUD": JSON.stringify(Boolean(process.env.COTEK_SOMA_PROJECT_REF)),
  },
  cacheDir: `node_modules/.vite/${basename(frontendDist)}`,
  clearScreen: false,
  server: {
    host: process.env.TAURI_DEV_HOST || "127.0.0.1",
    port: Number(new URL(build.devUrl ?? base.build.devUrl).port),
    strictPort: true,
  },
  build: {
    outDir: frontendDist,
    target: "es2020",
  },
});
