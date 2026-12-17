// Play Store update check (Varun, 17 Dec 2026): app khulte hi
// Supabase ki app_version setting se pata chalta hai ki naya version
// aaya hai ya nahi. Naya ho to banner, aur version bahut purana ho
// (min_supported se neeche, matlab 2-3 update peeche) to force
// update screen. Table na ho, network fail ho ya setting galat ho
// to app hamesha normal chalega — galti se koi block nahi hoga.

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

export const PLAY_PACKAGE_ID = 'com.calmspace.helpdeskapp';
export const PLAY_STORE_MARKET_URL = `market://details?id=${PLAY_PACKAGE_ID}`;
export const PLAY_STORE_WEB_URL =
  `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE_ID}`;

// Abhi ka release. Constants se asal version na mile to yehi maana
// jata hai taaki purani setting se koi galti se block na ho.
export const CURRENT_VERSION_FALLBACK_CODE = 20;
export const CURRENT_VERSION_FALLBACK_NAME = '2.0.0';

export interface AppVersionConfig {
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateMessage: string | null;
}

export type AppUpdateDecision =
  | { kind: 'none' }
  | { kind: 'optional'; config: AppVersionConfig }
  | { kind: 'force'; config: AppVersionConfig };

function positiveInt(value: unknown): number | null {
  const num = typeof value === 'string' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  const rounded = Math.floor(num);
  return rounded > 0 ? rounded : null;
}

/** Database row ko saaf config mein badlo; galat ho to null. */
export function parseAppVersionConfig(row: unknown): AppVersionConfig | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const latest = positiveInt(record.latest_version_code);
  const minSupported = positiveInt(record.min_supported_version_code);
  if (latest === null || minSupported === null) return null;
  // Ulti setting (min latest se bada) galti maani jayegi, block nahi.
  if (minSupported > latest) return null;
  const message = typeof record.update_message === 'string'
    ? record.update_message.trim().slice(0, 300)
    : '';
  return {
    latestVersionCode: latest,
    minSupportedVersionCode: minSupported,
    updateMessage: message || null,
  };
}

export function decideAppUpdate(
  currentVersionCode: number,
  config: AppVersionConfig | null,
): AppUpdateDecision {
  if (!config) return { kind: 'none' };
  const current = positiveInt(currentVersionCode);
  if (current === null) return { kind: 'none' };
  if (current < config.minSupportedVersionCode) return { kind: 'force', config };
  if (current < config.latestVersionCode) return { kind: 'optional', config };
  return { kind: 'none' };
}

/** Is build ka versionCode (Android) aur version naam. */
export function currentAppVersion(): { code: number; name: string } {
  const config = Constants.expoConfig;
  const code = positiveInt(config?.android?.versionCode)
    ?? positiveInt(Constants.nativeBuildVersion)
    ?? CURRENT_VERSION_FALLBACK_CODE;
  const name = typeof config?.version === 'string' && config.version.trim()
    ? config.version.trim()
    : CURRENT_VERSION_FALLBACK_NAME;
  return { code, name };
}

const FETCH_TIMEOUT_MS = 4000;

/**
 * Remote setting padho. Table na ho (migration baaki), network fail
 * ho ya der lage to null — app bina ruke normal chalega.
 */
export async function fetchAppVersionConfig(): Promise<AppVersionConfig | null> {
  try {
    const query = supabase
      .from('app_version')
      .select('latest_version_code, min_supported_version_code, update_message')
      .eq('id', true)
      .maybeSingle();
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), FETCH_TIMEOUT_MS);
    });
    const result = await Promise.race([query, timeout]);
    if (!result || result.error) return null;
    return parseAppVersionConfig(result.data);
  } catch (error) {
    logger.warn('App version check failed, continuing normally', error);
    return null;
  }
}

// "Later" dabane par wahi update ek din tak dobara nahi dikhega;
// usse naya version aate hi banner phir aa jayega.
const SNOOZE_KEY = 'calm-space:update-snooze';
export const UPDATE_SNOOZE_MS = 24 * 60 * 60 * 1000;

