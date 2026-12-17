// Input validation for chat / community / announcement / help inputs:
// empty + whitespace, over-limit, control characters, and the screens
// actually calling the shared validators before anything is sent.
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  FIELD_LIMITS,
  validateAnnouncement,
  validateChatMessage,
  validateCommunityComment,
  validateCommunityPost,
  validateText,
} from '@/lib/validation';
import { INPUT_LIMITS } from '@/lib/inputSafety';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const BELL = '\u0007';
const NUL = '\u0000';
const DEL = '\u007F';

describe('chat message validation', () => {
  it('rejects empty and whitespace-only messages', () => {
    expect(validateChatMessage('').ok).toBe(false);
    expect(validateChatMessage('   \n\t ').ok).toBe(false);
    expect(validateChatMessage(undefined).ok).toBe(false);
  });
  it('trims and accepts a normal message, newlines kept', () => {
    expect(validateChatMessage('  hello\nthere  ')).toEqual({ ok: true, value: 'hello\nthere' });
  });
  it('rejects over-limit and control characters with a clear error', () => {
    const long = validateChatMessage('a'.repeat(FIELD_LIMITS.chatMessage + 1));
    expect(long).toEqual({ ok: false, error: `Message must be at most ${FIELD_LIMITS.chatMessage} characters.` });
    expect(validateChatMessage(`hi${BELL}there`).ok).toBe(false);
    expect(validateChatMessage(`hi${NUL}`).ok).toBe(false);
    expect(validateChatMessage(`hi${DEL}`).ok).toBe(false);
    expect(validateChatMessage('a'.repeat(FIELD_LIMITS.chatMessage)).ok).toBe(true);
  });
});

describe('community post/comment validation', () => {
  it('post text may be empty only when media carries the post', () => {
    expect(validateCommunityPost('   ')).toEqual({ ok: true, value: '' });
    expect(validateCommunityPost('  hello  ')).toEqual({ ok: true, value: 'hello' });
  });
  it('rejects over-limit and control characters in posts', () => {
    expect(validateCommunityPost('a'.repeat(FIELD_LIMITS.communityPost + 1)).ok).toBe(false);
    expect(validateCommunityPost(`post${BELL}`).ok).toBe(false);
  });
  it('comment is required, capped and control-free', () => {
    expect(validateCommunityComment('  ').ok).toBe(false);
    expect(validateCommunityComment('a'.repeat(FIELD_LIMITS.communityComment + 1)).ok).toBe(false);
    expect(validateCommunityComment(`nice${BELL}`).ok).toBe(false);
    expect(validateCommunityComment('  nice  ')).toEqual({ ok: true, value: 'nice' });
  });
});

describe('announcement validation', () => {
  it('requires trimmed title and message within DB limits', () => {
    expect(validateAnnouncement('  ', 'msg').ok).toBe(false);
    expect(validateAnnouncement('Title', '   ').ok).toBe(false);
    expect(validateAnnouncement('a'.repeat(FIELD_LIMITS.announcementTitle + 1), 'msg').ok).toBe(false);
    expect(validateAnnouncement('Title', 'a'.repeat(FIELD_LIMITS.announcementMessage + 1)).ok).toBe(false);
    expect(validateAnnouncement(`Ti${BELL}tle`, 'msg').ok).toBe(false);
    expect(validateAnnouncement('  Title ', '  Message '))
      .toEqual({ ok: true, title: 'Title', message: 'Message' });
  });
});

