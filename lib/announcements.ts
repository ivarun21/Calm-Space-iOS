// Announcement audience helpers.
import type { Notification } from '@/types/Notification';

export type AnnouncementAudience = Notification['receiver_type'];

/** Receiver types a profile of `profileType` may read (RLS mirrors this). */
export function audiencesForProfile(profileType: string | null | undefined): AnnouncementAudience[] {
  switch ((profileType ?? '').toUpperCase()) {
    case 'STUDENT': return ['ALL', 'STUDENTS'];
    case 'PEER': return ['ALL', 'STUDENTS', 'PEERS']; // peers are students too
    case 'EXPERT': return ['ALL', 'EXPERTS'];
    case 'ADMIN': return ['ALL', 'STUDENTS', 'PEERS', 'EXPERTS']; // no ADMIN audience in DB enum; admins read all
    default: return ['ALL'];
  }
}

/**
 * Session complete hone ka message announcement nahi hai — wo sirf
 * booking status mein "complete" mark rahe. Aise purane message
 * (web/DB side se bane hue) announcement list mein nahi dikhte;
 * data delete nahi hota, sirf chhupaya jaata hai.
 */
export function isConsultationCompletedMessage(
  row: Pick<Notification, 'title' | 'message'>,
): boolean {
  const text = `${row.title ?? ''}. ${row.message ?? ''}`.toLowerCase();
  return /\b(consultation|session)\b[^.]{0,80}\b(completed|complete)\b/.test(text)
    || /\b(completed|complete)\b[^.]{0,80}\b(consultation|session)\b/.test(text);
}

/** Announcement list se consultation-completed message hatao. */
export function withoutConsultationCompleted<T extends Pick<Notification, 'title' | 'message'>>(
  rows: readonly T[],
): T[] {
  return rows.filter((row) => !isConsultationCompletedMessage(row));
}

export function isAnnouncementForProfile(
  row: Pick<Notification, 'receiver_type'>,
  profileType: string | null | undefined,
): boolean {
  return audiencesForProfile(profileType).includes(row.receiver_type);
}

/** Newest first, audience-filtered, capped for the home card. */
export function visibleAnnouncements(
  rows: readonly Notification[],
  profileType: string | null | undefined,
  limit = 20,
): Notification[] {
  return withoutConsultationCompleted(rows)
    .filter((row) => isAnnouncementForProfile(row, profileType))
    .slice()
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, Math.max(0, limit));
}
