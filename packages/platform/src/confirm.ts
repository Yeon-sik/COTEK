let dialogOpen = false;

/** Tauri's injected confirm returns a promise; the browser implementation returns a boolean. */
export async function confirmUserAction(message: string): Promise<boolean> {
  if (dialogOpen) return false;
  dialogOpen = true;
  try {
    return (await window.confirm(message)) === true;
  } catch {
    return false;
  } finally {
    dialogOpen = false;
  }
}
