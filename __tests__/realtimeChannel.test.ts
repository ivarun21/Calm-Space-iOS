import { shouldCatchUp, shouldRetry } from '@/lib/realtimeChannel';
describe('realtime channel status', () => {
  it('catches up on subscribe, retries on error', () => {
    expect(shouldCatchUp('SUBSCRIBED')).toBe(true);
    expect(shouldCatchUp('CLOSED')).toBe(false);
    expect(shouldRetry('CHANNEL_ERROR')).toBe(true);
    expect(shouldRetry('TIMED_OUT')).toBe(true);
    expect(shouldRetry('SUBSCRIBED')).toBe(false);
  });
});
