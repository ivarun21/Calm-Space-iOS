import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseConfig } from './config';
import { createChunkedSecureStorage } from '@/lib/secureSessionStorage';

// These fallback values are Supabase's client-safe project URL and anon key.
// Both are public in compiled Expo builds. Database protection must use RLS policies.
// Deployment-specific EXPO_PUBLIC_ settings take precedence when provided.
const FALLBACK_SUPABASE_URL = 'https://jkkpeutduevzuelhlxnk.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impra3BldXRkdWV2enVlbGhseG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTY3NjA5NTIsImV4cCI6MjA3MjMzNjk1Mn0.9sZACfdTC7dT8km8sSKFzPDFhD7M2RIYO3ueua7GfHU';

const config = resolveSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  FALLBACK_SUPABASE_URL,
  FALLBACK_SUPABASE_ANON_KEY,
);

/** Validated public project URL. Use this instead of the client's
 * protected internal URL property when checking storage origins. */
export const SUPABASE_URL = config.url;
const SUPABASE_ANON_KEY = config.anonKey;

// Chunked: a Supabase session exceeds SecureStore's ~2048-byte value
// limit, so a plain write could fail and the session would not persist.
// SecureStore has no web implementation, so web uses localStorage
// (memory only during static rendering, where there is no window).
const memoryStore = new Map<string, string>();
const webStore = {
  async getItemAsync(key: string) {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(key)
      : (memoryStore.get(key) ?? null);
  },
  async setItemAsync(key: string, value: string) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
    else memoryStore.set(key, value);
  },
  async deleteItemAsync(key: string) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
    else memoryStore.delete(key);
  },
};
const ExpoSecureStoreAdapter = createChunkedSecureStorage(
  Platform.OS === 'web' ? webStore : SecureStore,
);

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter as any,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  // No global Content-Type header: it rides along on storage uploads
  // too, where it collides with the file's own content type and the
  // server rejects every photo/video/resource upload (415 Invalid
  // Content-Type header). Each Supabase API sets its own headers.
  db: {
    schema: 'public',
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
