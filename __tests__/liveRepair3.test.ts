import fs from 'node:fs';
import path from 'node:path';

// 16 Dec 2026 recheck2: faculty null (text variable enum column mein
// insert fail, fallback course chhod deta tha) aur uuid = text
// (profiles update, mood, book_request list). Help app-style insert
// theek tha — returning wala RLS par rukta hai, jaan-boojh kar.
const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'migrations',
    '20261216_live_repair3.sql'),
  'utf8',
);

describe('live repair3 migration', () => {
  it('faculty course literal se save karta hai, text variable se nahi', () => {
    expect(migration).toContain(
      "'update public.profiles set course = %L where id = $1', v_course");
    expect(migration).not.toContain('course, date_of_birth)');
    expect(migration).toContain('v_course is not null');
  });

  it('purani faculty backfill bhi literal se karta hai', () => {
    expect(migration).toContain('r.meta_course) using r.id');
  });

  it('signup ADMIN rok barkarar hai', () => {
    expect(migration).toContain(
      "if v_type not in ('STUDENT', 'PEER', 'EXPERT') then");
  });

  it('policy/function student_id ko owner column se badalta hai', () => {
    expect(migration).toContain("'profiles', 'id'");
    expect(migration).toContain("'mood_entries', 'user_id'");
    expect(migration).toContain('auth.uid()::text = \\1student_id::text');
  });

  it('generated student_id owner type mein dobara banata hai', () => {
    expect(migration).toContain('generated always as (%I) stored');
    expect(migration).toContain("v_generated = 'ALWAYS'");
    expect(migration).toContain(
      'alter column student_id type uuid using student_id::uuid');
  });
});
