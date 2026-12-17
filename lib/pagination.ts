// Shared list pagination.
export const PAGE_SIZE = 20;
export function pageRange(page: number, size = PAGE_SIZE): [number, number] {
  const start = Math.max(0, page) * size;
  return [start, start + size - 1];
}
export function nextPageParam(lastPageLength: number, allPagesLength: number, size = PAGE_SIZE): number | undefined {
  return lastPageLength >= size ? allPagesLength : undefined;
}
export function mergePages<T extends { id: string }>(pages: readonly (readonly T[])[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const page of pages) for (const item of page) {
    if (!seen.has(item.id)) { seen.add(item.id); merged.push(item); }
  }
  return merged;
}
