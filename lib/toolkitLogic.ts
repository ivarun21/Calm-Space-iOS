// Pure helpers for toolkit exercises, kept separate so the timing and
// phase rules can be unit-tested without rendering a screen.

/**
 * Star breathing moves the ball around 5 points but the breath itself is
 * a plain inhale/exhale alternation. Deriving the phase from the point
 * index gave two inhales in a row on the wrap from point 5 back to
 * point 1 (both labelled Inhale), so derive it from the step count.
 */
export function starBreathingPhase(step: number): 'Inhale' | 'Exhale' {
  const normalized = ((Math.trunc(step) % 2) + 2) % 2;
  return normalized === 0 ? 'Inhale' : 'Exhale';
}

/** Whole seconds left until an end timestamp; never negative. */
export function remainingSeconds(endTimeMs: number, nowMs: number): number {
  if (!Number.isFinite(endTimeMs) || !Number.isFinite(nowMs)) return 0;
  return Math.max(0, Math.ceil((endTimeMs - nowMs) / 1000));
}

/** Milliseconds left until an end timestamp; never negative. */
export function remainingMs(endTimeMs: number, nowMs: number): number {
  if (!Number.isFinite(endTimeMs) || !Number.isFinite(nowMs)) return 0;
  return Math.max(0, endTimeMs - nowMs);
}

/** Scanner answers may only be added while the challenge is running. */
export function canAddScannerAnswer(active: boolean, secondsLeft: number): boolean {
  return active && secondsLeft > 0;
}

/** True when at least one value (possibly nested in arrays) has text. */
export function hasAnyText(values: Iterable<unknown>): boolean {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return true;
    if (Array.isArray(value) && hasAnyText(value)) return true;
  }
  return false;
}

/**
 * Normalise a doodle stroke for committing. A single tap produces a
 * zero-length "M x,y" path, which Skia does not render even with round
 * caps, so extend it by a hair to make the dot visible. Returns null
 * for an empty stroke so callers can skip committing it.
 */
export function doodlePathForCommit(path: string): string | null {
  const trimmed = path.trim();
  if (!trimmed) return null;
  const singlePoint = /^M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(trimmed);
  if (singlePoint) {
    const x = Number(singlePoint[1]);
    const y = Number(singlePoint[2]);
    return `M${x},${y} L${x + 0.01},${y}`;
  }
  return trimmed;
}
