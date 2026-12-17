import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import type { Profile } from '@/types/Profile';

export type EmergencyLocationShareResult =
  | { success: true }
  | { success: false; reason: 'ACCOUNT_CHANGED' | 'PERMISSION_DENIED' | 'INVALID_LOCATION' | 'LOCATION_UNAVAILABLE' | 'SAVE_FAILED' };

export const EMERGENCY_LOCATION_TIMEOUT_MS = 10000;
export const EMERGENCY_LAST_KNOWN_MAX_AGE_MS = 5 * 60 * 1000;
// A fix worse than this is only used when nothing better is available.
export const EMERGENCY_POOR_ACCURACY_METERS = 1000;

export function isEmergencyLocationOwner(
  sessionUserId: string | null | undefined,
  profileUserId: string | null | undefined,
  verifiedUserId: string | null | undefined,
): boolean {
  return Boolean(sessionUserId && profileUserId === sessionUserId && verifiedUserId === sessionUserId);
}

export function isValidEmergencyCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export function isConfirmedEmergencyLocationSave(saved: { id?: unknown } | null | undefined): boolean {
  return Boolean(saved && (
    (typeof saved.id === 'number' && Number.isFinite(saved.id)) ||
    (typeof saved.id === 'string' && saved.id.length > 0)
  ));
}

export interface EmergencyLocationRow {
  student_reg: Profile['registration_number'];
  student_name: Profile['name'];
  latitude: number;
  longitude: number;
  address: string | null;
  is_emergency: true;
  status: 'active';
  shared_at?: string;
}

/**
 * Row sent to student_locations. shared_at is normally stamped by
 * the database default; it is only included on the fallback retry
 * for projects where that default has not been applied yet.
 */
export function buildEmergencyLocationRow(
  profile: Pick<Profile, 'registration_number' | 'name'>,
  coords: { latitude: number; longitude: number },
  address: string | null,
  sharedAt?: string,
): EmergencyLocationRow {
  const row: EmergencyLocationRow = {
    student_reg: profile.registration_number,
    student_name: profile.name,
    latitude: coords.latitude,
    longitude: coords.longitude,
    address,
    is_emergency: true,
    status: 'active',
  };
  if (sharedAt) row.shared_at = sharedAt;
  return row;
}

export interface EmergencyPositionLike {
  coords: { latitude: number; longitude: number; accuracy?: number | null };
  timestamp?: number;
}

function usablePosition(position: EmergencyPositionLike | null | undefined): boolean {
  return Boolean(position && isValidEmergencyCoordinates(
    position.coords.latitude, position.coords.longitude));
}

function accuracyOf(position: EmergencyPositionLike): number {
  const accuracy = position.coords.accuracy;
  return typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0
    ? accuracy : Number.POSITIVE_INFINITY;
}

/**
 * Prefer the fresh fix; fall back to the last known position when the
 * fresh fix is missing/invalid, or when it is very inaccurate and the
 * last known fix is both recent and more accurate.
 */
export function chooseEmergencyPosition(
  current: EmergencyPositionLike | null | undefined,
  lastKnown: EmergencyPositionLike | null | undefined,
  nowMs: number = Date.now(),
): EmergencyPositionLike | null {
  const fresh = usablePosition(current) ? current! : null;
  const last = usablePosition(lastKnown) &&
    typeof lastKnown!.timestamp === 'number' &&
    nowMs - lastKnown!.timestamp <= EMERGENCY_LAST_KNOWN_MAX_AGE_MS
    ? lastKnown! : null;
  if (!fresh) return last;
  if (last && accuracyOf(fresh) > EMERGENCY_POOR_ACCURACY_METERS &&
      accuracyOf(last) < accuracyOf(fresh)) {
    return last;
  }
  return fresh;
}

/** Reject after timeoutMs so a hung GPS fix cannot block an SOS share. */
export function withEmergencyTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('LOCATION_TIMEOUT')), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Only an explicit user action should call this function. Never track in the background.
 * Backend RLS must still enforce authenticated ownership and admin-only reads.
 */
