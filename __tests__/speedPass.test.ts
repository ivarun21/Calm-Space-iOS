jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
    getAllKeys: jest.fn(async () => []),
    multiRemove: jest.fn(async () => undefined),
  },
}));

import * as fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  peekScreenCache, saveScreenCache, clearScreenCacheForUser,
  screenCacheStorageKey,
} from '@/lib/screenDataCache';

// Varun 16 Dec 2026: har screen 2-3 second ke andar load ho, purane
// phone par bhi. Admin panel (location, help, overview, users) slow tha.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('screen data cache', () => {
  it('account ke naam par hai, dusra account nahi padh sakta', () => {
    saveScreenCache('admin-1', 'admin-help', [{ id: '1' }]);
    expect(peekScreenCache('admin-1', 'admin-help')).toEqual([{ id: '1' }]);
    expect(peekScreenCache('admin-2', 'admin-help')).toBeNull();
    expect(screenCacheStorageKey('admin-1', 'x'))
      .toBe('screen.cache.v1.admin-1.x');
  });

  it('hassas data phone par nahi likhta, persist wala likhta hai', () => {
    const setItem = AsyncStorage.setItem as jest.Mock;
    setItem.mockClear();
    saveScreenCache('admin-1', 'admin-locations', [{ id: '9' }]);
    expect(setItem).not.toHaveBeenCalled();
    saveScreenCache('admin-1', 'counts', { sos: 1 }, { persist: true });
    expect(setItem).toHaveBeenCalled();
  });

  it('logout par cache saaf ho jaata hai', async () => {
    saveScreenCache('admin-9', 'admin-users', [{ id: '1' }]);
    await clearScreenCacheForUser('admin-9');
    expect(peekScreenCache('admin-9', 'admin-users')).toBeNull();
  });
});

describe('speed fixes code mein hain', () => {
  it('admin verify 60 second cache + ek saath calls share', () => {
    const src = read('lib/adminAccountSafety.ts');
    expect(src).toContain('VERIFY_TTL_MS = 60_000');
    expect(src).toContain('Promise.all');
    expect(src).not.toContain('freshIdentity');
  });

  it('overview ginti aur booking ek saath laata hai', () => {
    const src = read('components/admin/AdminOverview.tsx');
    expect(src).toContain('bookingResult');
    expect(src).toContain('peekScreenCache');
  });

  it('location fetch se pehle identity roundtrip nahi, limit hai', () => {
    const src = read('src/features/admin/screens/AdminLocationScreen.tsx');
    const start = src.indexOf('const fetchStudentLocations');
    const fetchPart = src.slice(start, src.indexOf('useEffect', start));
    expect(fetchPart).not.toContain('getUser');
    expect(fetchPart).toContain('.limit(100)');
    expect(fetchPart).not.toContain("select('*')");
  });

  it('help slim columns + limit, users sirf section khulne par', () => {
    const settings = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(settings).toContain(".select('id, message, sender_id, sender_type, sender_name, created_at')");
    expect(settings).toContain('.limit(100)');
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("homeSection === 'users'");
  });

  it('speed indexes migration taiyaar hai', () => {
    const sql = read('supabase/migrations/20261216_speed_indexes.sql');
    expect(sql).toContain('idx_student_locations_status_shared');
    expect(sql).toContain('if not exists');
  });
});
