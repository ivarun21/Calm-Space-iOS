import {
  isAuthorizedAdminLocationViewer,
  isValidLocationCoordinates,
  isConfirmedLocationDeactivation,
  normalizeStudentLocation,
} from '@/lib/adminLocationSafety';

describe('admin location safeguards', () => {
  it('restricts location access to the authenticated ADMIN profile', () => {
    expect(isAuthorizedAdminLocationViewer('a', { id: 'a', type: 'ADMIN' })).toBe(true);
    expect(isAuthorizedAdminLocationViewer('a', { id: 'b', type: 'ADMIN' })).toBe(false);
    expect(isAuthorizedAdminLocationViewer('a', { id: 'a', type: 'STUDENT' })).toBe(false);
    expect(isAuthorizedAdminLocationViewer(null, { id: 'a', type: 'ADMIN' })).toBe(false);
  });

  it('validates map coordinates', () => {
    expect(isValidLocationCoordinates(28.61, 77.2)).toBe(true);
    expect(isValidLocationCoordinates(-91, 77.2)).toBe(false);
    expect(isValidLocationCoordinates(28.61, 181)).toBe(false);
    expect(isValidLocationCoordinates(NaN, 77.2)).toBe(false);
  });

  it('requires confirmed inactive status for the requested row', () => {
    expect(isConfirmedLocationDeactivation({ id: 2, status: 'inactive' }, 2)).toBe(true);
    expect(isConfirmedLocationDeactivation(null, 2)).toBe(false);
    expect(isConfirmedLocationDeactivation({ id: 3, status: 'inactive' }, 2)).toBe(false);
    expect(isConfirmedLocationDeactivation({ id: 2, status: 'active' }, 2)).toBe(false);
  });
});

describe('admin location row normalization', () => {
  it('normalizes string ids and string coordinates instead of crashing', () => {
    const row = normalizeStudentLocation({
      id: '42', student_reg: 241302262, student_name: 'Student',
      latitude: '28.6139', longitude: '77.2090', address: 'Delhi',
      shared_at: '2026-12-14T10:00:00Z', is_emergency: true, status: 'active',
    });
    expect(row?.id).toBe('42');
    expect(row?.student_reg).toBe('241302262');
    expect(row?.latitude).toBeCloseTo(28.6139);
    expect(row?.latitude.toFixed(6)).toBe('28.613900');
    expect(row?.status).toBe('active');
  });
  it('keeps missing coordinates invalid (never 0,0) and defaults safely', () => {
    const row = normalizeStudentLocation({ id: 7, latitude: null, longitude: '' });
    expect(row?.student_name).toBe('Unknown student');
    expect(Number.isNaN(row?.latitude)).toBe(true);
    expect(isValidLocationCoordinates(row!.latitude, row!.longitude)).toBe(false);
    expect(row?.status).toBe('inactive');
  });
  it('rejects rows without an id and matches deactivation across id types', () => {
    expect(normalizeStudentLocation({ latitude: 1, longitude: 2 })).toBeNull();
    expect(normalizeStudentLocation(null)).toBeNull();
    expect(isConfirmedLocationDeactivation({ id: '2', status: 'inactive' }, 2)).toBe(true);
    expect(isConfirmedLocationDeactivation({ id: 2, status: 'inactive' }, '2')).toBe(true);
  });
});
