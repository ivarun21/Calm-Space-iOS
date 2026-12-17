import { mergePages, nextPageParam, pageRange } from '@/lib/pagination';
describe('pagination', () => {
  it('computes ranges', () => { expect(pageRange(0)).toEqual([0, 19]); expect(pageRange(2)).toEqual([40, 59]); });
  it('knows when more pages exist', () => {
    expect(nextPageParam(20, 1)).toBe(1);
    expect(nextPageParam(3, 1)).toBeUndefined();
  });
  it('merges pages without duplicates', () => {
    expect(mergePages([[{ id: '1' }, { id: '2' }], [{ id: '2' }, { id: '3' }]]).map((i) => i.id)).toEqual(['1', '2', '3']);
  });
});
