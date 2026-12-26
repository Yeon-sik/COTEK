import { useState, type FormEvent } from "react";
import type { Profile } from "./model";
import * as native from "./native";

export function validEmail(address: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) && !address.endsWith(".invalid");
}

const failures: Record<string, string> = {
  credentials: "이메일 또는 아이디와 비밀번호를 확인하세요.",
  invitation: "초대 코드가 올바르지 않거나 이미 사용됐습니다. 코드를 확인하거나 새로 받으세요.",
  login_taken: "이미 사용 중인 아이디입니다. 다른 아이디를 입력하세요.",
  email_taken: "이미 다른 계정에서 사용 중인 이메일입니다. 다른 주소를 입력하세요.",
  already_verified: "이미 이메일을 인증했습니다. 다시 로그인해 등록된 이메일을 확인하세요.",
  verification: "인증 코드가 올바르지 않거나 만료됐습니다. 코드를 다시 확인하거나 새로 받으세요.",
  mail_unavailable: "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도하세요.",
  slow_down: "요청이 많습니다. 잠시 후 다시 시도하세요.",
  expired: "세션이 만료됐습니다. 다시 로그인하세요.",
  disabled: "이 앱의 SOMA 연결 설정을 확인하세요.",
  storage: "기기의 저장 공간과 접근 권한을 확인하세요.",
  invalid: "입력한 주소와 아이디, 비밀번호 또는 코드의 형식을 확인하세요.",
};

export function accountError(reason: unknown) {
  return failures[String(reason)] ?? "SOMA 연결을 확인하세요. 가입을 마쳤다면 로그인해 보세요.";
}

export function EmailCode({ busy }: { busy: boolean }) {
  return <label>이메일 인증 코드
    <input name="code" className="soma-field" inputMode="numeric" autoComplete="one-time-code"
      maxLength={6} placeholder="숫자 6자리" required readOnly={busy} />
  </label>;
}

interface Props {
  profile: Profile;
  busy: boolean;
  setBusy(busy: boolean): void;
  onVerified(profile: Profile): void;
}

export function AccountEmail({ profile, busy, setBusy, onVerified }: Props) {
  const [address, setAddress] = useState(profile.email ?? "");
  const [ticket, setTicket] = useState<native.EmailChallenge | null>(null);
  const [error, setError] = useState("");

  if (profile.emailVerified) return <div className="soma-notice" role="status">
    <strong>이메일 인증 완료</strong>
    <p>{profile.email}</p>
  </div>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = address.trim().toLowerCase();
    if (!validEmail(email)) return setError("인증 메일을 받을 수 있는 이메일 주소를 입력하세요.");
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    if (ticket && !/^\d{6}$/.test(code)) return setError("이메일로 받은 숫자 6자리를 입력하세요.");
    setBusy(true);
    setError("");
    try {
      if (ticket) {
        onVerified(await native.confirmLink(profile.nonce, email, ticket.challenge, code));
      } else {
        const receipt = await native.requestLink(profile.nonce, email);
        setAddress(email);
        setTicket(receipt);
      }
    } catch (reason) {
      setError(accountError(reason));
    } finally { setBusy(false); }
  }

  return <form className="flex flex-col gap-3" onSubmit={submit}>
    <div>
      <h3 className="font-semibold">{profile.email ? "이메일 미인증" : "이메일 미등록"}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">
        인증을 마치면 아이디와 이메일 모두 로그인에 사용할 수 있습니다.
      </p>
    </div>
    <label>이메일
      <input name="email" className="soma-field" inputMode="email" autoComplete="email"
        autoCapitalize="none" autoCorrect="off" spellCheck={false} value={address}
        required maxLength={254} readOnly={busy || !!ticket}
        onChange={event => { setAddress(event.target.value); setError(""); }} />
    </label>
    {ticket && <>
      <p className="soma-notice" role="status">메일로 받은 코드를 {Math.ceil(ticket.expiresIn / 60)}분 안에 입력하세요.</p>
      <EmailCode busy={busy} />
    </>}
    {error && <p role="alert" className="soma-error">{error}</p>}
    <button className="soma-primary" type="submit" disabled={busy}>
      {busy ? "연결 중…" : ticket ? "이메일 인증하기" : "인증 코드 받기"}
    </button>
    {ticket && <button type="button" className="soma-link" disabled={busy}
      onClick={() => { setTicket(null); setError(""); }}>이메일 수정 또는 코드 다시 받기</button>}
  </form>;
}
