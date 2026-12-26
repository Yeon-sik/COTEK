import type { CSSProperties } from "react";

type Palette = {
  background: string;
  surface: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentForeground: string;
  border: string;
  focus: string;
  error: string;
  success: string;
};

export interface AuthTheme {
  appName: string;
  description: string;
  fontFamily: string;
  headingWeight: number;
  bodyWeight: number;
  light: Palette;
  dark: Palette;
}

export const cotekTheme: AuthTheme = {
  appName: "COTEK",
  description: "다른 기기에서도 내 메모, 일정, 할 일을 이어서 사용하세요.",
  fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif',
  headingWeight: 700,
  bodyWeight: 400,
  light: {
    background: "#F1F5F9", surface: "#FFFFFF", textPrimary: "#0F172A", textSecondary: "#475569",
    accent: "#115E59", accentForeground: "#FFFFFF", border: "#7C8C9F", focus: "#0F766E",
    error: "#B42332", success: "#116549",
  },
  dark: {
    background: "#080A0C", surface: "#141618", textPrimary: "#F5F5F5", textSecondary: "#B2BCC6",
    accent: "#5EEAD4", accentForeground: "#042F2E", border: "#68737E", focus: "#5EEAD4",
    error: "#FF9B9F", success: "#74DBB1",
  },
};

// Visual fixture only. No product data or deployment config is selected by a theme.
export const latoTheme: AuthTheme = {
  ...cotekTheme,
  appName: "LATO",
  description: "다른 기기에서도 내 수면 기록을 이어서 확인하세요.",
  fontFamily: '"Noto Sans KR", "Apple SD Gothic Neo", sans-serif',
  light: {
    ...cotekTheme.light, background: "#F6F5FA", accent: "#613690", focus: "#613690",
  },
  dark: {
    ...cotekTheme.dark, background: "#100F14", surface: "#201F26", accent: "#D9B9FF",
    accentForeground: "#2B1048", focus: "#D9B9FF", border: "#797283",
  },
};

export function themeStyle(theme: AuthTheme) {
  const style: Record<string, string | number> = {
    "--auth-font": theme.fontFamily,
    "--auth-heading": theme.headingWeight,
    "--auth-body": theme.bodyWeight,
  };
  for (const mode of ["light", "dark"] as const) {
    for (const [role, value] of Object.entries(theme[mode])) {
      style["--auth-" + mode + "-" + role] = value;
    }
  }
  return style as CSSProperties;
}
