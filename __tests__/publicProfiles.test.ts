jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import {
  fetchPublicProfilesByIds,
  searchPublicStudents,
  searchPublicProfiles,
  PEOPLE_SEARCH_COLUMNS,
  PUBLIC_PROFILE_COLUMNS,
} from '@/lib/publicProfiles';

function fakeClient(results: Record<string, { data: any; error: any }>) {
  const calls: { source: string; columns?: string; filter?: string; limit?: number }[] = [];
  const client = {
    from(source: string) {
      const call: { source: string; columns?: string; filter?: string; limit?: number } = { source };
      calls.push(call);
      const builder: any = {
        select(columns: string) { call.columns = columns; return builder; },
        in() { return builder; },
        eq() { return builder; },
        or(filter: string) { call.filter = filter; return builder; },
        ilike(column: string, pattern: string) { call.filter = `${column}.ilike.${pattern}`; return builder; },
        limit(n: number) { call.limit = n; return builder; },
        maybeSingle() { return Promise.resolve(results[source]); },
        then(resolve: any) { return Promise.resolve(results[source]).then(resolve); },
      };
      return builder;
    },
  };
  return { client, calls };
}

describe('public profile queries', () => {
  it('never selects email, phone or date of birth', () => {
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('email');
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('phone');
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('date_of_birth');
  });

  it('prefers the public_profiles view', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: [{ id: 'a' }], error: null },
      profiles: { data: [], error: null },
    });
    const { data, error } = await fetchPublicProfilesByIds(['a'], client);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(calls.map((c) => c.source)).toEqual(['public_profiles']);
  });

  it('falls back to explicit safe columns until the migration is applied', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: null, error: { message: 'relation does not exist' } },
      profiles: { data: [{ id: 'a' }], error: null },
    });
    const { data } = await fetchPublicProfilesByIds(['a'], client);
    expect(data).toHaveLength(1);
    expect(calls.map((c) => c.source)).toEqual(['public_profiles', 'profiles']);
    expect(calls[1].columns).toBe(PUBLIC_PROFILE_COLUMNS);
  });

  it('search does not match on email and strips filter syntax', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: [], error: null },
      profiles: { data: [], error: null },
    });
    await searchPublicStudents('john),email.ilike.%x%', client);
    expect(calls[0].filter).toBeDefined();
    expect(calls[0].filter).not.toContain('email.ilike.%x%');
    expect(calls[0].filter).not.toContain(')');
    expect(calls[0].limit).toBe(50);
  });

  it('people search returns only name, role and photo columns', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: [{ id: 'a', name: 'Asha', type: 'EXPERT', profile_picture_index: 2 }], error: null },
      profiles: { data: [], error: null },
    });
    const { data } = await searchPublicProfiles('Asha', client);
    expect(data).toHaveLength(1);
    expect(calls[0].columns).toBe(PEOPLE_SEARCH_COLUMNS);
    expect(PEOPLE_SEARCH_COLUMNS).not.toContain('registration');
    expect(PEOPLE_SEARCH_COLUMNS).not.toContain('email');
    expect(calls[0].filter).toBe('name.ilike.%Asha%');
    expect(calls[0].limit).toBe(30);
  });

  it('people search by registration does not return the number', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: [{ id: 'a' }], error: null },
      profiles: { data: [], error: null },
    });
    await searchPublicProfiles('241302259', client);
    expect(calls[0].columns).toBe(PEOPLE_SEARCH_COLUMNS);
    expect(await searchPublicProfiles('a', client)).toEqual({ data: [], error: null });
  });

  it('empty search returns nobody instead of every student', async () => {
    const { client, calls } = fakeClient({
      public_profiles: { data: [{ id: 'a' }], error: null },
      profiles: { data: [{ id: 'a' }], error: null },
    });
    expect(await searchPublicStudents('', client)).toEqual({ data: [], error: null });
    expect(await searchPublicStudents('   ', client)).toEqual({ data: [], error: null });
    expect(await searchPublicStudents('%%%', client)).toEqual({ data: [], error: null });
    expect(calls).toHaveLength(0);
  });
});
