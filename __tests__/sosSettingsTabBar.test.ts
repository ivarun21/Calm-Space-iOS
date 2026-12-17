import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('SOS + Settings par tab bar, back button nahi (sab panel)', () => {
  const screens: [string, string][] = [
    ['src/features/student/screens/StudentEmergencyScreen.tsx', 'panel="student" active="sos"'],
    ['src/features/student/screens/StudentSettingsScreen.tsx', 'panel="student" active="settings"'],
    ['src/features/expert/screens/ExpertEmergencyScreen.tsx', 'panel="expert" active="sos"'],
    ['src/features/expert/screens/ExpertSettingsScreen.tsx', 'panel="expert" active="settings"'],
    ['src/features/admin/screens/AdminLocationScreen.tsx', 'panel="admin" active="sos"'],
    ['src/features/admin/screens/AdminSettingsScreen.tsx', 'panel="admin" active="settings"'],
  ];

  it.each(screens)('%s mein PanelTabBar hai, BackButton nahi', (file, marker) => {
    const screen = read(file);
    expect(screen).toContain(marker);
    expect(screen).not.toContain('BackButton');
    expect(screen).toContain('GLASS_TAB_BAR_SPACE');
  });

  it('SOS helpline number waise hi hain', () => {
    for (const file of [
      'src/features/student/screens/StudentEmergencyScreen.tsx',
      'src/features/expert/screens/ExpertEmergencyScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('112');
      expect(screen).toContain('14416');
    }
  });

  it('home page tab param se wahi tab kholta hai', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx')).toContain('params.tab');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx')).toContain('tabParam');
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx')).toContain("tabParam === 'community'");
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).toContain('/student/student-home?tab=mood');
    expect(bar).toContain('/expert/expert-home?tab=community');
    expect(bar).toContain('/admin/admin-home?tab=logs');
  });
});
