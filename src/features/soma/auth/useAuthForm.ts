import { useEffect, useRef, useState } from "react";
import { accountProblem, type Problem } from "./authValidation";
import type { EmailChallenge } from "../native";

export interface Ticket extends EmailChallenge {
  email: string;
  deadline: number;
}

export function receipt(email: string, reply: EmailChallenge): Ticket {
  return { ...reply, email, deadline: Date.now() + reply.expiresIn * 1000 };
}

export const expiredCode: Problem = {
  field: "code", message: "인증 코드가 만료됐습니다. 새 코드를 요청하세요.",
};

// A mail request can be abandoned. Registration, sign-in and confirmation
// change native state, so keep those actions exclusive until they finish.
export function useAuthForm() {
  const sequence = useRef(0);
  const submitting = useRef(false);
  const [pending, setPending] = useState<"mail" | "commit" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => () => { sequence.current++; }, []);

  function reset() {
    sequence.current++;
    submitting.current = false;
    setPending(null);
    setProblem(null);
  }

  function report(issue: Problem) {
    setProblem(issue);
    const field = issue.field && form.current?.elements.namedItem(issue.field);
    if (field && field instanceof HTMLInputElement) field.focus();
  }

  async function run<T>(action: "commit" | "mail", request: () => Promise<T>, done: (value: T) => void) {
    if (submitting.current) return;
    submitting.current = true;
    const version = ++sequence.current;
    setProblem(null);
    setPending(action);
    try {
      const response = await request();
      if (version === sequence.current) done(response);
    } catch (e) {
      if (version === sequence.current) report(accountProblem(e));
    } finally {
      if (version === sequence.current) {
        submitting.current = false;
        setPending(null);
      }
    }
  }

  return { form, pending, problem, reset, report, run, busy: !!pending, locked: pending === "commit",
    clear: () => setProblem(null) };
}
