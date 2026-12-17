// Account-specific profile photos. Older expertProfilePic_<reg>,
// persistentExpertData_<reg> and currentExpertData keys are intentionally
// not auto-read: their authenticated owner cannot be established.
export function profilePhotoStorageKey(accountId: string): string {
  return `profilePic_${accountId}`;
}

export function isValidProfilePhotoIndex(index: unknown, count: number): index is number {
  return Number.isInteger(index) && typeof index === 'number' &&
    Number.isInteger(count) && count > 0 && index >= 0 && index < count;
}

export function isConfirmedProfilePhotoUpdate(
  row: { id?: unknown; profile_picture_index?: unknown } | null,
  accountId: string,
  index: number,
): boolean {
  return row?.id === accountId && row.profile_picture_index === index;
}

// Ready-made profile photos (assets/images/profile/picN.png);
// index 0 is pic1. Count comes from the shared list, so adding
// pic19 (smart boy) / pic20 (smart girl) needs no change here.
import { PROFILE_PICTURE_COUNT } from '@/constants/ProfilePhotos';

export { PROFILE_PICTURE_COUNT };

/** Random photo for a brand-new profile that has not chosen one. */
export function randomProfilePictureIndex(count: number = PROFILE_PICTURE_COUNT): number {
  return Math.floor(Math.random() * Math.max(1, count));
}

// pic1-9 are male professions, pic10-18 female, same order.
// pic19 is the smart boy and pic20 the smart girl, so each side
// of the toggle shows 10 photos.
export const PROFILE_PICTURES_PER_GENDER = 9;
export type ProfilePhotoGender = 'male' | 'female';

const MALE_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 18];
const FEMALE_INDICES = [9, 10, 11, 12, 13, 14, 15, 16, 17, 19];

export function genderForProfilePictureIndex(index: number): ProfilePhotoGender {
  return FEMALE_INDICES.includes(index) ? 'female' : 'male';
}

/** Global indices shown for one side of the Male/Female toggle. */
export function profilePictureIndicesForGender(gender: ProfilePhotoGender): number[] {
  return [...(gender === 'female' ? FEMALE_INDICES : MALE_INDICES)];
}

// Profession order inside each gender block (pic1-9 male, pic10-18 female).
const PROFESSION = {
  student: 0, doctor: 1, nurse: 2, engineer: 3, teacher: 4,
  advocate: 5, farmer: 6, psychologist: 7, professor: 8,
} as const;

// Faculty key / stored course value / label words -> profession photo.
const FACULTY_PROFESSION: Record<string, keyof typeof PROFESSION> = {
  ENGINEERING_TECHNOLOGY: 'engineer',
  LAW: 'advocate',
  AGRICULTURAL_SCIENCES: 'farmer',
  EDUCATION: 'teacher',
  BEHAVIOURAL_SCIENCES: 'psychologist',
  NURSING: 'nurse',
  ALLIED_HEALTH_SCIENCES: 'nurse',
  PHYSIOTHERAPY: 'nurse',
  MEDICAL_HEALTH_SCIENCES: 'doctor',
  INDIAN_MEDICAL_SCIENCES: 'doctor',
  DENTAL_SCIENCES: 'doctor',
  NATUROPATHY_YOGIC: 'doctor',
  PHARMACY: 'doctor',
  APPLIED_BASIC_SCIENCES: 'professor',
  HUMANITIES_LIBERAL_ARTS: 'professor',
  COMMERCE_MANAGEMENT: 'student',
  HOTEL_TOURISM_MANAGEMENT: 'student',
  DESIGN: 'student',
  MASS_COMMUNICATIONS_MEDIA: 'student',
};

function facultyKey(faculty?: string | null): string | null {
  if (!faculty) return null;
  const raw = faculty.trim().toUpperCase().replace(/[^A-Z]+/g, '_')
    .replace(/^FACULTY_OF_/, '').replace(/^_+|_+$/g, '');
  if (raw in FACULTY_PROFESSION) return raw;
  // Label forms: "Faculty of Engineering Technology", "SGT College Of Pharmacy"
  const squashed = raw.replace(/_AND_/g, '_').replace(/_COLLEGE_OF_/g, '_');
  if (squashed in FACULTY_PROFESSION) return squashed;
  for (const key of Object.keys(FACULTY_PROFESSION)) {
    if (squashed.includes(key) || key.includes(squashed)) return key;
  }
  if (squashed.includes('ENGINEERING')) return 'ENGINEERING_TECHNOLOGY';
  if (squashed.includes('AGRICULT')) return 'AGRICULTURAL_SCIENCES';
  if (squashed.includes('LAW')) return 'LAW';
  if (squashed.includes('NURSING')) return 'NURSING';
  if (squashed.includes('PHARMACY')) return 'PHARMACY';
  if (squashed.includes('BEHAVIOUR') || squashed.includes('PSYCHOLOG')) return 'BEHAVIOURAL_SCIENCES';
  if (squashed.includes('EDUCATION')) return 'EDUCATION';
  if (squashed.includes('MEDICAL') || squashed.includes('DENTAL') || squashed.includes('NATUROPATHY')) return 'MEDICAL_HEALTH_SCIENCES';
  return null;
}

/**
 * Default photo for a new profile from its faculty, e.g. Engineering
 * gets the engineer photo. Gender variant is random unless known.
 * Unknown faculty falls back to a fully random photo. Only call this
 * when creating a profile; never overwrite a manually chosen photo.
 */
export function facultyProfilePictureIndex(
  faculty?: string | null,
  gender?: ProfilePhotoGender | null,
  count: number = PROFILE_PICTURE_COUNT,
): number {
  const key = facultyKey(faculty);
  if (!key) return randomProfilePictureIndex(count);
  const base = PROFESSION[FACULTY_PROFESSION[key]];
  const female = gender ? gender === 'female' : Math.random() < 0.5;
  const index = female ? base + PROFILE_PICTURES_PER_GENDER : base;
  return index < count ? index : base;
}
