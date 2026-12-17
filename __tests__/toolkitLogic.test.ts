import {
  canAddScannerAnswer,
  doodlePathForCommit,
  hasAnyText,
  remainingMs,
  remainingSeconds,
  starBreathingPhase,
} from '@/lib/toolkitLogic';

describe('starBreathingPhase', () => {
  it('alternates strictly, including across the 5-point wrap', () => {
    const phases = Array.from({ length: 12 }, (_, step) => starBreathingPhase(step));
    expect(phases).toEqual([
      'Inhale', 'Exhale', 'Inhale', 'Exhale', 'Inhale', 'Exhale',
      'Inhale', 'Exhale', 'Inhale', 'Exhale', 'Inhale', 'Exhale',
    ]);
    // The old point-labelled version produced Inhale twice at steps 4-5.
    expect(phases[4]).not.toBe(phases[5]);
  });
});

describe('end-time countdown helpers', () => {
  it('derives remaining time from the end timestamp, not decrements', () => {
    const end = 100_000;
    expect(remainingMs(end, 40_000)).toBe(60_000);
    expect(remainingSeconds(end, 40_000)).toBe(60);
    expect(remainingSeconds(end, 40_500)).toBe(60);
    expect(remainingSeconds(end, 99_500)).toBe(1);
  });

  it('never goes negative and tolerates invalid input', () => {
    expect(remainingMs(1000, 5000)).toBe(0);
    expect(remainingSeconds(1000, 5000)).toBe(0);
    expect(remainingSeconds(Number.NaN, 0)).toBe(0);
    expect(remainingMs(1000, Number.NaN)).toBe(0);
  });
});

describe('canAddScannerAnswer', () => {
  it('blocks adding before start, while paused, and after time up', () => {
    expect(canAddScannerAnswer(false, 60)).toBe(false);
    expect(canAddScannerAnswer(false, 30)).toBe(false);
    expect(canAddScannerAnswer(true, 0)).toBe(false);
    expect(canAddScannerAnswer(true, 30)).toBe(true);
  });
});

describe('hasAnyText', () => {
  it('detects empty exercises, including nested answer arrays', () => {
    expect(hasAnyText(['', '  ', ''])).toBe(false);
    expect(hasAnyText([['', ''], ['']])).toBe(false);
    expect(hasAnyText(Object.values({ sounds: '', smells: 'rain' }))).toBe(true);
    expect(hasAnyText([['', ''], ['a bird']])).toBe(true);
  });
});

describe('doodlePathForCommit', () => {
  it('turns a single tap into a renderable dot', () => {
    expect(doodlePathForCommit('M10,20')).toBe('M10,20 L10.01,20');
    expect(doodlePathForCommit('M-3.5,4.25')).toBe('M-3.5,4.25 L-3.49,4.25');
  });

  it('passes real strokes through and rejects empty ones', () => {
    expect(doodlePathForCommit('M1,2 L3,4 L5,6')).toBe('M1,2 L3,4 L5,6');
    expect(doodlePathForCommit('')).toBeNull();
    expect(doodlePathForCommit('   ')).toBeNull();
  });
});
