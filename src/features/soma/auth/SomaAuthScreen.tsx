import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Profile } from "../model";
import type * as native from "../native";
import type { AuthTheme } from "./authTheme";
import { SomaAuthLayout } from "./SomaAuthLayout";
import { NewPasswordFields, SomaAuthField, Submit, VerificationCode } from "./SomaAuthField";
import { normalize, validate } from "./authValidation";
import { expiredCode, receipt, useAuthForm, type Ticket } from "./useAuthForm";

// Until the server answers, and with servers that cannot, only offer invitations.
const inviteOnly: native.SignupOptions = { invite: true, email: false };

type Step = "login" | "email" | "verify" | "invite" | "help";
interface Props {
  theme: AuthTheme;
  api: Pick<typeof native, "login" | "invite" | "options" | "requestCode">;
  notice?: string;
  onSuccess(profile: Profile): void;
  onClose(): void;
}

export function SomaAuthScreen({ theme, api, notice, onSuccess, onClose }: Props) {
  const [step, setStep] = useState<Step>("login");
  const [address, setAddress] = useState("");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [announcement, setAnnouncement] = useState(notice);
  const [signup, setSignup] = useState(inviteOnly);
  const form = useAuthForm();
  const { options } = api;
  const atLogin = step === "login";
  // Ask again on each return to login. A late answer still applies after the
  // signup form has opened, unless a newer question has replaced it.
  const question = useRef(0);
  useEffect(() => {
    if (!atLogin) return;
    const asked = ++question.current;
    options().then(offered => {
      if (asked === question.current) setSignup(offered.email || offered.invite ? offered : inviteOnly);
    }).catch(() => {});
  }, [options, atLogin]);
  useEffect(() => () => { question.current++; }, []);
  const { busy, locked, problem } = form;

  function go(next: Step) {
    if (locked || next === step) return;
    form.reset();
    setAnnouncement("");
    setTicket(null);
    setStep(next);
  }

  if (step === "help") {
    return <SomaAuthLayout theme={theme} step={step} title="로그인 도움말"
      back={() => go("login")} close={onClose} guest>
      <div className="auth-help">
        <h2>어떤 정보로 로그인하나요?</h2>
        <p>이메일로 가입했다면 인증한 주소를 입력하세요. 초대로 가입했다면 아이디를 사용하세요. 계정 관리에서 인증한 이메일로도 로그인할 수 있습니다.</p>
        <h2>인증 메일이 도착하지 않나요?</h2>
        <p>주소와 스팸함을 확인하세요. 처음 요청한 뒤 1분이 지나면 새 코드를 요청할 수 있습니다. 가입한 주소라면 로그인하세요.</p>
        <h2>비밀번호를 잊으셨나요?</h2>
        <p>현재 비밀번호 재설정은 지원하지 않습니다. 기기 기록은 로그인 없이 열 수 있습니다.</p>
      </div>
    </SomaAuthLayout>;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || step === "help") return;
    const data = new FormData(event.currentTarget);
    const id = step === "invite" ? normalize(String(data.get("login") ?? ""))
      : ticket?.email ?? normalize(address);
    const issue = ticket && ticket.deadline <= Date.now() ? expiredCode : validate(step, id, data);
    if (issue) return form.report(issue);
    setAnnouncement("");
    if (step === "email") {
      await form.run("mail", () => api.requestCode(id), result => {
        setAddress(id);
        setTicket(receipt(id, result));
        setStep("verify");
      });
      return;
    }
    const password = String(data.get("password") ?? "");
    if (step === "invite") {
      const invite = normalize(String(data.get("invite") ?? ""));
      const email = normalize(String(data.get("email") ?? ""));
      await form.run("commit", () => api.invite(id, password, invite, email || null), onSuccess);
      return;
    }
    const proof = ticket ? { challenge: ticket.challenge, code: String(data.get("code") ?? "").trim() } : undefined;
    await form.run("commit", () => api.login(id, password, proof), onSuccess);
  }

  const login = step === "login";
  const invite = step === "invite";
  const requesting = step === "email";
  // Keep the open form selectable if the offer changes while it is in use.
  const choice = !login && !ticket && (signup.email || requesting) && (signup.invite || invite);
  const title = login ? "SOMA 로그인" : ticket ? "이메일 인증" : "계정 만들기";
  const description = login ? theme.description
    : invite ? "아이디로 바로 가입하고 이메일은 나중에 인증할 수 있습니다."
    : ticket ? "가입 가능한 주소로 보낸 인증 코드를 입력하고 비밀번호를 설정하세요."
    : "이메일로 받은 인증 코드를 확인하면 계정이 만들어집니다.";
  const label = login ? "로그인" : invite ? "초대로 가입하기" : requesting ? "인증 코드 받기" : "인증하고 가입";
  const waiting = login ? "로그인 중…" : requesting ? "인증 메일 보내는 중…" : "가입 중…";
  return <SomaAuthLayout theme={theme} title={title} description={description} step={step}
    locked={locked} close={onClose} back={login ? undefined : () => go(ticket ? "email" : "login")}
    guest help={login ? () => go("help") : undefined}>
    {announcement && <p role="status" className="auth-feedback">{announcement}</p>}
    {choice && <div role="group" aria-label="가입 방식" className="auth-method">
      <button type="button" aria-pressed={requesting} onClick={() => go("email")} disabled={locked}>이메일로 가입</button>
      <button type="button" aria-pressed={invite} onClick={() => go("invite")} disabled={locked}>초대 코드로 가입</button>
    </div>}
    <form key={step} ref={form.form} className="auth-form" onSubmit={submit}
      noValidate aria-busy={busy} onInput={form.clear}>
      {invite ? <>
        <SomaAuthField field="login" label="아이디" autoComplete="username" placeholder="영문 소문자로 시작하는 4~32자"
          maxLength={32} readOnly={busy} problem={problem} />
        <SomaAuthField field="invite" label="초대 코드" type="password" placeholder="초대 코드 64자리 붙여넣기"
          autoComplete="off" readOnly={busy} problem={problem} />
        <SomaAuthField field="email" label="이메일 (선택)" type="email" autoComplete="email"
          placeholder="name@example.com" required={false} maxLength={254} readOnly={busy} problem={problem} />
      </> : <SomaAuthField field="login" label={login ? "이메일 또는 아이디" : "이메일"}
        autoComplete={login ? "username" : "email"} inputMode="email" type={login ? "text" : "email"}
        placeholder={login ? "이메일 또는 아이디 입력" : "name@example.com"} maxLength={254}
        value={address} onChange={e => setAddress(e.target.value)} readOnly={busy || !!ticket} problem={problem} />}
      {ticket && <VerificationCode ticket={ticket} busy={busy} problem={problem} />}
      {login && <SomaAuthField field="password" type="password" label="비밀번호" placeholder="비밀번호 입력"
        autoComplete="current-password" readOnly={busy} reveal problem={problem} />}
      {(invite || ticket) && <NewPasswordFields busy={busy} problem={problem} />}
      <Submit busy={busy} label={label} waiting={waiting} problem={problem} />
    </form>
    <div className="auth-alternate">
      {login && <span>처음이신가요?</span>}
      {ticket && <button type="button" disabled={locked} onClick={() => go("email")}>이메일 수정 또는 코드 다시 받기</button>}
      <button type="button" disabled={locked} onClick={() => go(!login ? "login" : signup.email ? "email" : "invite")}>
        {login ? "계정 만들기" : "이미 계정이 있어요"}
      </button>
    </div>
  </SomaAuthLayout>;
}
