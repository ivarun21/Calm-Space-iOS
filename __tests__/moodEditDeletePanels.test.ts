import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('mood edit/delete har panel mein (student jaisa)', () => {
  it('expert calendar ko update/delete milta hai', () => {
    const tab = read('components/expert/ExpertMoodTab.tsx');
    expect(tab).toContain('onUpdateEntry={onUpdateEntry}');
    expect(tab).toContain('onDeleteEntry={onDeleteEntry}');
    const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(home).toContain('onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry}');
  });

  it('admin ke paas apna mood calendar section hai edit/delete ke saath', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("'overview' | 'users' | 'mood'");
    expect(home).toContain('<MoodCalendar');
    expect(home).toContain('onUpdateEntry={updateMoodEntry}');
    expect(home).toContain('onDeleteEntry={deleteMoodEntry}');
    expect(home).toContain("useMoodTracking(hasAdminAccess ? session?.user.id : undefined, 'ADMIN')");
  });

  it('edit/delete sirf apni entry par lagta hai', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain(".eq('id', id).eq('user_id', userId)");
    expect(hook).toContain("delete().eq('id', id).eq('user_id', userId)");
  });
});
