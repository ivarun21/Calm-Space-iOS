import {
  audiencesForProfile, isAnnouncementForProfile, visibleAnnouncements,
  isConsultationCompletedMessage, withoutConsultationCompleted,
} from '@/lib/announcements';
import { moodNeedsSupport } from '@/lib/moodSafety';

const row = (id: string, receiver_type: any, created_at: string) => ({
  id, receiver_type, created_at, sender_id: 'e1', sender_name: 'Expert',
  sender_type: 'EXPERT' as const, title: id, message: 'm', priority: 'MEDIUM' as const, is_read: false,
});

describe('announcements audience', () => {
  it('maps profile types to receiver audiences', () => {
    expect(audiencesForProfile('STUDENT')).toEqual(['ALL', 'STUDENTS']);
    expect(audiencesForProfile('PEER')).toEqual(['ALL', 'STUDENTS', 'PEERS']);
    expect(audiencesForProfile('ADMIN')).toEqual(['ALL', 'STUDENTS', 'PEERS', 'EXPERTS']);
    expect(audiencesForProfile(null)).toEqual(['ALL']);
  });
  it('filters and sorts newest first with a cap', () => {
    const rows = [row('a', 'STUDENTS', '2026-12-01'), row('b', 'EXPERTS', '2026-12-03'), row('c', 'ALL', '2026-12-02')];
    expect(visibleAnnouncements(rows, 'STUDENT').map((r) => r.id)).toEqual(['c', 'a']);
    expect(isAnnouncementForProfile(row('x', 'EXPERTS', ''), 'STUDENT')).toBe(false);
  });
});

describe('consultation completed is not an announcement', () => {
  const done = {
    ...row('done', 'ALL', '2026-12-04'),
    title: 'Consultation Completed',
    message: 'Your consultation session has been completed.',
  };
  it('pehchanta hai completed-consultation message ko', () => {
    expect(isConsultationCompletedMessage(done)).toBe(true);
    expect(isConsultationCompletedMessage({
      title: 'Session marked as completed', message: 'Thank you.',
    })).toBe(true);
    expect(isConsultationCompletedMessage({
      title: 'Workshop tomorrow', message: 'Join the session on stress.',
    })).toBe(false);
    expect(isConsultationCompletedMessage({
      title: 'Holiday notice', message: 'University closed on Friday.',
    })).toBe(false);
  });
  it('announcement list se chhupata hai, baaki rehte hain', () => {
    const rows = [row('a', 'ALL', '2026-12-01'), done];
    expect(withoutConsultationCompleted(rows).map((r) => r.id)).toEqual(['a']);
    expect(visibleAnnouncements(rows, 'STUDENT').map((r) => r.id)).toEqual(['a']);
    expect(visibleAnnouncements(rows, 'EXPERT').map((r) => r.id)).toEqual(['a']);
    expect(visibleAnnouncements(rows, 'ADMIN').map((r) => r.id)).toEqual(['a']);
  });
});

describe('mood support follow-up', () => {
  it('offers support for hard moods only', () => {
    expect(moodNeedsSupport('Sad')).toBe(true);
    expect(moodNeedsSupport('Anxious')).toBe(true);
    expect(moodNeedsSupport('Happy')).toBe(false);
    expect(moodNeedsSupport(null)).toBe(false);
  });
});
