import type { LearningResource } from '@/types/LearningResource';

// Pure mapping for library rows. Kept out of api/Resources.ts so the
// stable-id and ordering rules can be unit-tested without Supabase.

type LibraryRow = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

// Small deterministic hash (djb2) — only used to build a stable fallback
// id from row content, never for security.
function contentHash(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

/**
 * Map raw library rows to LearningResources with stable ids (the row id
 * when present, otherwise a deterministic content hash — never random,
 * so list keys survive refetches) and a deterministic order
 * (category, then title, then id) so the list does not reshuffle
 * between loads when the table has no usable ordering column.
 */
export function mapLibraryResources(rows: LibraryRow[] | null | undefined): LearningResource[] {
  const mapped = (rows ?? []).map((item, index) => {
    const title = text(item.resource_title || item.title || item.name) || 'Untitled Resource';
    const fileUrl = text(item.file_url || item.url);
    const category = text(item.category) || 'REMEMBER BETTER';
    const rawId = item.id;
    const id =
      rawId != null && String(rawId).length > 0
        ? String(rawId)
        : `library-${contentHash(`${category}|${title}|${fileUrl}`)}-${index}`;
    return {
      id,
      resource_title: title,
      description: text(item.description) || 'No description available',
      file_url: fileUrl,
      file_type: text(item.file_type || item.type) || 'unknown',
      category,
    };
  });

  return mapped.sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.resource_title.localeCompare(b.resource_title) ||
      a.id.localeCompare(b.id),
  );
}
