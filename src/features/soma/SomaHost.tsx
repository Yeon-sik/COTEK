import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, Cloud, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { editionName } from "../../app/edition";
import { SomaAccess } from "./access";
import type { Profile } from "./model";
import * as native from "./native";
import { WorkspaceSync } from "./sync";
import { WorkspacePanel } from "./WorkspacePanel";
import "./soma.css";

export function SomaHost({ children }: { children: ReactNode }) {
  if (import.meta.env.COTEK_SOMA_CLOUD !== true || !isTauri()) return <>{children}</>;
  return <ConnectedHost>{children}</ConnectedHost>;
}

function ConnectedHost({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sync, setSync] = useState<WorkspaceSync | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const show = useCallback(() => setOpen(true), []);
  useEffect(() => {
    let alive = true;
    native.profile().then(p => { if (alive) setCurrent(p); })
      .catch(() => { if (alive) setMessage("이 빌드에서 SOMA를 초기화할 수 없습니다."); })
      .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!current) return;
    const instance = new WorkspaceSync(current.account, native.transport(current.nonce));
    setSync(instance);
    void instance.start();
    return () => instance.stop();
  }, [current]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal !== "function") {
      element.toggleAttribute("open", open);
    } else if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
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
  return <SomaAccess.Provider value={{ login: current?.login, open: show }}>
    {children}
    <dialog ref={dialog} className="soma-dialog" aria-label="SOMA 계정 공간"
      onCancel={e => { e.preventDefault(); if (!busy) setOpen(false); }}>
      <section className="soma-frame">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-neutral-800">
          <button type="button" className="soma-link" onClick={() => setOpen(false)} disabled={busy}>
            <ArrowLeft size={17} aria-hidden /> 기기 기록
          </button>
          <div className="flex min-w-0 items-center gap-1.5 text-right text-xs font-semibold">
            <Cloud className="shrink-0 text-teal-700 dark:text-teal-300" size={17} aria-hidden />
            <span className="truncate">{current ? current.login : editionName} · SOMA</span>
          </div>
        </header>
        {!ready || (current && !sync) ? <p className="p-6" role="status">계정을 확인하고 있습니다.</p>
          : current && sync ? <WorkspacePanel key={current.nonce} profile={current} sync={sync} onLogout={end} />
          : open ? <Login busy={busy} message={message} setBusy={setBusy} onSuccess={p => {
            setMessage(""); setCurrent(p);
          }} /> : null}
      </section>
    </dialog>
  </SomaAccess.Provider>;
}

const failures: Record<string, string> = {
  credentials: "아이디나 비밀번호를 확인하세요.",
  enrollment: "초대 코드가 만료되었거나 이미 사용 중인 아이디입니다. 가입을 마쳤다면 로그인하세요.",
  slow_down: "요청이 많습니다. 잠시 후 다시 시도하세요.",
  disabled: "이 앱의 SOMA 연결 설정을 확인하세요.",
  storage: "기기의 저장 공간과 접근 권한을 확인하세요.",
  invalid: "아이디, 비밀번호와 초대 코드 형식을 확인하세요.",
};

function Login({ onSuccess, busy, message, setBusy }: {
  onSuccess: (p: Profile) => void; busy: boolean; message: string; setBusy: (busy: boolean) => void;
}) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const id = String(data.get("login")).trim().toLowerCase();
    const password = String(data.get("password"));
    if (!/^[a-z][a-z0-9_-]{3,31}$/.test(id)) return setError("영문으로 시작하는 4~32자 아이디를 입력하세요.");
    if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) {
      return setError("비밀번호는 12자 이상, UTF-8 기준 72바이트 이하여야 합니다.");
    }
    if (register && password !== data.get("confirm")) return setError("비밀번호 확인이 일치하지 않습니다.");
    setError("");
    setBusy(true);
    try {
      onSuccess(await native.login(id, password, register ? String(data.get("code")) : undefined));
    } catch (e) {
      setError(failures[String(e)] ?? "SOMA에 연결할 수 없습니다. 네트워크를 확인하고 다시 시도하세요.");
    } finally { setBusy(false); }
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <form className="mx-auto flex w-full max-w-sm flex-col gap-4 px-5 py-6" onSubmit={submit}>
      <div>
        <h1 className="text-xl font-bold">{register ? "SOMA 계정 만들기" : "SOMA 로그인"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
          같은 아이디로 Public과 개인용에서 메모, 일정, 할 일을 동기화합니다. 기존 기기 기록은 옮겨지지 않습니다.
        </p>
      </div>
      {message && <p role="status" className="soma-notice">{message}</p>}
      <label>아이디
        <input className="soma-field" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username"
          name="login" placeholder="영문으로 시작하는 4~32자" maxLength={32} required />
        {register && <small>영문 소문자, 숫자, 하이픈, 밑줄만 사용할 수 있습니다.</small>}
      </label>
      <label>비밀번호
        <input className="soma-field" type="password" name="password" required
          autoComplete={register ? "new-password" : "current-password"} placeholder="12자 이상" />
      </label>
      {register && <>
        <label>비밀번호 확인<input className="soma-field" type="password" name="confirm" autoComplete="new-password" required /></label>
        <label>일회용 초대 코드<input className="soma-field" type="password" name="code" autoComplete="off" required /></label>
        <p className="soma-notice">초대받은 사람만 가입할 수 있습니다. 현재 비밀번호 자동 복구를 지원하지 않으므로 안전한 곳에 보관하세요.</p>
      </>}
      {error && <p role="alert" className="soma-error">{error}</p>}
      <button type="submit" className="soma-primary" disabled={busy}>
        <LockKeyhole size={16} aria-hidden />{busy ? "연결 중…" : register ? "계정 만들고 로그인" : "로그인"}
      </button>
      <button type="button" className="soma-link" disabled={busy} onClick={() => { setRegister(!register); setError(""); }}>
        {register ? "이미 계정이 있어요" : "초대 코드로 계정 만들기"}
      </button>
    </form>
  </div>;
}
