import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, Cloud, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { editionName } from "../../app/edition";
import { SomaAccess } from "./access";
import { accountError, EmailCode, validEmail } from "./AccountEmail";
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
  const account = current?.account;
  const nonce = current?.nonce;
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
    if (!account || !nonce) return;
    const instance = new WorkspaceSync(account, native.transport(nonce));
    setSync(instance);
    void instance.start();
    return () => instance.stop();
  }, [account, nonce]);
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
          : current && sync ? <WorkspacePanel key={current.nonce} profile={current} sync={sync} onLogout={end}
            onVerified={updated => setCurrent(active => active?.nonce === updated.nonce ? updated : active)} />
          : open ? <Login busy={busy} message={message} setBusy={setBusy} onSuccess={p => {
            setMessage(""); setCurrent(p);
          }} /> : null}
      </section>
    </dialog>
  </SomaAccess.Provider>;
}

type LoginMode = "login" | "email" | "invite";
const loginId = /^[a-z][a-z0-9_-]{3,31}$/;

function Login({ onSuccess, busy, message, setBusy }: {
  onSuccess: (p: Profile) => void; busy: boolean; message: string; setBusy: (busy: boolean) => void;
}) {
  const [mode, setMode] = useState<LoginMode>("login");
  const [address, setAddress] = useState("");
  const [ticket, setTicket] = useState<native.EmailChallenge | null>(null);
  const [error, setError] = useState("");
  const register = mode !== "login";
  const requesting = mode === "email" && !ticket;

  function switchForm(next: LoginMode) {
    if (next === mode && !ticket) return;
    setMode(next);
    setTicket(null);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const id = (mode === "invite" ? String(data.get("login") ?? "") : address).trim().toLowerCase();
    const invite = String(data.get("invite") ?? "").trim().toLowerCase();
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    if (mode === "invite") {
      if (!loginId.test(id)) return setError("아이디는 영문자로 시작하고 영문, 숫자, 밑줄, 하이픈으로 4~32자까지 입력하세요.");
      if (!/^[a-f0-9]{64}$/.test(invite)) return setError("초대 코드 64자리를 모두 입력하세요.");
      if (email && !validEmail(email)) return setError("이메일 주소를 확인하거나 비워 두세요.");
    } else if (!validEmail(id) && (register || !loginId.test(id))) {
      return setError(register ? "인증 메일을 받을 수 있는 이메일 주소를 입력하세요." : "이메일 또는 아이디를 확인하세요.");
    }
    const password = String(data.get("password") ?? "");
    const code = String(data.get("code") ?? "").trim();
    if (!requesting) {
      if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) {
        return setError("비밀번호는 12자 이상, UTF-8 기준 72바이트 이하여야 합니다.");
      }
      if (register && data.get("confirm") !== password) return setError("비밀번호 확인이 일치하지 않습니다.");
      if (ticket && !/^\d{6}$/.test(code)) return setError("이메일로 받은 숫자 6자리를 입력하세요.");
    }
    setError("");
    setBusy(true);
    try {
      if (mode === "invite") {
        onSuccess(await native.invite(id, password, invite, email || null));
      } else if (requesting) {
        const receipt = await native.requestCode(id);
        setAddress(id);
        setTicket(receipt);
      } else {
        onSuccess(await native.login(id, password, ticket ? { challenge: ticket.challenge, code } : undefined));
      }
    } catch (e) {
      setError(accountError(e));
    } finally { setBusy(false); }
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <form key={ticket ? "verify" : mode}
      className="mx-auto flex w-full max-w-sm flex-col gap-4 px-5 py-6" onSubmit={submit}>
      <div>
        <h1 className="text-xl font-bold">{register ? "SOMA 계정 만들기" : "SOMA 로그인"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
          {mode === "invite" ? "아이디로 바로 가입합니다. 이메일은 가입 후 계정 관리에서 인증할 수 있습니다."
            : requesting ? "이메일로 인증 코드를 받아 가입하세요."
            : ticket ? "메일의 인증 코드와 새 비밀번호를 입력하세요."
            : "같은 계정으로 Public과 개인용의 메모, 일정, 할 일을 동기화합니다."}
        </p>
      </div>
      {!register && message && <p role="status" className="soma-notice">{message}</p>}
      {register && !ticket && <div role="group" aria-label="가입 방식" className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} aria-pressed={mode === "email"} onClick={() => switchForm("email")}
          className={mode === "email" ? "soma-primary" : "soma-secondary"}>이메일로 가입</button>
        <button type="button" disabled={busy} aria-pressed={mode === "invite"} onClick={() => switchForm("invite")}
          className={mode === "invite" ? "soma-primary" : "soma-secondary"}>초대 코드로 가입</button>
      </div>}
      {mode === "invite" ? <>
        <label>아이디
          <input className="soma-field" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            autoComplete="username" name="login" required readOnly={busy} maxLength={32} />
          <small>영문자로 시작하는 4~32자 · 영문, 숫자, 밑줄, 하이픈</small>
        </label>
        <label>초대 코드
          <input className="soma-field" type="password" name="invite" autoComplete="off"
            required placeholder="64자리 코드 붙여넣기" readOnly={busy} />
        </label>
        <label>이메일 (선택)
          <input className="soma-field" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            autoComplete="email" name="email" maxLength={254} readOnly={busy} />
        </label>
      </> : <label>{register ? "이메일" : "이메일 또는 아이디"}
        <input className="soma-field" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          inputMode="email" autoComplete={register ? "email" : "username"} name="login"
          value={address} maxLength={254} required readOnly={busy || !!ticket}
          onChange={event => { setAddress(event.target.value); setError(""); }} />
      </label>}
      {ticket && <>
        <p className="soma-notice" role="status">
          가입 가능한 주소로 인증 코드를 보냈습니다. {Math.ceil(ticket.expiresIn / 60)}분 안에 입력하세요.
          이미 가입했다면 로그인하세요.
        </p>
        <EmailCode busy={busy} />
      </>}
      {!requesting && <label>비밀번호
        <input className="soma-field" type="password" name="password" required readOnly={busy}
          autoComplete={register ? "new-password" : "current-password"} placeholder="12자 이상" />
      </label>}
      {register && !requesting && <>
        <label>비밀번호 확인<input className="soma-field" type="password" name="confirm"
          autoComplete="new-password" readOnly={busy} required /></label>
        <p className="text-xs text-slate-600 dark:text-neutral-400">비밀번호 자동 복구는 아직 지원하지 않습니다.</p>
      </>}
      {error && <p role="alert" className="soma-error">{error}</p>}
      <button type="submit" className="soma-primary" disabled={busy}>
        <LockKeyhole size={16} aria-hidden />
        {busy ? "연결 중…" : mode === "invite" ? "초대로 가입하기" : requesting ? "인증 코드 받기" : ticket ? "인증하고 가입" : "로그인"}
      </button>
      {ticket && <button type="button" className="soma-link" disabled={busy} onClick={() => switchForm("email")}>
        이메일 수정 또는 코드 다시 받기
      </button>}
      <button type="button" className="soma-link" disabled={busy} onClick={() => switchForm(register ? "login" : "email")}>
        {register ? "이미 계정이 있어요" : "계정 만들기"}
      </button>
    </form>
  </div>;
}
