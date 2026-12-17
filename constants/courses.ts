
export const FACULTY = {
  COMMERCE_MANAGEMENT: 'Faculty of Commerce and Management',
  HOTEL_TOURISM_MANAGEMENT: 'Faculty of Hotel and Tourism Management',
  ALLIED_HEALTH_SCIENCES: 'Faculty of Allied Health Sciences',
  AGRICULTURAL_SCIENCES: 'Faculty of Agricultural Sciences',
  APPLIED_BASIC_SCIENCES: 'Faculty of Applied and Basic Sciences',
  DESIGN: 'Faculty of Design',
  MASS_COMMUNICATIONS_MEDIA: 'Faculty of Mass Communications and Media Technology',
  BEHAVIOURAL_SCIENCES: 'Faculty of Behavioural Sciences',
  LAW: 'Faculty of Law',
  EDUCATION: 'Faculty of Education',
  DENTAL_SCIENCES: 'Faculty of Dental Sciences',
  NATUROPATHY_YOGIC: 'Faculty of Naturopathy and Yogic Sciences',
  INDIAN_MEDICAL_SCIENCES: 'Faculty of Indian Medical Sciences',
  NURSING: 'Faculty of Nursing',
  PHARMACY: 'SGT College Of Pharmacy',
  PHYSIOTHERAPY: 'Faculty of Physiotherapy',
  MEDICAL_HEALTH_SCIENCES: 'Faculty of Medical Health Sciences',
  ENGINEERING_TECHNOLOGY: 'Faculty of Engineering Technology',
  HUMANITIES_LIBERAL_ARTS: 'Faculty of Humanities Social Sciences, and Liberal Arts',
};

/**
 * Database enum label for each faculty key. Kuch label key se seedha
 * nahi bante (COMMERCE_MANAGEMENT nahi, COMMERCE_AND_MANAGEMENT hai);
 * galat label bhejne par profile insert fail hokar default faculty
 * aa jati thi, isliye ye map hi asal value deta hai.
 */
export const FACULTY_COURSE_VALUE: Record<keyof typeof FACULTY, string> = {
  COMMERCE_MANAGEMENT: 'FACULTY_OF_COMMERCE_AND_MANAGEMENT',
  HOTEL_TOURISM_MANAGEMENT: 'FACULTY_OF_HOTEL_AND_TOURISM_MANAGEMENT',
  ALLIED_HEALTH_SCIENCES: 'FACULTY_OF_ALLIED_HEALTH_SCIENCES',
  AGRICULTURAL_SCIENCES: 'FACULTY_OF_AGRICULTURAL_SCIENCES',
  APPLIED_BASIC_SCIENCES: 'FACULTY_OF_APPLIED_AND_BASIC_SCIENCES',
  DESIGN: 'FACULTY_OF_DESIGN',
  MASS_COMMUNICATIONS_MEDIA: 'FACULTY_OF_MASS_COMMUNICATIONS_AND_MEDIA_TECHNOLOGY',
  BEHAVIOURAL_SCIENCES: 'FACULTY_OF_BEHAVIOURAL_SCIENCES',
  LAW: 'FACULTY_OF_LAW',
  EDUCATION: 'FACULTY_OF_EDUCATION',
  DENTAL_SCIENCES: 'FACULTY_OF_DENTAL_SCIENCES',
  NATUROPATHY_YOGIC: 'FACULTY_OF_NATUROPATHY_AND_YOGIC_SCIENCES',
  INDIAN_MEDICAL_SCIENCES: 'FACULTY_OF_INDIAN_MEDICAL_SCIENCES',
  NURSING: 'FACULTY_OF_NURSING',
  PHARMACY: 'FACULTY_OF_PHARMACY',
  PHYSIOTHERAPY: 'FACULTY_OF_PHYSIOTHERAPY',
  MEDICAL_HEALTH_SCIENCES: 'FACULTY_OF_MEDICAL_HEALTH_SCIENCES',
  ENGINEERING_TECHNOLOGY: 'FACULTY_OF_ENGINEERING_TECHNOLOGY',
  HUMANITIES_LIBERAL_ARTS: 'FACULTY_OF_HUMANITIES_SOCIAL_SCIENCES_AND_LIBERAL_ARTS',
};

export function facultyCourseValue(key: string): string {
  return FACULTY_COURSE_VALUE[key as keyof typeof FACULTY]
    ?? ('FACULTY_OF_' + key.replace(/\s+/g, '_').toUpperCase());
}

/** Stored course values vary (key, FACULTY_OF_key, or full name). */
export function facultyLabel(course?: string | null): string | null {
  if (!course) return null;
  const byValue = (Object.keys(FACULTY_COURSE_VALUE) as (keyof typeof FACULTY)[])
    .find((k) => FACULTY_COURSE_VALUE[k] === course.toUpperCase());
  if (byValue) return FACULTY[byValue];
  const key = course.replace(/^FACULTY_OF_/, '').toUpperCase();
  if (key in FACULTY) return FACULTY[key as keyof typeof FACULTY];
  const byName = Object.values(FACULTY).find(
    (name) => name.toLowerCase() === course.toLowerCase(),
  );
  if (byName) return byName;
  const words = course.replace(/_/g, ' ').trim().toLowerCase();
  return words ? words.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
}
