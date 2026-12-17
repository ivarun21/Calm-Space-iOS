import AsyncStorage from '@react-native-async-storage/async-storage';

// Screen data turant dikhe isliye aakhri copy cache rehti hai: screen
// khulte hi cache dikhta hai, server se taaza copy peeche se aakar
// badal deti hai. Cache sirf apne account ke naam par hai aur logout
// par saaf ho jaata hai. Hassas data (SOS location, help, user list)
// sirf memory mein rehta hai, phone par likha nahi jaata.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const screenCachePrefix = (accountId: string): string =>
  `screen.cache.v1.${accountId}.`;
export const screenCacheStorageKey = (accountId: string, name: string): string =>
  `${screenCachePrefix(accountId)}${name}`;

interface Entry { at: number; value: unknown }
const memory = new Map<string, Entry>();
const memoryKey = (accountId: string, name: string) => `${accountId}:${name}`;

export function peekScreenCache<T>(accountId: string, name: string): T | null {
  const entry = memory.get(memoryKey(accountId, name));
  if (!entry || Date.now() - entry.at > MAX_AGE_MS) return null;
  return entry.value as T;
}

export async function loadScreenCache<T>(
  accountId: string,
  name: string,
): Promise<T | null> {
  const inMemory = peekScreenCache<T>(accountId, name);
  if (inMemory !== null) return inMemory;
  try {
    const raw = await AsyncStorage.getItem(screenCacheStorageKey(accountId, name));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Entry;
    if (!parsed || typeof parsed.at !== 'number' ||
        Date.now() - parsed.at > MAX_AGE_MS) return null;
    memory.set(memoryKey(accountId, name), parsed);
    return parsed.value as T;
  } catch {
    return null;
  }
}

export function saveScreenCache(
  accountId: string,
  name: string,
  value: unknown,
  options?: { persist?: boolean },
): void {
  const entry: Entry = { at: Date.now(), value };
  memory.set(memoryKey(accountId, name), entry);
  if (options?.persist) {
    try {
      void AsyncStorage.setItem(
        screenCacheStorageKey(accountId, name),
        JSON.stringify(entry),
      ).catch(() => undefined);
    } catch {
      // A value JSON cannot serialize must not crash the screen that
      // only meant to cache it; the memory copy above still works.
    }
  }
}

/** Logout par is account ka saara screen cache hata do. */
export async function clearScreenCacheForUser(accountId: string): Promise<void> {
  for (const key of [...memory.keys()]) {
    if (key.startsWith(`${accountId}:`)) memory.delete(key);
  }
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter(key => key.startsWith(screenCachePrefix(accountId)));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  } catch {
    // Best effort: cache account ke naam par hai, dusra account
    // use padh hi nahi sakta.
  }
}
