// Small pure helpers for the expert/peer session list: what a faculty
// expert (or peer listener) needs at a glance before a session —
// today's load, pending decisions, and whether this student has come
// before. No message/journal/mood data is involved, by design.

export interface ProviderSessionLike {
  student_id?: string | null;
  student_registration_number?: string | number | null;
  session_date?: string | null;
  status?: string | null;
}

export interface ProviderSummary {
  today: number;
  pending: number;
  approved: number;
  uniqueStudents: number;
}

function studentKey(session: ProviderSessionLike): string | null {
  if (session.student_id) return `id:${session.student_id}`;
  if (session.student_registration_number != null
    && String(session.student_registration_number) !== '') {
    return `reg:${session.student_registration_number}`;
  }
  return null;
}

export function summarizeProviderSessions(
  sessions: readonly ProviderSessionLike[],
  todayKey: string,
): ProviderSummary {
  const students = new Set<string>();
  let today = 0;
  let pending = 0;
  let approved = 0;
  for (const session of sessions) {
    const status = (session.status ?? '').toLowerCase();
    if (status === 'pending') pending += 1;
    if (status === 'approved') approved += 1;
    if (session.session_date === todayKey
      && (status === 'pending' || status === 'approved')) {
      today += 1;
    }
    const key = studentKey(session);
    if (key) students.add(key);
  }
  return { today, pending, approved, uniqueStudents: students.size };
}

/** How many sessions (including this one) this student has booked. */
export function sessionsForStudent(
  sessions: readonly ProviderSessionLike[],
  session: ProviderSessionLike,
): number {
  const key = studentKey(session);
  if (!key) return 1;
  return sessions.filter((s) => studentKey(s) === key).length;
}
