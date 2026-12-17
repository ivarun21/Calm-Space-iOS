const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ChatParticipantReference =
  | { kind: 'uuid'; id: string }
  | { kind: 'registration'; registrationNumber: number };

/** Resolve only complete UUIDs or strict numeric registration numbers. */
export function parseChatParticipantReference(raw: unknown): ChatParticipantReference | null {
  if (typeof raw !== 'string' || !raw) return null;
  if (UUID_PATTERN.test(raw)) return { kind: 'uuid', id: raw };
  if (!/^[0-9]{1,15}$/.test(raw)) return null;
  const registrationNumber = Number(raw);
  return Number.isSafeInteger(registrationNumber)
    ? { kind: 'registration', registrationNumber }
    : null;
}
