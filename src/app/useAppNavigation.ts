import { isPersonal } from "./edition";
import { useEffect, useState } from "react";
import { APP_TAB_LABELS, RECORD_SECTION_LABELS, type AppTab, type RecordSection } from "./navigation";

const storageKey = "personal-os:ios-resume-screen";

function initialScreen(ios: boolean): { tab: AppTab; section: RecordSection; resume: boolean } {
  const home = { tab: "home", section: "all", resume: false } as const;
  if (!ios) return home;
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    if (typeof saved?.tab !== "string" || typeof saved.section !== "string"
      || !Object.prototype.hasOwnProperty.call(APP_TAB_LABELS, saved.tab)
      || (!isPersonal && saved.section === "fitness")
      || !Object.prototype.hasOwnProperty.call(RECORD_SECTION_LABELS, saved.section)) return home;
    return { tab: saved.tab, section: saved.section, resume: true };
  } catch {
    return home;
  }
}

export function useAppNavigation(ios: boolean) {
  const [initial] = useState(() => initialScreen(ios));
  const [activeView, setActiveView] = useState(initial.tab);
  const [recordSection, setRecordSection] = useState(initial.section);
  const [resumeLastScreen, setResumeLastScreen] = useState(initial.resume);
  useEffect(() => {
    if (!ios) return;
    try {
      if (resumeLastScreen) {
        window.localStorage.setItem(storageKey, JSON.stringify({ tab: activeView, section: recordSection }));
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Navigation still works for the current session when storage is unavailable.
    }
  }, [ios, activeView, recordSection, resumeLastScreen]);
  return { activeView, setActiveView, recordSection, setRecordSection, resumeLastScreen, setResumeLastScreen };
}
