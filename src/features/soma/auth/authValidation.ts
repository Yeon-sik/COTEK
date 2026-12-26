export type Field = "login" | "email" | "password" | "confirm" | "invite" | "code";
export interface Problem { message: string; field?: Field }
export type Mode = "login" | "email" | "invite" | "verify" | "link" | "confirmLink";

export const normalize = (value: string) => value.trim().toLowerCase();
const loginId = /^[a-z][a-z0-9_-]{3,31}$/;
const idHelp = "영문 소문자로 시작하는 4~32자 아이디를 입력하세요. 숫자, 밑줄, 붙임표도 쓸 수 있습니다.";

export function validEmail(value: string) {
  const [local, host, extra] = value.split("@");
  return value.length <= 254 && local.length <= 64 && extra === undefined &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) &&
    !host.endsWith(".invalid");
}

export function validate(mode: Mode, id: string, data: FormData): Problem | null {
  const emailHelp = "인증 메일을 받을 수 있는 이메일 주소를 확인하세요.";
  if (mode === "login" && !loginId.test(id) && !validEmail(id)) {
    return { field: "login", message: "이메일 주소 또는 4~32자 아이디를 확인하세요." };
  }
  if (mode === "invite") {
    if (!loginId.test(id)) return { field: "login", message: idHelp };
    if (!/^[a-f0-9]{64}$/.test(normalize(String(data.get("invite") ?? "")))) {
      return { field: "invite", message: "초대 코드 64자리를 모두 붙여 넣으세요." };
    }
    const email = normalize(String(data.get("email") ?? ""));
    if (email && !validEmail(email)) return { field: "email", message: emailHelp };
  }
  if (mode === "link" || mode === "email") {
    if (validEmail(id)) return null;
    return { field: mode === "link" ? "email" : "login", message: emailHelp };
  }
  if (mode === "verify" || mode === "confirmLink") {
    if (!/^\d{6}$/.test(String(data.get("code") ?? "").trim())) {
      return { field: "code", message: "메일의 인증 코드 6자리를 입력하세요." };
    }
    if (mode === "confirmLink") return null;
  }
  const password = String(data.get("password") ?? "");
  if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 72) {
    return { field: "password", message: "비밀번호를 12자 이상, UTF-8 기준 72바이트 이내로 입력하세요." };
  }
  if (mode !== "login" && data.get("confirm") !== password) {
    return { field: "confirm", message: "비밀번호가 일치하지 않습니다. 다시 입력하세요." };
  }
  return null;
}

const errors: Record<string, Problem> = {
  credentials: { message: "이메일 또는 아이디와 비밀번호를 확인하고 다시 로그인하세요." },
  invitation: { field: "invite", message: "초대 코드를 확인하세요. 이미 썼거나 만료됐다면 새 코드를 받으세요." },
  signup_closed: { message: "지금은 이 방법으로 가입할 수 없습니다. 이미 계정이 있다면 아이디나 이메일로 로그인하세요." },
  login_taken: { field: "login", message: "이미 사용 중인 아이디입니다. 다른 아이디를 입력하세요." },
  email_taken: { field: "email", message: "이미 다른 계정에서 인증한 이메일입니다. 다른 주소를 입력하세요." },
  already_verified: { message: "이미 인증한 계정입니다. 다시 로그인해 등록된 이메일을 확인하세요." },
  verification: { field: "code", message: "인증 코드를 확인하세요. 5번 틀렸거나 만료됐다면 새 코드를 받으세요." },
  mail_unavailable: { message: "인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도하세요." },
  slow_down: { message: "요청이 너무 많습니다. 잠시 기다린 뒤 다시 시도하세요." },
  expired: { message: "로그인 시간이 만료됐습니다. 다시 로그인하세요." },
  disabled: { message: "계정 연결 설정을 확인하세요. 기기 기록은 계속 사용할 수 있습니다." },
  storage: { message: "기기 저장 공간과 접근 권한을 확인한 뒤 다시 시도하세요." },
  invalid: { message: "주소와 입력한 정보의 형식을 확인하세요." },
  provider: { message: "인증 서버에 문제가 있습니다. 잠시 후 다시 시도하세요." },
  unavailable: { message: "서버에 연결할 수 없습니다. 인터넷 연결을 확인하고 다시 시도하세요." },
};

export function accountProblem(reason: unknown): Problem {
  return typeof reason === "string" && Object.prototype.hasOwnProperty.call(errors, reason)
    ? errors[reason] : { message: "요청을 완료하지 못했습니다. 잠시 후 다시 시도하세요." };
}
