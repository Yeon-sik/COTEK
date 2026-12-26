import { useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, LogOut } from "lucide-react";
import type { Profile } from "../model";
import type * as native from "../native";
import { normalize, validate } from "./authValidation";
import { expiredCode, receipt, useAuthForm, type Ticket } from "./useAuthForm";
import { SomaAuthField, Submit, VerificationCode } from "./SomaAuthField";
import { SomaAuthLayout } from "./SomaAuthLayout";
import type { AuthTheme } from "./authTheme";

interface Props {
  api: Pick<typeof native, "requestLink" | "confirmLink">;
  theme: AuthTheme;
  profile: Profile;
  onVerified(profile: Profile): void;
  onLogout(all: boolean): Promise<void>;
  onClose(): void;
  onBack?(): void;
  blocked?: boolean;
  children?: ReactNode;
}

export function SomaAccount({
  api, theme, profile, onVerified, onLogout, onClose, onBack, blocked, children,
}: Props) {
  const [address, setAddress] = useState(profile.email ?? "");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const form = useAuthForm();
  const { busy, locked, problem } = form;
  const verified = profile.emailVerified;
  function editAddress() {
    form.reset();
    setTicket(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocked || verified) return;
    const data = new FormData(event.currentTarget);
    const email = ticket?.email ?? normalize(address);
    const issue = ticket && ticket.deadline <= Date.now()
      ? expiredCode : validate(ticket ? "confirmLink" : "link", email, data);
    if (issue) return form.report(issue);
    if (ticket) {
      const code = String(data.get("code") ?? "").trim();
      await form.run("commit", () => api.confirmLink(profile.nonce, email, ticket.challenge, code), updated => {
        if (updated.nonce === profile.nonce && updated.account === profile.account) {
          setTicket(null);
          onVerified(updated);
        }
      });
    } else {
      await form.run("mail", () => api.requestLink(profile.nonce, email), reply => {
        setAddress(email);
        setTicket(receipt(email, reply));
      });
    }
  }
  return <SomaAuthLayout theme={theme} title="계정 관리" description={profile.login}
    step={blocked ? "expired" : verified ? "verified" : ticket ? "confirmLink" : "link"}
    back={ticket && !blocked ? editAddress : onBack} close={onClose} locked={locked}>
    {verified ? <div role="status" className="auth-verified">
      <CheckCircle2 aria-hidden /><strong>이메일 인증 완료</strong>
      {profile.email !== profile.login && <p>{profile.email}</p>}
    </div> : !blocked && <>
      <h3>{profile.email ? "이메일 미인증" : "이메일 미등록"}</h3>
      <p className="auth-description">{ticket ? "이 주소로 보낸 인증 코드를 입력하세요."
        : "인증을 마치면 아이디와 이메일 모두 로그인에 사용할 수 있습니다."}</p>
      <form key={ticket ? "verify" : "request"} className="auth-form" ref={form.form}
        noValidate aria-busy={busy} onSubmit={submit} onInput={form.clear}>
        <SomaAuthField field="email" label="이메일" type="email" autoComplete="email" maxLength={254}
          placeholder="name@example.com" value={address} onChange={e => setAddress(e.target.value)}
          readOnly={busy || !!ticket} problem={problem} />
        {ticket && <VerificationCode ticket={ticket} busy={busy} problem={problem} />}
        <Submit busy={busy} problem={problem} label={ticket ? "이메일 인증하기" : "인증 코드 받기"}
          waiting={ticket ? "인증 중…" : "인증 메일 보내는 중…"} />
      </form>
      {ticket && <button type="button" className="auth-text" disabled={locked}
        onClick={editAddress}>이메일 수정 또는 코드 다시 받기</button>}
    </>}
    <div className="auth-session">
      {children}
      {!blocked && <p>로그인 만료 예정 · {new Date(profile.expires).toLocaleString("ko-KR")}</p>}
      <button className="auth-outline" type="button" onClick={() => void onLogout(false)} disabled={busy}>
        <LogOut aria-hidden />이 기기에서 로그아웃
      </button>
      {!blocked && <button className="auth-text" type="button" onClick={() => void onLogout(true)} disabled={busy}>
        모든 기기에서 로그아웃
      </button>}
      <button type="button" className="auth-quiet" onClick={onClose} disabled={locked}>기기 기록으로 돌아가기</button>
    </div>
  </SomaAuthLayout>;
}