export async function shareEmergencyLocation(
  profile: Profile | null | undefined,
  sessionUserId: string | null | undefined,
): Promise<EmergencyLocationShareResult> {
  if (!sessionUserId || !profile || profile.id !== sessionUserId) {
    return { success: false, reason: 'ACCOUNT_CHANGED' };
  }

  let coords: { latitude: number; longitude: number };
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return { success: false, reason: 'PERMISSION_DENIED' };
    }
    let current: Location.LocationObject | null = null;
    try {
      current = await withEmergencyTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        EMERGENCY_LOCATION_TIMEOUT_MS,
      );
    } catch {
      current = null; // Timed out or GPS failed: try the last known fix.
    }
    let lastKnown: Location.LocationObject | null = null;
    if (!usablePosition(current) ||
        accuracyOf(current!) > EMERGENCY_POOR_ACCURACY_METERS) {
      try {
        lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: EMERGENCY_LAST_KNOWN_MAX_AGE_MS,
        });
      } catch {
        lastKnown = null;
      }
    }
    const position = chooseEmergencyPosition(current, lastKnown);
    if (!position) {
      return { success: false, reason: 'LOCATION_UNAVAILABLE' };
    }
    coords = position.coords;
  } catch {
    return { success: false, reason: 'LOCATION_UNAVAILABLE' };
  }

  // Reverse geocoding is best-effort; it is never necessary to send coordinates.
  let address: string | null = null;
  try {
    const addressRows = await withEmergencyTimeout(Location.reverseGeocodeAsync(coords), 3000);
    if (addressRows.length) {
      const place = addressRows[0];
      address = [place.street, place.city, place.region, place.country]
        .filter(Boolean).join(' ').trim() || null;
    }
  } catch {
    // Coordinates remain usable if an address lookup fails.
  }

  try {
    // Check current Auth identity *after* waiting for GPS/geocoding: account
    // changes must not submit another person's saved profile to the admin.
    const { data: identity, error: authError } = await supabase.auth.getUser();
    if (authError || !isEmergencyLocationOwner(sessionUserId, profile.id, identity.user?.id)) {
      return { success: false, reason: 'ACCOUNT_CHANGED' };
    }
    // shared_at is stamped by the database default (see migration
    // 20261215_booking_cast_and_sos_location.sql); the client must not
    // send it, so a skewed device clock cannot fake the share time.
    const { data: saved, error: saveError } = await supabase
      .from('student_locations')
      .insert([buildEmergencyLocationRow(profile, coords, address)])
      .select('id')
      .maybeSingle();

    if (saveError || !isConfirmedEmergencyLocationSave(saved)) {
      // Fallback for a project where the SOS migration has not been
      // applied yet: shared_at may have no database default and the
      // inserted row may not be readable back under RLS, so the
      // confirmed insert above fails even though a plain insert is
      // allowed. A failed INSERT ... RETURNING rolls back, so this
      // retry cannot duplicate the share. Only the error code is
      // logged — never coordinates or profile details.
      logger.warn('Emergency location confirmed save failed, retrying plain insert', {
        code: saveError?.code ?? 'NO_ROW_RETURNED',
      });
      const { error: retryError } = await supabase
        .from('student_locations')
        .insert([buildEmergencyLocationRow(
          profile, coords, address, new Date().toISOString(),
        )]);
      if (retryError) {
        logger.warn('Emergency location save failed', { code: retryError.code });
        return { success: false, reason: 'SAVE_FAILED' };
      }
      return { success: true };
    }

    // Supersede earlier active shares so the admin sees one current SOS
    // row per student. Done after the new row is saved: if this fails,
    // the new location is still shared (admin list is newest-first).
    // RLS allows a student to deactivate only their own active rows.
    const { error: deactivateError } = await supabase
      .from('student_locations')
      .update({ status: 'inactive' })
      .eq('student_reg', profile.registration_number)
      .eq('status', 'active')
      .neq('id', saved!.id);
    if (deactivateError) {
      // Do not log coordinates/profile details; the share itself succeeded.
      logger.warn('Previous emergency locations could not be deactivated');
    }
    return { success: true };
  } catch {
    // Do not log database error objects, exact coordinates or profile details.
    return { success: false, reason: 'SAVE_FAILED' };
  }
}
