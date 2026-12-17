import fs from 'node:fs';
import path from 'node:path';
import { normalizeStudentLocation } from '@/lib/adminLocationSafety';

// 16 Dec 2026 live admin test: signup metadata se ADMIN ban jata tha,
// profiles/mood/booking student_id policy par rukte the, announcement
// edit updated_at/read_at par, SOS row mein id hi nahi tha.
const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'migrations',
    '20261216_admin_panel_repair.sql'),
  'utf8',
);

describe('admin panel repair migration', () => {
  it('self-signup ko STUDENT par rokta hai, role sirf admin badalta hai', () => {
    expect(migration).toContain('guard_profile_type');
    expect(migration).toContain("new.type := 'STUDENT'");
    expect(migration).toContain('Only an admin can change user roles');
    expect(migration).toContain('You cannot change your own role');
  });

  it('admin list, announcement column, SOS id aur report/block table jodta hai', () => {
    expect(migration).toContain('admin_list_profiles');
    expect(migration).toContain('add column if not exists updated_at');
    expect(migration).toContain('add column if not exists read_at');
    expect(migration).toContain('student_locations');
    expect(migration).toContain('add column if not exists id uuid');
    expect(migration).toContain('create table if not exists public.content_reports');
    expect(migration).toContain('create table if not exists public.user_blocks');
  });

  it('tooti student_id policies ko asal owner column se marammat karta hai', () => {
    expect(migration).toContain("'profiles', 'id'");
    expect(migration).toContain("'mood_entries', 'user_id'");
    expect(migration).toContain('add column if not exists student_id uuid');
  });
});

describe('SOS row with uuid id (migration ke baad wala shape)', () => {
  it('uuid id wali active row admin list mein aati hai', () => {
    const row = normalizeStudentLocation({
      id: 'd5aa4179-0457-4bc5-ab38-c618b745d79c',
      student_reg: 960648914, student_name: 'Calm Test Student Two',
      latitude: 28.6139, longitude: 77.209, address: 'Admin probe',
      shared_at: '2026-12-15T23:35:06Z', is_emergency: true, status: 'active',
    });
    expect(row?.id).toBe('d5aa4179-0457-4bc5-ab38-c618b745d79c');
    expect(row?.status).toBe('active');
  });

  it('bina id wali purani row ab bhi surakshit roop se chhod di jati hai', () => {
    expect(normalizeStudentLocation({
      student_reg: 960648914, latitude: 28.6139, longitude: 77.209,
      status: 'active',
    })).toBeNull();
  });
});