export function isUpdateSnoozed(
  snooze: { versionCode: number; at: number } | null,
  latestVersionCode: number,
  now: number,
): boolean {
  if (!snooze) return false;
  return snooze.versionCode >= latestVersionCode
    && now - snooze.at < UPDATE_SNOOZE_MS;
}

export async function readUpdateSnooze(): Promise<{ versionCode: number; at: number } | null> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { versionCode?: unknown; at?: unknown };
    const versionCode = positiveInt(parsed.versionCode);
    const at = typeof parsed.at === 'number' ? parsed.at : null;
    if (versionCode === null || at === null) return null;
    return { versionCode, at };
  } catch {
    return null;
  }
}

export async function snoozeUpdate(latestVersionCode: number): Promise<void> {
  try {
    await AsyncStorage.setItem(
      SNOOZE_KEY,
      JSON.stringify({ versionCode: latestVersionCode, at: Date.now() }),
    );
  } catch {
    // Snooze save na ho to banner agli baar phir dikhega, bas.
  }
}

/** Update button: Play Store app kholo, na khule to web page. */
export async function openPlayStore(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Linking.openURL(PLAY_STORE_MARKET_URL);
      return true;
    } catch {
      // Play Store app nahi khula, web wala rasta try karo.
    }
  }
  try {
    await Linking.openURL(PLAY_STORE_WEB_URL);
    return true;
  } catch (error) {
    logger.warn('Could not open Play Store', error);
    return false;
  }
}

export type AppVersionSaveResult =
  | { ok: true; config: AppVersionConfig }
  | { ok: false; message: string };

/**
 * Admin setting save karo. Apne phone ke version se bada min rakhne
 * par mana kar do, warna admin khud force screen par fas jayega aur
 * setting wapas badal hi nahi payega.
 */
export function validateAppVersionInput(input: {
  latestVersionCode: string;
  minSupportedVersionCode: string;
  updateMessage: string;
  currentVersionCode: number;
}): { ok: true; config: AppVersionConfig } | { ok: false; message: string } {
  const latest = positiveInt(input.latestVersionCode.trim());
  const minSupported = positiveInt(input.minSupportedVersionCode.trim());
  if (latest === null) {
    return { ok: false, message: 'Latest version code sahi number mein likho.' };
  }
  if (minSupported === null) {
    return { ok: false, message: 'Minimum version code sahi number mein likho.' };
  }
  if (minSupported > latest) {
    return { ok: false, message: 'Minimum version, latest version se bada nahi ho sakta.' };
  }
  if (minSupported > input.currentVersionCode) {
    return {
      ok: false,
      message: 'Minimum version is phone ke version se bada hai. Pehle apna app update karo, phir ye badhao, warna tum khud band ho jaoge.',
    };
  }
  const message = input.updateMessage.trim().slice(0, 300);
  return {
    ok: true,
    config: {
      latestVersionCode: latest,
      minSupportedVersionCode: minSupported,
      updateMessage: message || null,
    },
  };
}

export async function saveAppVersionConfig(
  config: AppVersionConfig,
): Promise<AppVersionSaveResult> {
  try {
    const { data, error } = await supabase
      .from('app_version')
      .upsert({
        id: true,
        latest_version_code: config.latestVersionCode,
        min_supported_version_code: config.minSupportedVersionCode,
        update_message: config.updateMessage,
        updated_at: new Date().toISOString(),
      })
      .select('latest_version_code, min_supported_version_code, update_message')
      .maybeSingle();
    if (error) {
      logger.warn('App version setting save failed', error);
      return {
        ok: false,
        message: 'Setting save nahi hui. Database wala kaam chala hai ya nahi, ye check karke phir try karo.',
      };
    }
    const saved = parseAppVersionConfig(data) ?? config;
    return { ok: true, config: saved };
  } catch (error) {
    logger.warn('App version setting save failed', error);
    return { ok: false, message: 'Setting save nahi hui. Connection check karke phir try karo.' };
  }
}
