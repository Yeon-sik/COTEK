import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export function isComposingKey(event: ReactKeyboardEvent | KeyboardEvent): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  // Some WebViews clear isComposing on the key that confirms the last syllable.
  return native.isComposing || native.keyCode === 229 || event.keyCode === 229;
}

export function preventComposingSubmit(event: ReactKeyboardEvent<HTMLInputElement>) {
  if (event.key === "Enter" && isComposingKey(event)) event.preventDefault();
}

export function shouldSaveMultiline(event: ReactKeyboardEvent, mobile: boolean): boolean {
  return event.key === "Enter" && !event.shiftKey && !isComposingKey(event) &&
    (!mobile || event.ctrlKey || event.metaKey);
}
