import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('expert panel changes (16 Dec 2026)', () => {
  const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');

  it('announcements live behind a bell icon sheet, not on home', () => {
    expect(home).toContain('notifications-outline');
    expect(home).toContain('setAnnouncementsOpen(true)');
    expect(home).toContain('<AnnouncementManager expertId={session?.user.id} inSheet />');
    // Manager appears once, inside the sheet modal.
    expect(home.match(/<AnnouncementManager/g)).toHaveLength(1);
    expect(home.indexOf('<Modal visible={announcementsOpen}'))
      .toBeLessThan(home.indexOf('<AnnouncementManager'));
  });

  it('expert community shows name, type and date with author popup', () => {
    // Varun, 16 Dec 2026: expert panel sees who posted; student/peer stay anonymous.
    const tab = read('components/expert/ExpertCommunityTab.tsx');
    expect(tab).toContain('item.author_name');
    expect(tab).toContain('authorRoleLabel(item.author_type)');
    expect(tab).toContain('author_profile_pic');
    expect(tab).toContain('toLocaleDateString');
    expect(tab).toContain('onOpenAuthor(item)');
    expect(home).toContain('<AuthorProfilePopup');
    expect(home).toContain("key: 'message', label: 'Message'");
  });

  it('expert comments are anonymous, other panels unchanged', () => {
    expect(home).toContain('anonymous');
    const modal = read('components/admin/modals/CommentsModal.tsx');
    expect(modal).toContain('anonymous = false');
    expect(modal).toContain('comment.author_profile_pic');
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).not.toContain('{item.author_name}');
    expect(buddy).not.toContain('selectedPostForComments.author_name');
    expect(buddy).toContain('toLocaleDateString');
  });

  it('no panel has a profile role switcher', () => {
    const expert = read('src/features/expert/screens/ExpertSettingsScreen.tsx');
    expect(expert).not.toContain('RoleSwitcher');
    const student = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(student).not.toContain('RoleSwitcher');
    expect(student).not.toContain('Profile role');
  });
});

import { resourceStoragePath, validateResourceInput } from '@/lib/resourceUpload';

describe('expert consultations, badge, resource upload', () => {
  it('consultations is one list with search on top, no People tab', () => {
    const screen = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(screen).not.toContain('People (');
    expect(screen).not.toContain('setActiveTab');
    expect(screen).toContain('Search people or conversations...');
    expect(screen).toContain("kind: 'chat'");
    expect(screen).toContain("kind: 'person'");
  });

  it('unread badge present in student/peer, expert and admin homes', () => {
    for (const file of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('useUnreadMessageCount');
      expect(screen).toContain('badge');
    }
  });

  it('resource upload validates type, size and title', () => {
    expect(validateResourceInput({ title: 'Calm breathing', mimeType: 'application/pdf', size: 100 }).ok).toBe(true);
    expect(validateResourceInput({ title: 'x', mimeType: 'application/pdf' }).ok).toBe(false);
    expect(validateResourceInput({ title: 'Good title', mimeType: 'text/html' }).ok).toBe(false);
    expect(validateResourceInput({ title: 'Good title', mimeType: 'image/png', size: 99 * 1024 * 1024 }).ok).toBe(false);
    expect(resourceStoragePath('u1', 'my file!.pdf', 5)).toBe('expert/u1/5-my_file_.pdf');
    const expert = read('src/features/expert/screens/ExpertLearningScreen.tsx');
    expect(expert).toContain('canUpload');
    const shared = read('src/features/shared/screens/LearningSupportScreen.tsx');
    expect(shared).toContain('Upload Resource');
    expect(shared).not.toContain('uploadError.message');
  });
});
