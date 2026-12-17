import { mapLibraryResources } from '@/lib/learningResources';

describe('mapLibraryResources', () => {
  it('keeps row ids and stringifies numeric ids', () => {
    const [resource] = mapLibraryResources([
      { id: 42, resource_title: 'Notes', file_url: 'https://x.test/a.pdf', file_type: 'application/pdf', category: 'A' },
    ]);
    expect(resource.id).toBe('42');
  });

  it('gives rows without ids a stable, non-random fallback id', () => {
    const rows = [
      { resource_title: 'Notes', file_url: 'https://x.test/a.pdf', category: 'A' },
      { resource_title: 'Notes', file_url: 'https://x.test/a.pdf', category: 'A' },
    ];
    const first = mapLibraryResources(rows).map((r) => r.id);
    const second = mapLibraryResources(rows).map((r) => r.id);
    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(2);
    expect(first[0]).not.toMatch(/0\.\d+/);
  });

  it('orders deterministically by category then title', () => {
    const resources = mapLibraryResources([
      { id: '3', resource_title: 'Zebra', category: 'B' },
      { id: '1', resource_title: 'Beta', category: 'A' },
      { id: '2', resource_title: 'Alpha', category: 'A' },
    ]);
    expect(resources.map((r) => r.id)).toEqual(['2', '1', '3']);
  });

  it('tolerates null rows and missing fields', () => {
    expect(mapLibraryResources(null)).toEqual([]);
    expect(mapLibraryResources(undefined)).toEqual([]);
    const [resource] = mapLibraryResources([{}]);
    expect(resource.resource_title).toBe('Untitled Resource');
    expect(resource.file_type).toBe('unknown');
    expect(resource.id).toBeTruthy();
  });
});
