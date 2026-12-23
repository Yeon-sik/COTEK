export interface PlatformCapabilities {
  isIOS: boolean;
  isAndroid: boolean;
  isAndroidLike: boolean;
  isBrowser: boolean;
  isTauriDesktop: boolean;
  supportsGlobalShortcut: boolean;
  supportsQuickCaptureWindow: boolean;
  supportsTray: boolean;
}

// Tauri 전용 API를 import하기 전 런타임 존재 여부를 먼저 확인한다.
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function devicePlatform(): "android" | "ios" | "desktop" {
  if (typeof window !== "undefined" && "__PERSONAL_OS_TARGET__" in window) {
    const target = window.__PERSONAL_OS_TARGET__;
    return target === "ios" || target === "android" ? target : "desktop";
  }
  if (typeof navigator !== "undefined") {
    if (/android/i.test(navigator.userAgent)) return "android";
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  }
  return "desktop";
}

export function isAndroidLikeRuntime(): boolean {
  return devicePlatform() !== "desktop";
}

// 기능별 지원 여부를 한 곳에서 판정해 web/Android crash를 막는다.
export function getPlatformCapabilities(): PlatformCapabilities {
  const isBrowser = typeof window !== "undefined";
  const isAndroidLike = isAndroidLikeRuntime();
  const isTauriDesktop = isTauriRuntime() && !isAndroidLike;

  return {
    isIOS: isTauriRuntime() && devicePlatform() === "ios",
    isAndroid: isTauriRuntime() && devicePlatform() === "android",
    isAndroidLike,
    isBrowser,
    isTauriDesktop,
    supportsGlobalShortcut: isTauriDesktop,
    supportsQuickCaptureWindow: isTauriDesktop,
    supportsTray: isTauriDesktop,
  };
}
