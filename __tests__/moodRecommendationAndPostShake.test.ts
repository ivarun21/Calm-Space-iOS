import { readFileSync } from 'fs';
import { join } from 'path';
import { moodRecommendation } from '@/lib/moodRecommendation';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('mood calendar recommendation', () => {
  it('sad mood par khush karne wala sujhaav milta hai', () => {
    const r = moodRecommendation('Sad', new Date(2026, 11, 17));
    expect(r.title.length).toBeGreaterThan(0);
    expect(r.thought.length).toBeGreaterThan(0);
    expect(r.suggestion.length).toBeGreaterThan(0);
  });

  it('emoji se bhi wahi mood pakda jata hai, din se thought badalta hai', () => {
    const a = moodRecommendation('😔', new Date(2026, 11, 17));
    const b = moodRecommendation('Sad', new Date(2026, 11, 17));
    expect(a).toEqual(b);
    const thoughts = [17, 18, 19].map((d) => moodRecommendation('Sad', new Date(2026, 11, d)).thought);
    expect(new Set(thoughts).size).toBe(3);
  });

  it('mood na ho to bhi thought dikhta hai, calendar ke upar', () => {
    expect(moodRecommendation(null).title.length).toBeGreaterThan(0);
    const calendar = read('components/student/MoodCalendar.tsx');
    expect(calendar).toContain('moodRecommendation(latestToday?.label');
    expect(calendar.indexOf('recommendation.title')).toBeLessThan(calendar.indexOf('calendar.map'));
  });
});

describe('community post shake fix', () => {
  it('composer modal bina animation band hota hai, sab panel', () => {
    expect(read('components/admin/modals/PostModal.tsx')).toContain('animationType="none"');
    const student = read('src/features/student/screens/BuddyConnectScreen.tsx');
    const composer = student.slice(student.indexOf('Create New Post') - 1200, student.indexOf('Create New Post'));
    expect(composer).toContain('animationType="none"');
  });

  it('pehle box band, phir keyboard aur draft saaf', () => {
    for (const [file, close] of [
      ['src/features/student/screens/BuddyConnectScreen.tsx', 'setModalVisible(false);'],
      ['src/features/expert/screens/ExpertHomeScreen.tsx', 'setPostModalVisible(false);'],
      ['src/features/admin/screens/AdminHomeScreen.tsx', 'setPostModalVisible(false);'],
    ] as const) {
      const text = read(file);
      const handler = text.slice(text.indexOf('const createPost') >= 0 ? text.indexOf('const createPost') : text.indexOf('handleCreatePost'));
      expect(handler.indexOf(close)).toBeGreaterThan(-1);
      expect(handler.indexOf(close)).toBeLessThan(handler.indexOf('Keyboard.dismiss()'));
      expect(handler.indexOf('Keyboard.dismiss()')).toBeLessThan(handler.indexOf("setPostText('')"));
    }
  });
});
