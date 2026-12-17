import { readFileSync } from 'fs';
import { join } from 'path';
import {
  authorDetailRows, authorRoleLabel, fetchAuthorDetails,
} from '@/lib/expertCommunityAuthor';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('expert community author details', () => {
  it('labels every user type', () => {
    expect(authorRoleLabel('STUDENT')).toBe('Student');
    expect(authorRoleLabel('PEER')).toBe('Peer Listener');
    expect(authorRoleLabel('EXPERT')).toBe('Expert');
    expect(authorRoleLabel('peer')).toBe('Peer Listener');
    expect(authorRoleLabel(null)).toBe('User');
  });

  it('shows A to Z rows and hides empty details', () => {
    const rows = authorDetailRows({
      id: 'u1', name: 'Asha', username: 'asha', type: 'STUDENT',
      registration_number: 241300001, email: 'asha@example.com',
      phone_number: 9000000002, course: null, bio: '  ', profile_picture_index: 2,
    });
    expect(rows).toEqual([
      { label: 'Name', value: 'Asha' },
      { label: 'Type', value: 'Student' },
      { label: 'Registration No.', value: '241300001' },
      { label: 'Phone', value: '9000000002' },
      { label: 'Email', value: 'asha@example.com' },
      { label: 'Username', value: 'asha' },
    ]);
    expect(authorDetailRows(null)).toEqual([]);
  });

  it('fetches full profile by author id, null on any failure', async () => {
    const profile = { id: 'u1', name: 'Asha' };
    const okClient = {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }),
        }),
      }),
    };
    await expect(fetchAuthorDetails('u1', okClient)).resolves.toEqual(profile);
    const badClient = {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'x' } }) }),
        }),
      }),
    };
    await expect(fetchAuthorDetails('u1', badClient)).resolves.toBeNull();
    await expect(fetchAuthorDetails('', okClient)).resolves.toBeNull();
  });

  it('expert tab shows name, type and date; profile tap opens popup', () => {
    const tab = read('components/expert/ExpertCommunityTab.tsx');
    expect(tab).toContain('item.author_name');
    expect(tab).toContain('authorRoleLabel(item.author_type)');
    expect(tab).toContain('toLocaleDateString');
    expect(tab).toContain('onOpenAuthor(item)');
    const popup = read('components/expert/AuthorProfilePopup.tsx');
    expect(popup).toContain('accessibilityLabel="Close"');
    expect(popup).toContain('authorDetailRows(details)');
    expect(popup).not.toContain('error.message');
  });

  it('three dots menu has Message opening direct expert chat', () => {
    const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(home).toContain("key: 'message', label: 'Message'");
    expect(home).toContain("pathname: '/expert/expert-chat', params: { studentId: authorId }");
    expect(home).toContain('<AuthorProfilePopup');
  });

  it('student/peer community stays anonymous; admin ko bhi popup mila (16 Dec)', () => {
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).not.toContain('AuthorProfilePopup');
    expect(buddy).not.toContain('fetchAuthorDetails');
    const admin = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(admin).toContain('AuthorProfilePopup');
  });
});
