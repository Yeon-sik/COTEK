import { useEffect, useRef, useState, type FormEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { editionName, isPersonal, somaLocalEnabled } from "../../app/edition";
import { useSoma } from "../../features/soma/access";

interface Profile {
  soma_user_id: string;
  display_name: string;
}

const field = "min-h-11 min-w-0 rounded border border-slate-300 bg-transparent px-3 text-sm dark:border-neutral-700";
const button = "min-h-11 rounded bg-teal-800 px-3 text-sm font-semibold text-white disabled:opacity-50";

export function SomaAccountSection() {
  const soma = useSoma();
  if (soma) return (
    <section className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-neutral-800">
      <h2 className="font-semibold">{editionName} · SOMA 계정</h2>
      <p className="text-xs leading-5 text-slate-600 dark:text-neutral-400">
        두 에디션에서 같은 아이디로 로그인하면 SOMA 공간의 메모, 일정, 할 일을 함께 씁니다.
        기기 기록과 기존 동기화 계정은 그대로 유지됩니다.
      </p>
      <button type="button" className={button} onClick={soma.open}>
        {soma.login ? soma.login + " · SOMA 공간 열기" : "SOMA 로그인 또는 계정 만들기"}
      </button>
    </section>
  );
  return (
    <section className="space-y-2 rounded-md border border-slate-200 p-3 text-sm dark:border-neutral-800">
      <h2 className="font-semibold">{editionName} · SOMA ID</h2>
      <p className="text-xs leading-5 text-slate-600 dark:text-neutral-400">
        {isPersonal
          ? "기존 동기화 계정과 데이터는 그대로 유지됩니다. SOMA ID와 자동으로 합쳐지지 않습니다."
          : "메모, 일정, 할 일은 이 기기에 저장됩니다. SOMA 로그인 후에도 자동 전송되지 않습니다."}
      </p>
      {somaLocalEnabled && isTauri()
        ? <LocalAccount />
        : <p className="text-xs">이 빌드에서는 SOMA 로그인을 사용할 수 없습니다.</p>}
    </section>
  );
}

function LocalAccount() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  async function run(command: "soma_login" | "soma_profile" | "soma_sign_out", args?: Record<string, string | null>) {
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await invoke<Profile | null>(command, args);
      if (id !== request.current) return;
      setProfile(result ?? null);
      setSignup(false);
    } catch (reason) {
      if (id !== request.current) return;
      setProfile(null);
      setError(typeof reason === "string" ? reason : "SOMA 연결을 확인하세요.");
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    void run("soma_profile");
    return () => { request.current++; };
  }, []);

  useEffect(() => {
    if (!profile || busy) return;
    const timer = window.setTimeout(() => void run("soma_profile"), 60_000);
    return () => window.clearTimeout(timer);
  }, [profile, busy]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    form.reset();
    void run("soma_login", {
      email: String(data.get("email")).trim(),
      password: String(data.get("password")),
      displayName: signup ? String(data.get("name")).trim() : null,
    });
  }

  return (
    <div className="space-y-2" aria-busy={busy}>
      <p className="text-xs leading-5">개발 서버 전용 · TERON과 LATO에서 쓰는 @example.test 테스트 계정만 사용하세요. 세션은 15분 후 또는 앱을 종료하면 끝납니다.</p>
      {profile ? (
        <>
          <p className="break-words font-medium">{profile.display_name}</p>
          <p className="select-text break-all font-mono text-xs">{profile.soma_user_id}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => void run("soma_profile")}>계정 확인</button>
            <button type="button" className={field} disabled={busy} onClick={() => void run("soma_sign_out")}>SOMA 로그아웃</button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="grid gap-2" autoComplete="off">
          {signup && <input className={field} name="name" maxLength={40} required aria-label="표시 이름" placeholder="표시 이름" />}
          <input className={field} name="email" type="email" pattern=".+@example\.test" required aria-label="SOMA 이메일" placeholder="name@example.test" autoCapitalize="none" />
          <input className={field} name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72} aria-label="SOMA 비밀번호" placeholder="테스트 비밀번호 12자 이상" />
          <div className="flex flex-wrap gap-2">
            <button className={button} disabled={busy} type="submit">{signup ? "테스트 계정 만들기" : "SOMA 로그인"}</button>
            <button type="button" className={field} disabled={busy} onClick={() => { setSignup(!signup); setError(""); }}>
              {signup ? "로그인으로 돌아가기" : "계정 만들기"}
            </button>
          </div>
        </form>
      )}
      {busy && <p role="status" className="text-xs">계정 확인 중…</p>}
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}
