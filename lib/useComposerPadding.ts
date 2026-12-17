import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dimensions, Keyboard, Platform, UIManager, useWindowDimensions,
  type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Bottom padding for a chat composer so its background touches the
// very bottom of the screen and the input/send button sit just above
// the gesture/navigation area. While the keyboard is open the window
// already shrinks (Android resize mode), so only the small breathing
// gap stays — keeping the full inset would float the composer above
// the keyboard with a dead strip under it.
export const COMPOSER_MIN_BOTTOM_GAP = 14;

export function composerBottomPadding(insetsBottom: number, keyboardVisible: boolean): number {
  const safeInset = Number.isFinite(insetsBottom) ? Math.max(0, insetsBottom) : 0;
  if (keyboardVisible) {
    // Keyboard khula ho to bhi composer thoda upar rakho taaki har phone
    // par poora input + Send dikhe. Safe-area inset ka hissa bhi rakho
    // (gesture bar wale phone), lekin poora inset nahi: 3-button nav
    // wale phone par keyboard nav bar ke upar baithta hai, poora inset
    // composer ko keyboard se bahut upar tairta chhod dega.
    return Math.max(COMPOSER_MIN_BOTTOM_GAP, Math.min(safeInset, 20));
  }
  return Math.max(safeInset, COMPOSER_MIN_BOTTOM_GAP);
}

export function useComposerBottomPadding(): number {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return composerBottomPadding(insets.bottom, keyboardVisible);
}

/**
 * Keyboard ke upar composer kitna uthana hai.
 * Naye Android (edge-to-edge) mein window keyboard se chhoti nahi hoti,
 * isliye composer keyboard ke peeche chhup jaata tha. Purane Android
 * mein resize mode window ko khud chhota kar deta hai. Dono haal mein
 * sahi unchai: keyboard ki unchai minus window jitni pehle hi chhoti
 * ho chuki hai. Resize ho gaya to 0, nahi hua to poori keyboard unchai.
 */
export function keyboardComposerInset(input: {
  keyboardHeight: number;
  baselineHeight: number;
  currentHeight: number;
}): number {
  const { keyboardHeight, baselineHeight, currentHeight } = input;
  if (!Number.isFinite(keyboardHeight) || keyboardHeight <= 0) return 0;
  const alreadyResized = Math.max(0, baselineHeight - currentHeight);
  return Math.max(0, Math.round(keyboardHeight - alreadyResized));
}

/** Android par composer ko keyboard ke theek upar rakho; keyboard
 *  band hote hi wapas neeche. iOS par KeyboardAvoidingView padding
 *  ye kaam karta hai, isliye wahan 0. */
export function useKeyboardComposerInset(): number {
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const baselineRef = useRef(windowHeight);

  useEffect(() => {
    if (keyboardHeight === 0) baselineRef.current = windowHeight;
  }, [keyboardHeight, windowHeight]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    // Emoji panel / suggestion bar khulne se keyboard ki unchai badal
    // jaati hai; bina iske composer nayi unchai ke peeche chhup jaata tha.
    const changeFrame = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
      const height = event.endCoordinates?.height ?? 0;
      if (height > 0) setKeyboardHeight(height);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      changeFrame.remove();
      hide.remove();
    };
  }, []);

  if (Platform.OS !== 'android') return 0;
  return keyboardComposerInset({
    keyboardHeight,
    baselineHeight: baselineRef.current,
    currentHeight: windowHeight,
  });
}

/** Scroll content ke neeche kitni jagah chhodo taaki aakhri field bhi
 *  keyboard ke upar tak scroll ho sake. */
export function scrollPaddingAboveKeyboard(basePadding: number, keyboardInset: number): number {
  const base = Number.isFinite(basePadding) ? Math.max(0, basePadding) : 0;
  const inset = Number.isFinite(keyboardInset) ? Math.max(0, keyboardInset) : 0;
  return base + inset;
}

/**
 * Form/toolkit screens ke liye keyboard-safe scroll.
 *
 * Edge-to-edge Android par window keyboard se chhoti nahi hoti, isliye
 * sirf KeyboardAvoidingView (behavior height/undefined) se input
 * keyboard ke peeche chhup jaata tha — chat mein jo manual inset kaam
 * karta hai wahi yahan hai:
 *  - `keyboardInset` ko screen/modal container ke paddingBottom mein
 *    lagao: poora scroll area keyboard ke upar aa jaata hai, badi
 *    keyboard height par bhi.
 *  - ScrollView ko `scrollRef` + `onScroll` do aur har TextInput ke
 *    onFocus par `scrollFocusedIntoView` bulao: focus wala field
 *    keyboard khulne ke baad naap kar scroll se upar laaya jaata hai,
 *    taaki password jaisa neeche wala field bhi turant dikhe.
 * iOS par KeyboardAvoidingView padding viewport chhota karta hai,
 * inset 0 rehta hai, lekin focus-scroll wahan bhi kaam karta hai.
 */
export function useKeyboardSafeScroll() {
  const keyboardInset = useKeyboardComposerInset();
  const scrollRef = useRef<ScrollView | null>(null);
  const offsetRef = useRef(0);
  const insetRef = useRef(keyboardInset);
  insetRef.current = keyboardInset;
  const keyboardHeightRef = useRef(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      keyboardHeightRef.current = event.endCoordinates?.height ?? 0;
    });
    const changeFrame = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
      const height = event.endCoordinates?.height ?? 0;
      if (height > 0) keyboardHeightRef.current = height;
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      keyboardHeightRef.current = 0;
    });
    return () => {
      show.remove();
      changeFrame.remove();
      hide.remove();
    };
  }, []);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offsetRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const scrollFocusedIntoView = useCallback((event: { target?: unknown }) => {
    const target = event?.target;
    if (typeof target !== 'number') return;
    // Keyboard khulne + inset lagne ke baad naapo; turant naapne par
    // field abhi purani jagah par hota hai.
    setTimeout(() => {
      try {
        UIManager.measureInWindow(target, (_x, y, _width, height) => {
          const windowHeight = Dimensions.get('window').height;
          // Neeche keyboard kitni jagah gher raha hai: Android par
          // manual inset (resize ho gaya ho to 0, window khud chhoti
          // hai), iOS par poori keyboard unchai.
          const obstruction = Platform.OS === 'ios'
            ? keyboardHeightRef.current
            : insetRef.current;
          const visibleBottom = windowHeight - obstruction - 16;
          const fieldBottom = y + height;
          if (fieldBottom > visibleBottom) {
            scrollRef.current?.scrollTo({
              y: Math.max(0, offsetRef.current + (fieldBottom - visibleBottom) + 24),
              animated: true,
            });
          }
        });
      } catch {
        // Naap fail ho to bhi container padding field ko keyboard ke
        // upar rakhta hai; user scroll kar sakta hai. Raw error nahi.
      }
    }, 380);
  }, []);

  return { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView };
}
