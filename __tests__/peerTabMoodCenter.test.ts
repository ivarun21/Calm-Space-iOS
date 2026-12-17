import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('peer tab small buttons', () => {
  const peer = read('src/features/student/screens/PeerScreen.tsx');

  it('Schedule and My Clients are small side-by-side cards', () => {
    expect(peer).toContain("flexDirection: 'row'");
    expect(peer).toContain('maxWidth: 170');
    expect(peer).not.toContain('padding: 25');
    expect(peer).not.toContain('fontSize: 22,\n        fontWeight: \'bold\',\n        color: Colors.primary');
  });

  it('both buttons keep their routes and labels', () => {
    expect(peer).toContain('/student/peer-schedule');
    expect(peer).toContain('/student/peer-clients');
    expect(peer).toContain('accessibilityLabel="Schedule"');
    expect(peer).toContain('accessibilityLabel="My Clients"');
  });
});

describe('mood calendar centered in every panel', () => {
  it('calendar centers itself without margin overflow', () => {
    const cal = read('components/student/MoodCalendar.tsx');
    expect(cal).toContain("alignSelf: 'center'");
    expect(cal).toContain('maxWidth: 560');
    expect(cal).not.toContain('margin: 10');
  });

  it('student/peer mood tab centers content', () => {
    const home = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(home).toContain("alignItems: 'center', justifyContent: 'center'");
  });

  it('expert mood tab centers content', () => {
    const expert = read('components/expert/ExpertMoodTab.tsx');
    expect(expert).toContain("alignItems: 'center', justifyContent: 'center'");
  });
});
