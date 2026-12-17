import { readFileSync } from 'fs';
import { join } from 'path';

// Role slot sync: peer/expert bante hi 30 din ke slot, demote hote hi
// slot delete. Ye jaanch migration file par hai taaki niyam chupke se
// na badle; asal trigger database mein chalta hai.
const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261215_role_slot_sync.sql'),
  'utf8',
);

describe('role slot sync migration', () => {
  it('creates 30 days of default slots for a new peer/expert', () => {
    expect(sql).toContain('generate_series(v_today, v_today + 29');
    for (const time of ['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00']) {
      expect(sql).toContain(`'${time}'::time`);
    }
    expect(sql).toContain("after insert or update of type, name, registration_number");
  });

  it('never refills existing slots or owner-cleared dates (client clash-free)', () => {
    expect(sql).toContain('auto_slot_cleared_dates');
    expect(sql).toContain('not exists');
  });

  it('cancels future pending/approved bookings before deleting slots on demotion', () => {
    const cancelAt = sql.indexOf("set status = 'cancelled'");
    const deleteAt = sql.indexOf('delete from public.expert_schedule');
    expect(cancelAt).toBeGreaterThan(-1);
    expect(deleteAt).toBeGreaterThan(cancelAt);
    expect(sql).toContain("lower(status::text) in ('pending', 'approved')");
    // Booking history kabhi delete nahi hoti.
    expect(sql).not.toContain('delete from public.book_request');
  });

  it('removes slots of the old role and creates slots of the new role', () => {
    expect(sql).toContain('remove_provider_slots(new.id, old.type::text)');
    expect(sql).toContain('generate_provider_slots(');
  });
});
