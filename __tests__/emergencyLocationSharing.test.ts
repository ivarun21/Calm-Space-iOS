import {
  isEmergencyLocationOwner,
  isValidEmergencyCoordinates,
  isConfirmedEmergencyLocationSave,
  chooseEmergencyPosition,
  withEmergencyTimeout,
  buildEmergencyLocationRow,
} from '@/lib/emergencyLocationSharing';

describe('emergency location sharing safeguards', () => {
  it('requires a verified signed-in owner of the profile being shared', () => {
    expect(isEmergencyLocationOwner('a', 'a', 'a')).toBe(true);
    expect(isEmergencyLocationOwner('a', 'a', 'b')).toBe(false);
    expect(isEmergencyLocationOwner('a', 'b', 'a')).toBe(false);
    expect(isEmergencyLocationOwner(undefined, 'a', 'a')).toBe(false);
  });
  it('rejects non-finite or out-of-range GPS coordinates', () => {
    expect(isValidEmergencyCoordinates(28.4595, 77.0266)).toBe(true);
    expect(isValidEmergencyCoordinates(91, 12)).toBe(false);
    expect(isValidEmergencyCoordinates(28, -181)).toBe(false);
    expect(isValidEmergencyCoordinates(NaN, 12)).toBe(false);
  });
  it('requires a returned location identifier before reporting success', () => {
    expect(isConfirmedEmergencyLocationSave({ id: 42 })).toBe(true);
    expect(isConfirmedEmergencyLocationSave({ id: '42' })).toBe(true);
    expect(isConfirmedEmergencyLocationSave({})).toBe(false);
    expect(isConfirmedEmergencyLocationSave(null)).toBe(false);
  });
});

describe('emergency position choice and timeout', () => {
  const now = 1_000_000_000_000;
  const fresh = { coords: { latitude: 28.61, longitude: 77.2, accuracy: 20 }, timestamp: now };
  const lastKnown = { coords: { latitude: 28.6, longitude: 77.21, accuracy: 50 }, timestamp: now - 60_000 };

  it('prefers a good fresh fix', () => {
    expect(chooseEmergencyPosition(fresh, lastKnown, now)).toBe(fresh);
  });
  it('falls back to a recent last-known fix when GPS fails', () => {
    expect(chooseEmergencyPosition(null, lastKnown, now)).toBe(lastKnown);
    expect(chooseEmergencyPosition(
      { coords: { latitude: 999, longitude: 0 }, timestamp: now }, lastKnown, now,
    )).toBe(lastKnown);
  });
  it('ignores a stale last-known fix', () => {
    const stale = { ...lastKnown, timestamp: now - 10 * 60_000 };
    expect(chooseEmergencyPosition(null, stale, now)).toBeNull();
  });
  it('uses last-known when the fresh fix is very inaccurate', () => {
    const poor = { coords: { latitude: 28.61, longitude: 77.2, accuracy: 5000 }, timestamp: now };
    expect(chooseEmergencyPosition(poor, lastKnown, now)).toBe(lastKnown);
  });
  it('builds the SOS row without shared_at, and with it only on fallback', () => {
    const profile = { registration_number: 123, name: 'Test Student' } as never;
    const coords = { latitude: 28.61, longitude: 77.2 };
    const row = buildEmergencyLocationRow(profile, coords, null);
    expect(row).toEqual({
      student_reg: 123, student_name: 'Test Student',
      latitude: 28.61, longitude: 77.2, address: null,
      is_emergency: true, status: 'active',
    });
    expect('shared_at' in row).toBe(false);
    const retry = buildEmergencyLocationRow(
      profile, coords, 'Campus', '2026-12-15T07:00:00.000Z');
    expect(retry.shared_at).toBe('2026-12-15T07:00:00.000Z');
    expect(retry.address).toBe('Campus');
  });
  it('times out a hung GPS request', async () => {
    await expect(withEmergencyTimeout(new Promise(() => {}), 10))
      .rejects.toThrow('LOCATION_TIMEOUT');
    await expect(withEmergencyTimeout(Promise.resolve('ok'), 1000)).resolves.toBe('ok');
  });
});
