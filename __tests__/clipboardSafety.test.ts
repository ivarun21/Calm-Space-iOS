import { scheduleClipboardClear } from '@/lib/clipboardSafety';

describe('scheduleClipboardClear', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('clears the clipboard when it still holds the copied private text', async () => {
    const clipboard = {
      getStringAsync: jest.fn(async () => 'my journal'),
      setStringAsync: jest.fn(async () => true),
    };
    scheduleClipboardClear(clipboard, 'my journal', 1000);
    await jest.advanceTimersByTimeAsync(1000);
    expect(clipboard.setStringAsync).toHaveBeenCalledWith('');
  });

  it('does not wipe newer content the user copied afterwards', async () => {
    const clipboard = {
      getStringAsync: jest.fn(async () => 'something else'),
      setStringAsync: jest.fn(async () => true),
    };
    scheduleClipboardClear(clipboard, 'my journal', 1000);
    await jest.advanceTimersByTimeAsync(1000);
    expect(clipboard.setStringAsync).not.toHaveBeenCalled();
  });

  it('a second copy of the same text is not cleared by the first timer', async () => {
    const clipboard = {
      getStringAsync: jest.fn(async () => 'my journal'),
      setStringAsync: jest.fn(async () => true),
    };
    scheduleClipboardClear(clipboard, 'my journal', 1000);
    await jest.advanceTimersByTimeAsync(500);
    scheduleClipboardClear(clipboard, 'my journal', 1000);
    await jest.advanceTimersByTimeAsync(500);
    expect(clipboard.setStringAsync).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(500);
    expect(clipboard.setStringAsync).toHaveBeenCalledWith('');
  });

  it('never throws when clipboard access fails', async () => {
    const clipboard = {
      getStringAsync: jest.fn(async () => {
        throw new Error('denied');
      }),
      setStringAsync: jest.fn(async () => true),
    };
    scheduleClipboardClear(clipboard, 'my journal', 1000);
    await expect(jest.advanceTimersByTimeAsync(1000)).resolves.not.toThrow();
  });
});
