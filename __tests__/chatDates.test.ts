import { chatDateLabel, presenceLabel, withDateSeparators } from '@/lib/chatDates';

describe('chat dates', () => {
  const today = new Date(2026, 11, 14, 12);
  it('labels today/yesterday/older', () => {
    expect(chatDateLabel(new Date(2026, 11, 14, 9).toISOString(), today)).toBe('Today');
    expect(chatDateLabel(new Date(2026, 11, 13, 9).toISOString(), today)).toBe('Yesterday');
    expect(chatDateLabel('not-a-date', today)).toBe('');
  });
  it('inserts one separator per day', () => {
    const items = withDateSeparators([
      { id: '1', created_at: new Date(2026, 11, 13, 9).toISOString() },
      { id: '2', created_at: new Date(2026, 11, 13, 10).toISOString() },
      { id: '3', created_at: new Date(2026, 11, 14, 9).toISOString() },
    ]);
    expect(items.filter((i) => i.kind === 'separator')).toHaveLength(2);
    expect(items).toHaveLength(5);
  });
  it('shows Online when recently active', () => {
    const now = Date.now();
    expect(presenceLabel(new Date(now - 60000).toISOString(), now)).toBe('Online');
    expect(presenceLabel(new Date(now - 3600000).toISOString(), now)).toMatch(/^Last message/);
    expect(presenceLabel(null)).toBe('');
  });
});
