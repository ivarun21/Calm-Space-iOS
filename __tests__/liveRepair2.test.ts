import fs from 'node:fs';
import path from 'node:path';
import { FACULTY, FACULTY_COURSE_VALUE, facultyCourseValue, facultyLabel } from '@/constants/courses';
import { fromJournalRow, toJournalRow } from '@/lib/journalSync';

// 16 Dec 2026 dobara live jaanch: signup se ADMIN, student_id 42703,
// booking cancel constraint, journal content NOT NULL, faculty galat.
const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'migrations',
    '20261216_live_repair2.sql'),
  'utf8',
);

describe('live repair2 migration', () => {
  it('signup se ADMIN kabhi nahi, teen role chalenge', () => {
    expect(migration).toContain("if v_type not in ('STUDENT', 'PEER', 'EXPERT')");
    expect(migration).toContain("new.type::text = 'ADMIN' and not public.is_admin()");
    expect(migration).toContain('handle_new_user');
    // Khud ka role teenon ke beech badalna chalega.
    expect(migration).toContain("old.type::text in ('STUDENT', 'PEER', 'EXPERT')");
    expect(migration).toContain("new.type::text in ('STUDENT', 'PEER', 'EXPERT')");
  });

  it('student_id blanket marammat: trigger, generated column, policy, function', () => {
    expect(migration).toContain('generated always as (%I) stored');
    expect(migration).toContain("'profiles', 'id'");
    expect(migration).toContain("'mood_entries', 'user_id'");
    expect(migration).toContain('pg_get_functiondef');
    expect(migration).toContain('drop trigger %I on public.%I');
  });

  it('booking cancel aur journal content theek karta hai', () => {
    expect(migration).toContain("'cancelled','complete','completed'");
    expect(migration).toContain('book_request_status_check');
    expect(migration).toContain('alter column content drop not null');
    expect(migration).toContain('sync_journal_content');
  });

  it('faculty alias normalize aur default hataata hai', () => {
    expect(migration).toContain('normalize_course_value');
    expect(migration).toContain('FACULTY_OF_COMMERCE_AND_MANAGEMENT');
    expect(migration).toContain('alter column course drop default');
  });
});

describe('faculty course value', () => {
  it('har key ka asal enum label deta hai', () => {
    for (const key of Object.keys(FACULTY)) {
      expect(facultyCourseValue(key)).toMatch(/^FACULTY_OF_[A-Z_]+$/);
    }
    expect(facultyCourseValue('COMMERCE_MANAGEMENT'))
      .toBe('FACULTY_OF_COMMERCE_AND_MANAGEMENT');
    expect(facultyCourseValue('APPLIED_BASIC_SCIENCES'))
      .toBe('FACULTY_OF_APPLIED_AND_BASIC_SCIENCES');
    expect(facultyCourseValue('ENGINEERING_TECHNOLOGY'))
      .toBe('FACULTY_OF_ENGINEERING_TECHNOLOGY');
  });

  it('stored enum label se sahi naam dikhata hai', () => {
    expect(facultyLabel(FACULTY_COURSE_VALUE.COMMERCE_MANAGEMENT))
      .toBe('Faculty of Commerce and Management');
    expect(facultyLabel('FACULTY_OF_HUMANITIES_SOCIAL_SCIENCES_AND_LIBERAL_ARTS'))
      .toBe(FACULTY.HUMANITIES_LIBERAL_ARTS);
  });
});

describe('journal row content sync', () => {
  it('text ke saath content bhi bhejta hai', () => {
    const row = toJournalRow('u1', {
      date: '2026-12-16', text: 'aaj achha din', updatedAt: '2026-12-16T00:00:00.000Z',
    });
    expect(row.text).toBe('aaj achha din');
    expect(row.content).toBe('aaj achha din');
  });

  it('purani content-only row bhi padhta hai', () => {
    const entry = fromJournalRow({
      entry_date: '2026-12-15', text: '', content: 'purana likha',
      updated_at: '2026-12-15T00:00:00.000Z',
    });
    expect(entry?.text).toBe('purana likha');
  });
});
