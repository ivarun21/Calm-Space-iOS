import * as fs from 'fs';
import * as path from 'path';
import {
  PROFILE_PICTURE_COUNT,
  genderForProfilePictureIndex,
  profilePictureIndicesForGender,
  facultyProfilePictureIndex,
  randomProfilePictureIndex,
} from '@/lib/profilePhotoStorage';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('profile photos', () => {
  it('shared list has all 20 pics in order, index 0 is pic1', () => {
    const list = read('constants/ProfilePhotos.ts');
    const pics = [...list.matchAll(/profile\/pic(\d+)\.png/g)].map((m) => Number(m[1]));
    expect(pics).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(PROFILE_PICTURE_COUNT).toBe(20);
    for (let i = 1; i <= 20; i++) {
      expect(fs.existsSync(path.join(root, `assets/images/profile/pic${i}.png`))).toBe(true);
    }
  });

  it('settings and community screens use the shared list', () => {
    for (const screen of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
    ]) {
      const src = read(screen);
      expect(src).toContain("import { profilePics } from '@/constants/ProfilePhotos';");
      expect(src).not.toContain('assets/images/profile/pic');
    }
  });

  it('random index always lands on a real photo', () => {
    for (let i = 0; i < 500; i++) {
      const idx = randomProfilePictureIndex();
      expect(Number.isInteger(idx)).toBe(true);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(PROFILE_PICTURE_COUNT);
    }
  });

  it('new profiles get a faculty photo at registration and repair', () => {
    expect(read('src/features/auth/screens/StudentRegisterScreen.tsx'))
      .toContain('profile_picture_index: facultyProfilePictureIndex(validated.course)');
    expect(read('lib/ensureProfile.ts'))
      .toContain('profile_picture_index: facultyProfilePictureIndex(seed.course)');
  });

  it('faculty maps to matching profession photo, both genders', () => {
    // engineer = base 3, advocate 5, farmer 6, teacher 4, psychologist 7
    expect(facultyProfilePictureIndex('ENGINEERING_TECHNOLOGY', 'male')).toBe(3);
    expect(facultyProfilePictureIndex('FACULTY_OF_ENGINEERING_TECHNOLOGY', 'female')).toBe(12);
    expect(facultyProfilePictureIndex('Faculty of Engineering Technology', 'male')).toBe(3);
    expect(facultyProfilePictureIndex('LAW', 'female')).toBe(14);
    expect(facultyProfilePictureIndex('AGRICULTURAL_SCIENCES', 'male')).toBe(6);
    expect(facultyProfilePictureIndex('EDUCATION', 'female')).toBe(13);
    expect(facultyProfilePictureIndex('BEHAVIOURAL_SCIENCES', 'male')).toBe(7);
    expect(facultyProfilePictureIndex('NURSING', 'female')).toBe(11);
    expect(facultyProfilePictureIndex('MEDICAL_HEALTH_SCIENCES', 'male')).toBe(1);
    expect(facultyProfilePictureIndex('SGT College Of Pharmacy', 'male')).toBe(1);
    for (let i = 0; i < 200; i++) {
      const idx = facultyProfilePictureIndex('ENGINEERING_TECHNOLOGY');
      expect([3, 12]).toContain(idx);
      const unknown = facultyProfilePictureIndex('SOMETHING_ELSE');
      expect(unknown).toBeGreaterThanOrEqual(0);
      expect(unknown).toBeLessThan(PROFILE_PICTURE_COUNT);
    }
  });

  it('count comes from the shared list, ready for pic19/pic20', () => {
    expect(read('constants/ProfilePhotos.ts'))
      .toContain('export const PROFILE_PICTURE_COUNT = profilePics.length;');
    expect(read('lib/profilePhotoStorage.ts')).not.toContain('PROFILE_PICTURE_COUNT = 18');
  });

  it('male is pic1-9 plus smart boy, female pic10-18 plus smart girl', () => {
    expect(profilePictureIndicesForGender('male')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 18]);
    expect(profilePictureIndicesForGender('female')).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 19]);
    expect(genderForProfilePictureIndex(0)).toBe('male');
    expect(genderForProfilePictureIndex(8)).toBe('male');
    expect(genderForProfilePictureIndex(18)).toBe('male');
    expect(genderForProfilePictureIndex(9)).toBe('female');
    expect(genderForProfilePictureIndex(17)).toBe('female');
    expect(genderForProfilePictureIndex(19)).toBe('female');
  });

  it('chooser shows small fixed circles, 3 per row', () => {
    const chooser = read('components/settings/ProfilePhotoChooser.tsx');
    expect(chooser).toContain('indices.slice(rowIdx * 3, rowIdx * 3 + 3)');
    expect(chooser).toContain('width: circleSize, height: circleSize');
    expect(chooser).toContain('borderRadius: circleSize / 2');
    expect(chooser).toContain("overflow: 'hidden'");
    expect(chooser).toContain('resizeMode="cover"');
    expect(chooser).not.toContain("width: '90%'");
  });

  it('every photo chooser has the Male/Female toggle', () => {
    const chooser = read('components/settings/ProfilePhotoChooser.tsx');
    expect(chooser).toContain("'Male'");
    expect(chooser).toContain("'Female'");
    expect(chooser).toContain('genderForProfilePictureIndex(selectedIndex)');
    expect(chooser).toContain('onSelect(index)');
    for (const screen of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
    ]) {
      const src = read(screen);
      expect(src).toContain('<ProfilePhotoChooser');
      expect(src).toContain('selectedIndex={visibleProfilePhoto}');
    }
  });
});
