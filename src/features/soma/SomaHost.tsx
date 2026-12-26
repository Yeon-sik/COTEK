import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, Cloud } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { editionName, somaCloudEnabled } from "../../app/edition";
import { SomaAccess } from "./access";
import { SomaAuthScreen } from "./auth/SomaAuthScreen";
import { SomaAuthLayout } from "./auth/SomaAuthLayout";
import { cotekTheme, type AuthTheme } from "./auth/authTheme";
import type { Profile } from "./model";
import * as native from "./native";
import { WorkspaceSync } from "./sync";
import { WorkspacePanel } from "./WorkspacePanel";
import "./soma.css";

export function SomaHost({ children }: { children: ReactNode }) {
  if (!somaCloudEnabled || !isTauri()) return <>{children}</>;
  return <ConnectedHost>{children}</ConnectedHost>;
}

const editionTheme = { ...cotekTheme, appName: editionName };

export function ConnectedHost({ children, theme = editionTheme }: { children: ReactNode; theme?: AuthTheme }) {
  const [current, setCurrent] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sync, setSync] = useState<WorkspaceSync | null>(null);
  const account = current?.account;
  const nonce = current?.nonce;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const show = useCallback(() => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      trigger.current = document.activeElement;
    }
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    let alive = true;
    native.profile().then(p => { if (alive) setCurrent(p); })
      .catch(() => { if (alive) setMessage("이 빌드에서 SOMA를 초기화할 수 없습니다."); })
      .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!account || !nonce) return;
    const instance = new WorkspaceSync(account, native.transport(nonce));
    setSync(instance);
    void instance.start();
    return () => instance.stop();
  }, [account, nonce]);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal !== "function") {
      element.toggleAttribute("open", open);
    } else if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
    if (!open) {
      const previous = trigger.current;
      const launcher = document.querySelector<HTMLElement>("[data-soma-open]");
      (previous?.isConnected && previous !== document.body ? previous : launcher)?.focus();
    } else {
      const entry = element.querySelector<HTMLElement>("[name=login]");
      if (window.matchMedia?.("(pointer: fine)").matches) entry?.focus({ preventScroll: true });
    }
  }, [open]);
  useEffect(() => {
    if (!sync) return;
    const refresh = () => {
      if (document.visibilityState !== "hidden" && (open || sync.snapshot().data.pending.length)) {
        void sync.sync();
      }
    };
    const timer = window.setInterval(refresh, 25000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    if (open && sync.snapshot().phase === "ready") refresh();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [sync, open]);

  function goBack() {
    if (busy) return;
    const back = dialog.current?.querySelector<HTMLButtonElement>("[data-auth-back], [data-auth-close]");
    if (back) back.click();
    else close();
  }

  async function end(all: boolean) {
    if (!current || busy) return;
    setBusy(true);
    sync?.stop();
    setSync(null);
    try {
      await native.logout(current.nonce, all);
      setMessage(all ? "모든 기기에서 로그아웃했습니다." : "이 기기에서 로그아웃했습니다.");
    } catch {
      setMessage("이 기기의 로그인은 지웠습니다. 서버 철회를 확인하지 못했습니다. 다시 로그인해 전체 로그아웃을 실행하세요.");
    } finally {
      setCurrent(null);
      setBusy(false);
    }
  }
  const workspace = current && sync ? sync : null;
  useLayoutEffect(() => {
    if (open && workspace) {
      dialog.current?.querySelector<HTMLButtonElement>(".soma-workspace-header button")?.focus();
    }
  }, [open, workspace]);
  return <SomaAccess.Provider value={{ login: current?.login, open: show }}>
    {children}
    <dialog ref={dialog} className={workspace ? "soma-dialog" : "soma-dialog soma-auth-dialog"}
      aria-label="SOMA 계정 공간"
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) goBack();
      }}
      onCancel={event => {
        event.preventDefault();
        goBack();
      }}
      onClose={event => {
        // Some WebViews force-close on repeated, non-cancelable back events.
        // Keep the modal visible if we only changed steps or are committing.
        if (open && !event.currentTarget.open) event.currentTarget.showModal();
      }}>
      <section className="soma-frame">
        {current && workspace ? <>
          <header className="soma-workspace-header flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-neutral-800">
            <button type="button" className="soma-link" onClick={close}>
              <ArrowLeft size={17} aria-hidden /> 기기 기록
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-right text-xs font-semibold">
              <Cloud className="shrink-0 text-teal-700 dark:text-teal-300" size={17} aria-hidden />
              <span className="truncate">{current.login} · SOMA</span>
            </div>
          </header>
          <WorkspacePanel key={current.nonce} profile={current} sync={workspace} onLogout={end}
            theme={theme} active={open} onClose={close}
            onVerified={updated => setCurrent(active => active?.nonce === updated.nonce ? updated : active)} />
        </> : open && (!ready || current || busy) ?
          <SomaAuthLayout theme={theme} step="checking" close={close} locked={busy}
            title={busy ? "로그아웃 중" : "SOMA 계정"}>
            <p role="status">{busy ? "로그아웃하고 있습니다." : "계정을 확인하고 있습니다."}</p>
          </SomaAuthLayout>
          : open ? <SomaAuthScreen theme={theme} api={native} notice={message} onClose={close}
            onSuccess={profile => { setMessage(""); setCurrent(profile); }} /> : null}
      </section>
    </dialog>
  </SomaAccess.Provider>;
}
