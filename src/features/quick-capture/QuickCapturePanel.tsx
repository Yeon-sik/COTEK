import {
  KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  CheckSquare,
  Send,
  StickyNote,
  X,
} from "lucide-react";
import type { DesktopQuickCaptureShortcutStatus } from "@personal-os/platform/desktop/quickCapture";
import { isAndroidLikeRuntime } from "@personal-os/platform/capabilities";
import type { QuickCaptureMode } from "./quickCaptureParser";
import { isComposingKey, shouldSaveMultiline } from "./quickInputKeys";

interface QuickCapturePanelProps {
  isOpen: boolean;
  ready: boolean;
  mode: QuickCaptureMode;
  shortcutStatus: DesktopQuickCaptureShortcutStatus;
  onClose: () => void;
  onModeChange: (mode: QuickCaptureMode) => void;
  onSave: (draft: string, mode: QuickCaptureMode) => Promise<boolean>;
}

function getShortcutLabel(status: DesktopQuickCaptureShortcutStatus): string {
  if (!status.supported) return "앱 안 Ctrl+K";
  const globalHint = status.registered ? status.shortcut : "단축키 사용 불가";
  return `앱 안 Ctrl+K · 전역 ${globalHint}`;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button, textarea, input, select, a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute("disabled"));
}

export function QuickCapturePanel({
  isOpen,
  ready,
  mode,
  shortcutStatus,
  onClose,
  onModeChange,
  onSave,
}: QuickCapturePanelProps) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const hintId = useId();
  const errorId = useId();
  const mobile = isAndroidLikeRuntime();

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setSaveError(null);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (opener?.isConnected) opener.focus();
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  async function submitDraft() {
    if (!ready || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await onSave(draft, mode);

      if (!saved) {
        setSaveError("입력 내용을 확인하세요.");
        inputRef.current?.focus();
        return;
      }

      setDraft("");
      setSaveError(null);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "로컬 저장에 실패했습니다. 다시 저장해 주세요.");
      inputRef.current?.focus();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isComposingKey(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!savingRef.current) onClose();
      return;
    }

    if (event.target === inputRef.current && shouldSaveMultiline(event, mobile)) {
      event.preventDefault();
      submitDraft();
      return;
    }

    if (event.key !== "Tab" || !panelRef.current) {
      return;
    }

    const focusableElements = getFocusableElements(panelRef.current);
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (!firstElement || !lastElement) {
      return;
    }

    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm max-sm:items-end max-sm:p-0"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !savingRef.current) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="빠른 입력"
        onKeyDown={handlePanelKeyDown}
        className="os-capture-sheet w-full max-w-[420px] rounded-lg border border-white/10 bg-neutral-950/95 p-3 text-white shadow-2xl shadow-black/50 backdrop-blur-xl max-sm:rounded-b-none max-sm:rounded-t-lg max-sm:pb-[calc(0.75rem+var(--app-safe-bottom))]"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-normal">
              빠른 입력
            </div>
            {!mobile && <div className="mt-0.5 truncate text-[11px] text-neutral-400">
              {getShortcutLabel(shortcutStatus)}
            </div>}
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-white/10 hover:text-white"
            aria-label="닫기"
            title="닫기"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="os-capture-modes mt-3 grid grid-cols-2 rounded-md border border-white/10 bg-black p-1">
          <button
            type="button"
            onClick={() => onModeChange("task")}
            disabled={saving}
            className={
              mode === "task"
                ? "inline-flex h-9 items-center justify-center gap-2 rounded-md bg-white text-xs font-semibold text-black"
                : "inline-flex h-9 items-center justify-center gap-2 rounded-md text-xs font-semibold text-neutral-400 transition hover:bg-white/10 hover:text-white"
            }
            aria-pressed={mode === "task"}
          >
            <CheckSquare className="h-4 w-4" aria-hidden="true" />
            <span>할 일</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("memo")}
            disabled={saving}
            className={
              mode === "memo"
                ? "inline-flex h-9 items-center justify-center gap-2 rounded-md bg-white text-xs font-semibold text-black"
                : "inline-flex h-9 items-center justify-center gap-2 rounded-md text-xs font-semibold text-neutral-400 transition hover:bg-white/10 hover:text-white"
            }
            aria-pressed={mode === "memo"}
          >
            <StickyNote className="h-4 w-4" aria-hidden="true" />
            <span>메모</span>
          </button>
        </div>

        <p id={hintId} className="mt-3 text-xs opacity-80">
          {mobile ? "Enter 줄바꿈 · 저장 버튼으로 완료" : "Enter 저장 · Shift+Enter 줄바꿈"}
        </p>
        <textarea
          ref={inputRef}
          aria-label={mode === "memo" ? "메모 입력" : "할 일 입력"}
          aria-invalid={Boolean(saveError)}
          aria-describedby={saveError ? `${hintId} ${errorId}` : hintId}
          enterKeyHint={mobile ? "enter" : undefined}
          readOnly={saving}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setSaveError(null);
          }}
          rows={mobile ? 3 : 5}
          className="mt-1 min-h-32 w-full resize-none rounded-md border border-white/10 bg-black px-3 py-3 text-sm leading-6 text-white outline-none transition placeholder:text-neutral-600 focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
          placeholder={mode === "memo" ? "메모 입력" : "할 일 입력"}
        />

        <div className="mt-3 flex min-h-9 items-center gap-2">
          <div id={errorId} role="alert" className="min-w-0 flex-1 text-xs text-red-300">
            {saveError}
          </div>
          <button
            type="button"
            onClick={submitDraft}
            disabled={!ready || saving}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md bg-teal-400 px-3 text-sm font-semibold text-black transition hover:bg-teal-300"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{!ready ? "저장소 준비 중" : saving ? "저장 중" : "저장"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
