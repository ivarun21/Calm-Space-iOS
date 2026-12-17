// Account-deletion plan: rows deleted before the auth user, so a failure
// leaves the account able to retry instead of half-deleted.

export interface DeletionStep {
  table: string;
  /** Column filters; multiple entries are OR-ed by the executor. */
  filters: Array<{ column: string; value: string | number }>;
}

export function buildDeletionSteps(
  userId: string,
  registrationNumber: number | null,
): DeletionStep[] {
  const steps: DeletionStep[] = [
    // Device push tokens must die with the account.
    { table: 'push_tokens', filters: [{ column: 'user_id', value: userId }] },
    // Private wellness data.
    { table: 'mood_entries', filters: [{ column: 'user_id', value: userId }] },
    // Community content authored by the user (media objects are removed
    // separately from Storage; legacy reg-number rows handled below).
    { table: 'post_comment', filters: [{ column: 'profile_id', value: userId }] },
    { table: 'community_post', filters: [{ column: 'profile_id', value: userId }] },
    // Announcements authored by the user.
    { table: 'notifications', filters: [{ column: 'sender_id', value: userId }] },
    // Chat history in both directions is the user's personal data.
    {
      table: 'messages',
      filters: [
        { column: 'sender_id', value: userId },
        { column: 'receiver_id', value: userId },
      ],
    },
    // Bookings where the user is student or provider (expert/peer).
    {
      table: 'book_request',
      filters: [
        { column: 'student_id', value: userId },
        { column: 'expert_id', value: userId },
      ],
    },
    // Provider schedules owned by the user.
    { table: 'expert_schedule', filters: [{ column: 'expert_id', value: userId }] },
    { table: 'student_schedule', filters: [{ column: 'peer_id', value: userId }] },
  ];

  if (registrationNumber !== null && Number.isFinite(registrationNumber)) {
    // Emergency location history is keyed by registration number only.
    steps.push({
      table: 'student_locations',
      filters: [{ column: 'student_reg', value: registrationNumber }],
    });
    // Legacy community rows keyed by registration number as text.
    steps.push({
      table: 'community_post',
      filters: [{ column: 'user_id', value: String(registrationNumber) }],
    });
    steps.push({
      table: 'post_comment',
      filters: [{ column: 'user_id', value: String(registrationNumber) }],
    });
    // Peer bookings/schedules may be keyed by registration number.
    steps.push({
      table: 'book_request',
      filters: [{ column: 'expert_registration_number', value: String(registrationNumber) }],
    });
  }

  // Profile row last among table deletes; auth user is deleted after.
  steps.push({ table: 'profiles', filters: [{ column: 'id', value: userId }] });
  return steps;
}

/** Storage prefix that holds the user's community media objects. */
export function userStoragePrefix(userId: string): string {
  return `community/${userId}`;
}

export const DELETE_CONFIRMATION = 'DELETE_MY_ACCOUNT';
