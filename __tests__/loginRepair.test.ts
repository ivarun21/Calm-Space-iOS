import * as fs from 'fs';
import * as path from 'path';
import { profileSeedFromUser } from '@/lib/ensureProfile';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('login repair', () => {
  it('rebuilds a missing profile from signup metadata', () => {
    const seed = profileSeedFromUser({
      id: '12345678-1234-1234-1234-123456789abc',
      email: 'Varun@Example.com',
      user_metadata: {
        name: 'Varun Kumar',
        username: 'varun',
        type: 'expert',
        registration_number: '241302259',
        phone_number: '9999999999',
        course: 'FACULTY_OF_ENGINEERING',
        date_of_birth: '01/02/2004',
      },
    });
    expect(seed).toEqual({
      id: '12345678-1234-1234-1234-123456789abc',
      email: 'varun@example.com',
      name: 'Varun Kumar',
      username: 'varun',
      type: 'STUDENT',
      registration_number: 241302259,
      phone_number: 9999999999,
      course: 'FACULTY_OF_ENGINEERING',
      date_of_birth: '2004-02-01',
    });
  });

  it('minimal seed never blocks login on missing metadata', () => {
    const seed = profileSeedFromUser({ id: 'abcdefgh-1', email: 'a@b.com', user_metadata: {} });
    expect(seed?.type).toBe('STUDENT');
    expect(seed?.username).toBe('u_abcdefgh');
    expect(profileSeedFromUser({ id: 'x', email: null })).toBeNull();
  });

  it('login screen self-heals instead of dead-ending', () => {
    const screen = read('src/features/auth/screens/LoginScreen.tsx');
    expect(screen).toContain('ensureOwnProfile(session.user)');
    expect(screen).not.toContain('switch (profile.type)');
  });

  it('migration returns the real auth email and own-profile policies', () => {
    const sql = read('supabase/migrations/20261216_login_repair.sql');
    expect(sql).toContain('coalesce(u.email, p.email)');
    expect(sql).toContain('profiles_insert_own_login');
    expect(sql).toContain('v_recent >= 30');
  });
});
