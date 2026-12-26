import { ArrowLeft, CircleHelp, MonitorSmartphone, X } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { AuthTheme } from "./authTheme";
import { themeStyle } from "./authTheme";
import "./auth.css";

interface LayoutProps {
  theme: AuthTheme;
  title: string;
  description?: string;
  step: string;
  locked?: boolean;
  back?: () => void;
  close(): void;
  help?: () => void;
  guest?: boolean;
  children?: ReactNode;
}

export function SomaAuthLayout({
  theme, title, description, step, locked, back, close, help, guest, children,
}: LayoutProps) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = content.current;
    if (!root) return;
    root.scrollTop = 0;
    const keyboard = window.matchMedia?.("(pointer: fine)").matches;
    const input = root.querySelector<HTMLInputElement>("input:not([readonly])");
    const heading = root.querySelector("h1");
    (keyboard && input ? input : heading)?.focus({ preventScroll: true });
  }, [step]);

  return <div className="soma-auth" lang="ko" style={themeStyle(theme)}>
    <div className="auth-sheet">
      <header className="auth-bar">
        {back && <button type="button" className="auth-icon auth-back" data-auth-back=""
          aria-label="이전 화면" onClick={back} disabled={locked}><ArrowLeft aria-hidden /></button>}
        <strong className="auth-brand" lang="en">SOMA</strong>
        <span className="auth-product">{theme.appName}</span>
        <button type="button" className="auth-icon auth-close" aria-label="기기 기록" title="기기 기록으로 돌아가기"
          data-auth-close="" onClick={close} disabled={locked}><X aria-hidden /></button>
      </header>
      <div className="auth-scroll" ref={content}>
        <div className="auth-content">
          <div className="auth-heading">
            <h1 tabIndex={-1}>{title}</h1>
            {description && <p>{description}</p>}
          </div>
          {children}
          {guest && <footer className="auth-footer">
            <button type="button" className="auth-quiet" onClick={close} disabled={locked}>
              <MonitorSmartphone aria-hidden />아이디 없이 사용
            </button>
            {help && <button type="button" className="auth-quiet" onClick={help} disabled={locked}>
              <CircleHelp aria-hidden />로그인 도움말
            </button>}
            <p>아이디 없이 작성한 기록은 이 기기에만 저장됩니다.</p>
          </footer>}
        </div>
      </div>
    </div>
  </div>;
}
