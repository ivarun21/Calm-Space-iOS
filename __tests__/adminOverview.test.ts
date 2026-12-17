import {
  bookingStatusCounts, filterAdminBookings, isCancellableBooking,
  normalizeAdminBooking, todayIsoDate,
} from '@/lib/adminOverview';

const row = (over: Record<string, unknown> = {}) => normalizeAdminBooking({
  id: 'b1', student_id: 's1', expert_id: 'e1',
  student_name: 'Asha', expert_name: 'Dr Rao',
  session_date: '2026-12-16', session_time: '10:00:00',
  status: 'PENDING', session_type: 'expert', notes: 'stress',
  created_at: '2026-12-15T10:00:00Z', ...over,
});

describe('admin overview bookings', () => {
  it('normalizes names, status and reason', () => {
    const b = row();
    expect(b.studentName).toBe('Asha');
    expect(b.status).toBe('pending');
    expect(b.reason).toBe('stress');
  });

  it('falls back safely on missing fields', () => {
    const b = normalizeAdminBooking({ id: 'x' });
    expect(b.studentName).toBe('Student');
    expect(b.expertName).toBe('Expert / Peer');
    expect(b.status).toBe('pending');
    expect(b.studentId).toBeNull();
  });

  it('filters by status and search text', () => {
    const list = [row(), row({ id: 'b2', student_name: 'Ravi', status: 'approved' })];
    expect(filterAdminBookings(list, 'approved', '')).toHaveLength(1);
    expect(filterAdminBookings(list, 'all', 'asha')).toHaveLength(1);
    expect(filterAdminBookings(list, 'all', 'rao')).toHaveLength(2);
    expect(filterAdminBookings(list, 'rejected', '')).toHaveLength(0);
  });

  it('counts statuses and cancellable bookings', () => {
    const list = [row(), row({ id: 'b2', status: 'approved' }), row({ id: 'b3', status: 'cancelled' })];
    expect(bookingStatusCounts(list)).toEqual({ all: 3, pending: 1, approved: 1, cancelled: 1 });
    expect(isCancellableBooking(list[0])).toBe(true);
    expect(isCancellableBooking(list[2])).toBe(false);
  });

  it('formats today as ISO date', () => {
    expect(todayIsoDate(new Date(2026, 11, 5))).toBe('2026-12-05');
  });
});
