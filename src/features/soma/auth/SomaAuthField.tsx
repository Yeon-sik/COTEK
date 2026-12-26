import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useEffect, useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import type { Field, Problem } from "./authValidation";
import type { Ticket } from "./useAuthForm";
import { expiredCode } from "./useAuthForm";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "id"> {
  field: Field;
  label: string;
  hint?: string;
  problem?: Problem | null;
  reveal?: boolean;
  trailing?: ReactNode;
}

export function SomaAuthField({ field, label, hint, problem, reveal, type = "text", trailing, ...input }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const error = problem?.field === field ? problem.message : "";
  const Icon = visible ? EyeOff : Eye;
  return <div className="auth-field">
    <label htmlFor={id}>{label}</label>
    <div className="auth-control">
      <input type={visible ? "text" : type} name={field} id={id} required autoCapitalize="none"
        spellCheck={false} autoCorrect="off" aria-invalid={!!error}
        aria-describedby={error || hint ? id + "-detail" : undefined} {...input} />
      {trailing}
      {reveal && <button type="button" className="auth-icon" aria-label={label + " 표시"}
        disabled={input.readOnly} aria-pressed={visible} aria-controls={id}
        title={visible ? "비밀번호 숨기기" : "비밀번호 표시"}
        onClick={() => setVisible(!visible)}><Icon aria-hidden /></button>}
    </div>
    {error ? <p className="auth-issue" role="alert" id={id + "-detail"}>{error}</p>
      : hint && <p className="auth-hint" id={id + "-detail"}>{hint}</p>}
  </div>;
}

export function NewPasswordFields({ busy, problem }: { busy: boolean; problem: Problem | null }) {
  return <>
    <SomaAuthField field="password" type="password" label="비밀번호" autoComplete="new-password" reveal
      placeholder="12자 이상" hint="12자 이상, UTF-8 기준 72바이트 이내" readOnly={busy} problem={problem} />
    <SomaAuthField field="confirm" type="password" label="비밀번호 확인" autoComplete="new-password" reveal
      placeholder="비밀번호를 한 번 더 입력하세요" readOnly={busy} problem={problem} />
  </>;
}

export function VerificationCode({ ticket, busy, problem }: { ticket: Ticket; busy: boolean; problem: Problem | null }) {
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((ticket.deadline - now) / 1000));
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  return <SomaAuthField field="code" label="인증 코드" inputMode="numeric" maxLength={6}
    autoComplete="one-time-code" placeholder="숫자 6자리" readOnly={busy}
    problem={remaining ? problem : expiredCode}
    trailing={<span className="auth-timer" role="timer" aria-label="코드 유효 시간">
      {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
    </span>} />;
}

export function Submit({ busy, label, waiting, problem }: {
  busy: boolean; label: string; waiting: string; problem: Problem | null;
}) {
  return <>
    {problem && !problem.field && <p className="auth-issue auth-feedback" role="alert">{problem.message}</p>}
    <button type="submit" className="auth-submit" disabled={busy}>
      {busy && <LoaderCircle aria-hidden />}{busy ? waiting : label}
    </button>
  </>;
}
