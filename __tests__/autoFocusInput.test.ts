// Authenticator code box: sign-in ke baad keyboard apne aap khule.
// Ek focus try Android transition mein miss ho sakti hai, isliye
// schedule kuch baar try karta hai aur cancel par ruk jaata hai.
import { AUTO_FOCUS_DELAYS_MS, scheduleAutoFocus } from '@/lib/useAutoFocusInput';

describe('scheduleAutoFocus', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('focus ko badhte hue delays par dobara try karta hai', () => {
    const focus = jest.fn();
    scheduleAutoFocus(focus);

    jest.advanceTimersByTime(0);
    expect(focus).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(150);
    expect(focus).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(250);
    expect(focus).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(400);
    expect(focus).toHaveBeenCalledTimes(AUTO_FOCUS_DELAYS_MS.length);
  });

  it('cancel karne par bachi hui focus tries nahi chalti', () => {
    const focus = jest.fn();
    const cancel = scheduleAutoFocus(focus);

    jest.advanceTimersByTime(0);
    cancel();
    jest.runAllTimers();
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