describe('help / search / chat-alias text validation', () => {
  it('help message is required, capped and control-free', () => {
    const help = (v: unknown) => validateText(v, { label: 'Message', maxLength: FIELD_LIMITS.helpMessage });
    expect(help('   ').ok).toBe(false);
    expect(help('a'.repeat(FIELD_LIMITS.helpMessage + 1)).ok).toBe(false);
    expect(help(`help${BELL}`).ok).toBe(false);
    expect(help('  need help ')).toEqual({ ok: true, value: 'need help' });
  });
  it('search term is capped and control-free', () => {
    const search = (v: unknown) => validateText(v, { label: 'Search', maxLength: INPUT_LIMITS.userIdSearch });
    expect(search('a'.repeat(INPUT_LIMITS.userIdSearch + 1)).ok).toBe(false);
    expect(search(`ab${BELL}`).ok).toBe(false);
    expect(search('  ab ')).toEqual({ ok: true, value: 'ab' });
  });
  it('chat alias may be cleared but kept text must be clean', () => {
    const alias = (v: unknown) => validateText(v, {
      label: 'Display name', maxLength: INPUT_LIMITS.chatAlias, required: false,
    });
    expect(alias('   ')).toEqual({ ok: true, value: '' });
    expect(alias('a'.repeat(INPUT_LIMITS.chatAlias + 1)).ok).toBe(false);
    expect(alias(`name${BELL}`).ok).toBe(false);
    expect(alias('  Buddy ')).toEqual({ ok: true, value: 'Buddy' });
  });
});

describe('screens wire the shared validators before sending', () => {
  it('student chat validates before the optimistic insert and shows the error', () => {
    const src = read('src/features/student/screens/ChatScreen.tsx');
    expect(src).toContain('validateChatMessage(newMessage)');
    expect(src).toContain("Alert.alert('Invalid message', checked.error)");
    expect(src.indexOf('validateChatMessage(newMessage)'))
      .toBeLessThan(src.indexOf('const next = [...prev, tempMessage as ChatMessage]'));
  });
  it('expert chat already validates and alerts (unchanged)', () => {
    const src = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(src).toContain('validateChatMessage(text)');
    expect(src).toContain('Alert.alert(\'Error\', checked.error)');
  });
  it('community screen and admin modals validate post/comment with FIELD_LIMITS caps', () => {
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).toContain('validateCommunityPost(postText)');
    expect(buddy).toContain('validateCommunityComment(draft)');
    expect(buddy).toContain('maxLength={FIELD_LIMITS.communityPost}');
    expect(buddy).toContain('maxLength={FIELD_LIMITS.communityComment}');
    const comments = read('components/admin/modals/CommentsModal.tsx');
    expect(comments).toContain('validateCommunityComment(newComment)');
    expect(comments).toContain('maxLength={FIELD_LIMITS.communityComment}');
    const post = read('components/admin/modals/PostModal.tsx');
    expect(post).toContain('validateCommunityPost(postText)');
    expect(post).toContain('maxLength={FIELD_LIMITS.communityPost}');
  });
  it('announcement create/edit validate and cap at the DB limits', () => {
    for (const file of ['components/expert/AnnouncementManager.tsx', 'components/expert/NotificationSender.tsx']) {
      const src = read(file);
      expect(src).toContain('validateAnnouncement(');
      expect(src).toContain('maxLength={FIELD_LIMITS.announcementTitle}');
      expect(src).toContain('maxLength={FIELD_LIMITS.announcementMessage}');
      expect(src).not.toContain('maxLength={1000}');
    }
  });
  it('help and consultation search validate before sending/querying', () => {
    const help = read('src/features/public/screens/HelpScreen.tsx');
    expect(help).toContain('maxLength={FIELD_LIMITS.helpMessage}');
    expect(help).toContain('buildHelpMessageRow(checked.value');
    const consultation = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(consultation).toContain('maxLength={INPUT_LIMITS.userIdSearch}');
    expect(consultation.indexOf("label: 'Search'"))
      .toBeLessThan(consultation.indexOf('searchPublicProfiles(term)'));
    const messages = read('src/features/student/screens/MessagesScreen.tsx');
    expect(messages).toContain('maxLength={INPUT_LIMITS.search}');
    expect(messages).toContain('searchText.trim().toLowerCase()');
  });
});
