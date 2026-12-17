import * as fs from 'fs';
import * as path from 'path';

// One back button everywhere: screens use the shared BackButton
// (arrow + "Back") instead of their own '<', '← Back' or icon-only
// variants. The mandala editor is excluded on purpose (artwork area
// is never touched without separate approval).
const root = path.join(__dirname, '..');

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

describe('back button sync', () => {
  const files = ['src', 'components', 'app']
    .flatMap((d) => tsxFiles(path.join(root, d)))
    .filter((f) => !f.includes('mandala'));

  it('no screen renders its own back glyph', () => {
    const offenders = files.filter((f) => {
      const text = fs.readFileSync(f, 'utf8');
      return text.includes('← Back') || text.includes("{'<'}") || text.includes("'< Back'");
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('every Go back control is the shared BackButton', () => {
    const offenders = files.filter((f) => {
      if (f.endsWith('components/BackButton.tsx')) return false;
      const text = fs.readFileSync(f, 'utf8');
      return text.includes('accessibilityLabel="Go back"') && !text.includes('<BackButton');
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('mood grid shows all moods in 3 + 3 + 2 rows', () => {
    const grid = fs.readFileSync(path.join(root, 'components/student/MoodGrid.tsx'), 'utf8');
    expect(grid).toContain('MOOD_EMOJIS.slice(0, 3)');
    expect(grid).toContain('MOOD_EMOJIS.slice(3, 6)');
    expect(grid).toContain('MOOD_EMOJIS.slice(6, 8)');
    const modal = fs.readFileSync(path.join(root, 'components/student/MoodCheckInModal.tsx'), 'utf8');
    expect(modal).toContain('<MoodGrid');
    const calendar = fs.readFileSync(path.join(root, 'components/student/MoodCalendar.tsx'), 'utf8');
    expect(calendar).toContain('<MoodGrid');
    expect(calendar).not.toContain('More…');
  });
});
