import { Alert, subscribeAppAlert } from '@/lib/appAlert';

describe('appAlert', () => {
  it('delivers title, message and buttons to the host', () => {
    const seen: unknown[] = [];
    const off = subscribeAppAlert((r) => seen.push(r));
    Alert.alert('Hello', 'Calm message', [{ text: 'OK' }]);
    off();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ title: 'Hello', message: 'Calm message' });
  });

  it('defaults to a single OK button', () => {
    const seen: { buttons: { text?: string }[] }[] = [];
    const off = subscribeAppAlert((r) => seen.push(r));
    Alert.alert('Only title');
    off();
    expect(seen[0].buttons).toEqual([{ text: 'OK' }]);
  });
});
