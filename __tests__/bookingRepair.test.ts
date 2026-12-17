import { readFileSync } from 'fs';
import { join } from 'path';
import { isBookingRpcMissing, resolveSlotOwner } from '@/lib/bookingAttempt';
import { mapApiError } from '@/lib/errorHandler';

const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261216_booking_repair.sql'),
  'utf8',
);
const hook = readFileSync(
  join(__dirname, '..', 'src', 'features', 'student', 'hooks', 'useStudentBooking.ts'),
  'utf8',
);

describe('booking repair', () => {
  it('claims the slot under its own owner, not the tapped card', () => {
    expect(resolveSlotOwner(
      { expert_id: 'owner-1', expert_registration_number: 123 },
      'EXPERT', 'card-1', '999',
    )).toEqual({ expertId: 'owner-1', expertRegistrationNumber: '123' });
    expect(resolveSlotOwner(
      { peer_id: null, peer_registration_number: '' },
      'PEER', 'card-2', '888',
    )).toEqual({ expertId: 'card-2', expertRegistrationNumber: '888' });
  });

  it('falls back to the edge function only when the RPC is missing', () => {
    expect(isBookingRpcMissing({ code: 'PGRST202', message: 'no function' })).toBe(true);
    expect(isBookingRpcMissing({ message: 'Failed to send a request' })).toBe(true);
    expect(isBookingRpcMissing({ code: 'P0001', message: 'INVALID_SLOT' })).toBe(false);
    expect(isBookingRpcMissing(null)).toBe(false);
  });

  it('tries the RPC before the old edge function', () => {
    expect(hook.indexOf("rpc('book_session_as_student'"))
      .toBeLessThan(hook.indexOf("functions.invoke('book-session'"));
  });

  it('maps RPC refusal text to a clear message', () => {
    expect(mapApiError({ code: 'P0001', message: 'STUDENT_PROFILE_INCOMPLETE' }).code).toBe(422);
    expect(mapApiError({ code: 'P0001', message: 'INVALID_BOOKING' }).code).toBe(400);
    expect(mapApiError({ code: 'P0001', message: 'INVALID_SLOT' }).code).toBe(409);
  });

  it('migration compares legacy columns as text and never inserts empty registration', () => {
    expect(sql).toContain('left(date::text, 10)');
    expect(sql).toContain('start_time::text');
    expect(sql).toContain("coalesce(v_provider_reg, '0')");
    expect(sql).toContain('grant execute on function public.book_session_as_student(');
    expect(sql).toContain('to authenticated;');
    expect(sql).not.toContain('delete from public.book_request');
  });
});
