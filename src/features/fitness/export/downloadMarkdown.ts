import { getPlatformCapabilities } from "@personal-os/platform/capabilities";

export async function downloadMarkdown(fileName: string, markdown: string): Promise<void> {
  if (getPlatformCapabilities().isIOS) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("plugin:personal-mobile|share_markdown", { fileName, markdown });
    return;
  }
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
