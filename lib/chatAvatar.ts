// Chat avatar identity: the other person's real DP is the
// profile_picture_index saved on their profile. Never invent a
// photo from the role or a hash of the id — when no photo is
// saved, the avatar falls back to the person's initials.
export function resolveProfilePictureIndex(
  index: unknown,
  count: number,
): number | null {
  const value = typeof index === 'string' && index.trim() !== ''
    ? Number(index)
    : index;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (!Number.isInteger(count) || count <= 0) return null;
  return value >= 0 && value < count ? value : null;
}

export function initialsForName(name: string | null | undefined): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}
