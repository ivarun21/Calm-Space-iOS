// Pakka auto-focus for code boxes (authenticator gate + settings).
//
// Sirf autoFocus ya ek setTimeout kaafi nahi hota: sign-in ke baad
// screen transition chal raha ho, ya user authenticator app se code
// lekar wapas aaya ho, to Android pehli focus request chhod deta hai
// aur keyboard band reh jaata hai. Isliye interactions khatm hone ke
// baad kuch baar focus try karo, aur app foreground mein wapas aane
// par bhi cursor code box mein lao.
import { useEffect, type RefObject } from 'react';
import { AppState, InteractionManager, type TextInput } from 'react-native';

export const AUTO_FOCUS_DELAYS_MS = [0, 150, 400, 800] as const;

/** Focus ko kuch baar try karo; return wala function bachi tries rokta hai. */
export function scheduleAutoFocus(
  focus: () => void,
  delays: readonly number[] = AUTO_FOCUS_DELAYS_MS,
): () => void {
  const timers = delays.map((delay) => setTimeout(focus, delay));
  return () => timers.forEach((timer) => clearTimeout(timer));
}

export function useAutoFocusInput(
  inputRef: RefObject<TextInput | null>,
  active: boolean,
): void {
  useEffect(() => {
    if (!active) return undefined;

    let cancelled = false;
    let cancelScheduled = () => {};
    const focusSoon = () => {
      cancelScheduled();
      cancelScheduled = scheduleAutoFocus(() => inputRef.current?.focus());
    };

    const task = InteractionManager.runAfterInteractions(() => {
      if (!cancelled) focusSoon();
    });
    // Authenticator app se code lekar wapas aane par keyboard phir
    // khulna chahiye, cursor wahi code box mein.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !cancelled) focusSoon();
    });

    return () => {
      cancelled = true;
      task.cancel();
      subscription.remove();
      cancelScheduled();
    };
  }, [active, inputRef]);
}
