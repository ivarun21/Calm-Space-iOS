// Chunked SecureStore adapter for the Supabase session.
//
// Expo SecureStore rejects/warns on values larger than ~2048 bytes and a
// Supabase session JSON is bigger than that, so a plain setItem could
// silently fail to persist the session. The session then flapped on
// refresh/restart and the login screen blinked. Values are split into
// chunks under a small manifest; plain legacy values still read back.

export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const CHUNK_SIZE = 1800;
const MANIFEST_PREFIX = 'chunked:';

function chunkKey(key: string, index: number): string {
  return `${key}.chunk.${index}`;
}

export function createChunkedSecureStorage(store: KeyValueStore) {
  async function readManifestCount(key: string): Promise<number | null> {
    const raw = await store.getItemAsync(key);
    if (!raw || !raw.startsWith(MANIFEST_PREFIX)) return null;
    const count = Number.parseInt(raw.slice(MANIFEST_PREFIX.length), 10);
    return Number.isFinite(count) && count > 0 ? count : null;
  }

  return {
    async getItem(key: string): Promise<string | null> {
      const raw = await store.getItemAsync(key);
      if (!raw) return null;
      if (!raw.startsWith(MANIFEST_PREFIX)) return raw; // legacy plain value
      const count = Number.parseInt(raw.slice(MANIFEST_PREFIX.length), 10);
      if (!Number.isFinite(count) || count <= 0) return null;
      const parts: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const part = await store.getItemAsync(chunkKey(key, i));
        if (part === null) return null; // incomplete write: treat as signed out
        parts.push(part);
      }
      return parts.join('');
    },

    async setItem(key: string, value: string): Promise<void> {
      const previousCount = await readManifestCount(key);
      if (value.length <= CHUNK_SIZE) {
        await store.setItemAsync(key, value);
      } else {
        const chunks: string[] = [];
        for (let i = 0; i < value.length; i += CHUNK_SIZE) {
          chunks.push(value.slice(i, i + CHUNK_SIZE));
        }
        for (let i = 0; i < chunks.length; i += 1) {
          await store.setItemAsync(chunkKey(key, i), chunks[i]);
        }
        // Manifest last: a crash mid-write never exposes a partial session.
        await store.setItemAsync(key, `${MANIFEST_PREFIX}${chunks.length}`);
      }
      if (previousCount) {
        const kept = value.length <= CHUNK_SIZE ? 0 : Math.ceil(value.length / CHUNK_SIZE);
        for (let i = kept; i < previousCount; i += 1) {
          await store.deleteItemAsync(chunkKey(key, i));
        }
      }
    },

    async removeItem(key: string): Promise<void> {
      const count = await readManifestCount(key);
      await store.deleteItemAsync(key);
      if (count) {
        for (let i = 0; i < count; i += 1) {
          await store.deleteItemAsync(chunkKey(key, i));
        }
      }
    },
  };
}
