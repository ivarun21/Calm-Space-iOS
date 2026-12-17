import * as fs from 'fs';
import * as path from 'path';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => () => undefined),
    fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  },
}));

import { isOnlineState } from '../lib/networkStatus';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('no-internet sign', () => {
  it('internet band ho to offline', () => {
    expect(isOnlineState({ isConnected: false, isInternetReachable: false })).toBe(false);
    expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(false);
  });

  it('internet ho ya pata na ho to online (bina wajah banner nahi)', () => {
    expect(isOnlineState({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isOnlineState({ isConnected: true, isInternetReachable: null })).toBe(true);
    expect(isOnlineState(null)).toBe(true);
  });

  it('banner poore app par hai aur wapas online par data taaza karta hai', () => {
    expect(read('app/_layout.tsx')).toContain('<OfflineBanner />');
    const banner = read('components/OfflineBanner.tsx');
    expect(banner).toContain('No internet connection');
    expect(banner).toContain('invalidateQueries');
  });

  it('offline mein dono chat screens message nahi atkate, draft rehta hai', () => {
    for (const rel of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('useOnline');
      expect(src).toContain('You are offline');
      expect(src).toContain('subscribeOnline');
    }
  });
});

describe('smooth animation', () => {
  it('screen transition halki aur tay samay ki hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("animationDuration: 240");
    expect(layout).toContain('gestureEnabled: true');
  });

  it('teeno home panels ke tab smooth fade se badalte hain', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      expect(read(rel)).toContain('<SmoothFadeIn key={activeTab}');
    }
  });

  it('chat popup jhatke se nahi khulte', () => {
    expect(read('src/features/student/screens/ChatScreen.tsx'))
      .not.toContain('animationType="none"');
  });
});
