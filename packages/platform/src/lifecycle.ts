/** A WebView can resume without receiving a new network-online event. */
export function onAppResume(resume: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const page = typeof document === "undefined" ? undefined : document;
  let background = page?.visibilityState === "hidden";
  const suspend = () => { background = true; };
  const activate = () => {
    if (!background || page?.visibilityState === "hidden") return;
    background = false;
    resume();
  };
  const visibility = () => page?.visibilityState === "hidden" ? suspend() : activate();
  const show = (event: PageTransitionEvent) => { if (event.persisted) activate(); };
  page?.addEventListener?.("visibilitychange", visibility);
  window.addEventListener("blur", suspend);
  window.addEventListener("focus", activate);
  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", show);
  return () => {
    page?.removeEventListener?.("visibilitychange", visibility);
    window.removeEventListener("blur", suspend);
    window.removeEventListener("focus", activate);
    window.removeEventListener("pagehide", suspend);
    window.removeEventListener("pageshow", show);
  };
}
