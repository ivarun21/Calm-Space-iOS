import { createChunkedSecureStorage } from '@/lib/secureSessionStorage';

function fakeStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (key: string) => data.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => {
      if (value.length > 2048) throw new Error('value too large');
      data.set(key, value);
    },
    deleteItemAsync: async (key: string) => {
      data.delete(key);
    },
  };
}

describe('chunked secure session storage', () => {
  it('round-trips a session larger than the SecureStore value limit', async () => {
    const store = fakeStore();
    const storage = createChunkedSecureStorage(store);
    const session = JSON.stringify({ access_token: 'a'.repeat(1500), refresh_token: 'b'.repeat(1500) });
    await storage.setItem('sb-session', session);
    await expect(storage.getItem('sb-session')).resolves.toBe(session);
    for (const value of store.data.values()) expect(value.length).toBeLessThanOrEqual(2048);
  });

  it('stores small values plainly and reads legacy plain values', async () => {
    const store = fakeStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem('k', 'small');
    expect(store.data.get('k')).toBe('small');
    await expect(storage.getItem('k')).resolves.toBe('small');
  });

  it('shrinking a value removes stale chunks', async () => {
    const store = fakeStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem('k', 'x'.repeat(5000));
    await storage.setItem('k', 'tiny');
    await expect(storage.getItem('k')).resolves.toBe('tiny');
    expect([...store.data.keys()].filter((key) => key.includes('.chunk.'))).toEqual([]);
  });

  it('removeItem deletes the manifest and every chunk', async () => {
    const store = fakeStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem('k', 'y'.repeat(5000));
    await storage.removeItem('k');
    expect(store.data.size).toBe(0);
    await expect(storage.getItem('k')).resolves.toBeNull();
  });

  it('an incomplete chunk set reads as no session', async () => {
    const store = fakeStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem('k', 'z'.repeat(5000));
    store.data.delete('k.chunk.1');
    await expect(storage.getItem('k')).resolves.toBeNull();
  });
});
