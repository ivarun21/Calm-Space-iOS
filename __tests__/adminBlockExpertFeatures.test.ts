import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// 16 Dec 2026: admin panel mein Block User har jagah + expert wale
// features (bell announcements, author popup, resource upload).
describe('admin block user', () => {
  it('users list, community three dots aur help popup — teeno jagah block hai', () => {
    expect(read('components/admin/AdminUserCard.tsx')).toContain('Block User');
    expect(read('components/admin/AdminUserCard.tsx')).toContain('Unblock User');
    const card = read('components/admin/CommunityPostCard.tsx');
    expect(card).toContain('ellipsis-vertical');
    expect(card).toContain('Block User');
    expect(card).toContain('Message');
    expect(read('components/expert/AuthorProfilePopup.tsx')).toContain('onToggleBlock');
    expect(read('src/features/admin/screens/AdminSettingsScreen.tsx')).toContain('onToggleBlock');
  });

  it('admin block = login band, admin se kuch nahi chhupta', () => {
    const hook = read('lib/useAdminBlockToggle.ts');
    expect(hook).toContain('setAdminBlock');
    expect(hook).toContain('will be signed out');
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).not.toContain('filterBlockedContent');
    expect(home).toContain('data={posts}');
    expect(home).toContain('toggleBlock(u.id, u.name)');
  });

  it('admin khud ko block nahi kar sakta', () => {
    expect(read('lib/useAdminBlockToggle.ts')).toContain('targetId === adminId');
  });
});

describe('expert features admin mein', () => {
  it('bell icon + announcements sheet expert jaisi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('notifications-outline');
    expect(home).toContain('AnnouncementManager expertId={session?.user.id} inSheet');
  });

  it('community author popup + message expert jaisa', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('AuthorProfilePopup');
    expect(home).toContain('onAuthorPress={openAuthorPopup}');
    expect(home).toContain("pathname: '/admin/chat'");
  });

  it('resource upload wala Learning Support aur Support page admin route par', () => {
    expect(read('app/admin/(support)/learning.tsx')).toContain('canUpload');
    expect(read('app/admin/(support)/support.tsx')).toContain('SupportPage');
    expect(read('components/admin/AdminOverview.tsx')).toContain('Learning Support');
  });
});
