// Clipboard safety: copied journal text is cleared after a short window,
// only if the clipboard still holds exactly what we put there.

export interface ClipboardAdapter {
  getStringAsync: () => Promise<string>;
  setStringAsync: (text: string) => Promise<boolean>;
}

export const CLIPBOARD_CLEAR_DELAY_MS = 60_000;

// Monotonic token: only the most recently scheduled clear may act.
// Without it, copying the same text twice lets the first timer clear
// the clipboard early, and a slow getStringAsync could wipe content
// the user copied while the check was in flight.
let latestScheduleId = 0;

export function scheduleClipboardClear(
  clipboard: ClipboardAdapter,
  copiedText: string,
  delayMs: number = CLIPBOARD_CLEAR_DELAY_MS,
): ReturnType<typeof setTimeout> {
  const scheduleId = ++latestScheduleId;
  return setTimeout(() => {
    void (async () => {
      try {
        if (scheduleId !== latestScheduleId) return;
        const current = await clipboard.getStringAsync();
        if (scheduleId !== latestScheduleId) return;
        if (current === copiedText) {
          await clipboard.setStringAsync('');
        }
      } catch {
        // Best effort only; never surface clipboard errors to the user.
      }
    })();
  }, delayMs);
}
