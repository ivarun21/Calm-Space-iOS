import { dobToIso } from '@/lib/accountSettings';
import { facultyLabel } from '@/constants/courses';

describe('registration fields', () => {
  it('converts form DOB to database ISO format', () => {
    expect(dobToIso('15/12/2004')).toBe('2004-12-15');
    expect(dobToIso('05/01/2004')).toBe('2004-01-05');
    expect(dobToIso('31/02/2004')).toBeNull();
    expect(dobToIso('2004-12-15')).toBeNull();
  });

  it('shows faculty for every stored course format', () => {
    expect(facultyLabel('ENGINEERING_TECHNOLOGY'))
      .toBe('Faculty of Engineering Technology');
    expect(facultyLabel('FACULTY_OF_ENGINEERING_TECHNOLOGY'))
      .toBe('Faculty of Engineering Technology');
    expect(facultyLabel('Faculty of Law')).toBe('Faculty of Law');
    expect(facultyLabel(null)).toBeNull();
    expect(facultyLabel('')).toBeNull();
  });
});
