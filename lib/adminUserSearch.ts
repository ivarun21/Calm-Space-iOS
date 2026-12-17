// Admin users search: kuch purane accounts ka registration number,
// email ya naam khaali hai. Search un par crash nahi hona chahiye —
// jo field hai usi se match karo, khaali field chhod do.
export interface SearchableAdminUser {
  name?: string | null;
  email?: string | null;
  reg_no?: number | string | null;
  type?: string | null;
}

export function filterAdminUsers<T extends SearchableAdminUser>(
  users: T[],
  searchQuery: string,
  userTypeFilter: string | null,
): T[] {
  const q = (searchQuery ?? '').toLowerCase().trim();
  return users
    .filter((u) => !userTypeFilter || u.type === userTypeFilter)
    .filter((u) => {
      if (!q) return true;
      return [u.name, u.email, u.reg_no]
        .some((value) => value != null && String(value).toLowerCase().includes(q));
    });
}
