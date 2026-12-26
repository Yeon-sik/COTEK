import {
  DEFAULT_QUICK_CAPTURE_SHORTCUT,
  getGlobalShortcutRegistrationState,
} from "@personal-os/platform/desktop/shortcuts";
import { getPlatformCapabilities } from "@personal-os/platform/capabilities";

export const QUICK_CAPTURE_OPEN_EVENT = "quick-capture:open";

export interface DesktopQuickCaptureShortcutStatus {
  registered: boolean;
  shortcut: string;
  supported: boolean;
  error: string | null;
}

export interface DesktopQuickCaptureOpenResult {
  opened: boolean;
  supported: boolean;
  error: string | null;
}

export type UnlistenQuickCapture = () => void;
export type NativeEntryAction = "quick-capture" | "today-records";

let iosEntryHandler: ((action: NativeEntryAction) => void) | null = null;
let iosReads = Promise.resolve();
const undeliveredEntries: NativeEntryAction[] = [];

function readIOSEntries() {
  iosReads = iosReads.then(async () => {
    if (!iosEntryHandler) return;
    const { invoke } = await import("@tauri-apps/api/core");
    const actions = await invoke<NativeEntryAction[]>("plugin:personal-mobile|take_quick_capture");
    undeliveredEntries.push(...actions);
    // A Strict Mode remount can replace the consumer while this request crosses the bridge.
    const handler = iosEntryHandler;
    if (handler) {
      for (const action of undeliveredEntries.splice(0)) handler(action);
    }
  }).catch((error) => { console.error("iOS 앱 진입 동작을 읽지 못했습니다.", error); });
}

function unsupportedShortcutStatus(): DesktopQuickCaptureShortcutStatus {
  return {
    registered: false,
    shortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
    supported: false,
    error: null,
  };
}

// Rust command는 Tauri 런타임에서만 동적으로 import한다.
export async function getDesktopQuickCaptureShortcutStatus(): Promise<DesktopQuickCaptureShortcutStatus> {
  if (!getPlatformCapabilities().isTauriDesktop) {
    return unsupportedShortcutStatus();
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const status = await invoke<DesktopQuickCaptureShortcutStatus>(
      "quick_capture_shortcut_status",
    );
    const pluginStatus = await getGlobalShortcutRegistrationState(
      status.shortcut,
    );

    return {
      ...status,
      registered: status.registered || pluginStatus.registered,
      error: status.error ?? pluginStatus.error,
    };
  } catch (caughtError) {
    return {
      registered: false,
      shortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
      supported: true,
      error:
        caughtError instanceof Error
          ? caughtError.message
          : "Quick Capture 단축키 상태를 확인하지 못했습니다.",
    };
  }
}

// tray 메뉴나 desktop 단축키와 같은 native 진입점을 앱 내부 overlay로 연결한다.
export async function openDesktopQuickCapture(): Promise<DesktopQuickCaptureOpenResult> {
  if (!getPlatformCapabilities().isTauriDesktop) {
    return {
      opened: false,
      supported: false,
      error: null,
    };
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("show_quick_capture");

    return {
      opened: true,
      supported: true,
      error: null,
    };
  } catch (caughtError) {
    return {
      opened: false,
      supported: true,
      error:
        caughtError instanceof Error
          ? caughtError.message
          : "Quick Capture를 열지 못했습니다.",
    };
  }
}

// Tauri event listener도 desktop guard 뒤에서만 붙인다.
export async function listenForDesktopQuickCaptureOpen(
  handler: (action: NativeEntryAction) => void,
): Promise<UnlistenQuickCapture> {
  if (getPlatformCapabilities().isIOS) {
    iosEntryHandler = handler;
    window.addEventListener("personal-os-quick-capture", readIOSEntries);
    document.addEventListener("visibilitychange", readIOSEntries);
    readIOSEntries();
    return () => {
      if (iosEntryHandler !== handler) return;
      iosEntryHandler = null;
      window.removeEventListener("personal-os-quick-capture", readIOSEntries);
      document.removeEventListener("visibilitychange", readIOSEntries);
    };
  }
  if (!getPlatformCapabilities().isTauriDesktop) {
    return () => undefined;
  }

  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen(QUICK_CAPTURE_OPEN_EVENT, () => handler("quick-capture"));
  } catch {
    return () => undefined;
  }
}
