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

export function ConnectedHost({ children }: { children: ReactNode }) {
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
  credentials: "이메일 또는 기존 아이디와 비밀번호를 확인하세요.",
  verification: "인증 코드가 올바르지 않거나 만료됐습니다. 코드를 다시 확인하거나 새로 받으세요.",
  mail_unavailable: "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도하세요.",
  slow_down: "요청이 많습니다. 잠시 후 다시 시도하세요.",
  disabled: "이 앱의 SOMA 연결 설정을 확인하세요.",
  storage: "기기의 저장 공간과 접근 권한을 확인하세요.",
  invalid: "이메일, 비밀번호와 인증 코드 형식을 확인하세요.",
};

function Login({ onSuccess, busy, message, setBusy }: {
  onSuccess: (p: Profile) => void; busy: boolean; message: string; setBusy: (busy: boolean) => void;
}) {
  const [register, setRegister] = useState(false);
  const [address, setAddress] = useState("");
  const [ticket, setTicket] = useState<native.EmailChallenge | null>(null);
  const [error, setError] = useState("");
  const requesting = register && !ticket;

  function switchForm(signUp: boolean) {
    setRegister(signUp);
    setTicket(null);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const id = address.trim().toLowerCase();
    const legacy = !register && /^[a-z][a-z0-9_-]{3,31}$/.test(id);
    if (!legacy && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id) || id.endsWith(".invalid"))) {
      return setError("인증 메일을 받을 수 있는 이메일 주소를 입력하세요.");
    }
    const password = String(data.get("password") ?? "");
    const code = String(data.get("code") ?? "").trim();
    if (!requesting) {
      if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) {
        return setError("비밀번호는 12자 이상, UTF-8 기준 72바이트 이하여야 합니다.");
      }
      if (ticket && data.get("confirm") !== password) return setError("비밀번호 확인이 일치하지 않습니다.");
      if (ticket && !/^\d{6}$/.test(code)) return setError("이메일로 받은 숫자 6자리를 입력하세요.");
    }
    setError("");
    setBusy(true);
    try {
      if (requesting) {
        const receipt = await native.requestCode(id);
        setAddress(id);
        setTicket(receipt);
      } else {
        onSuccess(await native.login(id, password, ticket ? { challenge: ticket.challenge, code } : undefined));
      }
    } catch (e) {
      setError(failures[String(e)] ?? "SOMA 연결을 확인하세요. 가입을 마쳤다면 로그인해 보세요.");
    } finally { setBusy(false); }
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <form key={ticket ? "verify" : register ? "request" : "login"}
      className="mx-auto flex w-full max-w-sm flex-col gap-4 px-5 py-6" onSubmit={submit}>
      <div>
        <h1 className="text-xl font-bold">{register ? "SOMA 계정 만들기" : "SOMA 로그인"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
          {requesting ? "이메일로 인증 코드를 받아 가입하세요."
            : ticket ? "메일의 인증 코드와 새 비밀번호를 입력하세요."
            : "같은 계정으로 Public과 개인용의 메모, 일정, 할 일을 동기화합니다."}
        </p>
      </div>
      {!register && message && <p role="status" className="soma-notice">{message}</p>}
      <label>{register ? "이메일" : "이메일 또는 기존 아이디"}
        <input className="soma-field" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          inputMode="email" autoComplete={register ? "email" : "username"} name="login"
          value={address} maxLength={254} required readOnly={busy || !!ticket}
          onChange={event => { setAddress(event.target.value); setError(""); }} />
      </label>
      {ticket && <>
        <p className="soma-notice" role="status">
          가입 가능한 주소로 인증 코드를 보냈습니다. {Math.ceil(ticket.expiresIn / 60)}분 안에 입력하세요.
          이미 가입했다면 로그인하세요.
        </p>
        <label>이메일 인증 코드
          <input name="code" className="soma-field" inputMode="numeric" autoComplete="one-time-code"
            maxLength={6} placeholder="숫자 6자리" required readOnly={busy} />
        </label>
      </>}
      {!requesting && <label>비밀번호
        <input className="soma-field" type="password" name="password" required readOnly={busy}
          autoComplete={register ? "new-password" : "current-password"} placeholder="12자 이상" />
      </label>}
      {ticket && <>
        <label>비밀번호 확인<input className="soma-field" type="password" name="confirm"
          autoComplete="new-password" readOnly={busy} required /></label>
        <p className="text-xs text-slate-600 dark:text-neutral-400">비밀번호 자동 복구는 아직 지원하지 않습니다.</p>
      </>}
      {error && <p role="alert" className="soma-error">{error}</p>}
      <button type="submit" className="soma-primary" disabled={busy}>
        <LockKeyhole size={16} aria-hidden />
        {busy ? "연결 중…" : requesting ? "인증 코드 받기" : ticket ? "인증하고 가입" : "로그인"}
      </button>
      {ticket && <button type="button" className="soma-link" disabled={busy} onClick={() => switchForm(true)}>
        이메일 수정 또는 코드 다시 받기
      </button>}
      <button type="button" className="soma-link" disabled={busy} onClick={() => switchForm(!register)}>
        {register ? "이미 계정이 있어요" : "계정 만들기"}
      </button>
    </form>
  </div>;
}
