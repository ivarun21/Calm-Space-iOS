import { filterAdminUsers } from '@/lib/adminUserSearch';
import * as fs from 'fs';
import * as path from 'path';

// 16 Dec 2026: admin panel mein user search karte hi screen crash
// ho jaati thi (help/signout page dikhta tha). Wajah: 7 purane
// accounts ka registration_number khaali (null) hai aur search
// u.reg_no.toString() chala raha tha.
const users = [
  { name: 'Manushree', email: 'manushree979@gmail.com', reg_no: null, type: 'STUDENT' },
  { name: 'Laksh Madan', email: 'counpsychologist_calmspaces@sgtuniversity.org', reg_no: null, type: 'EXPERT' },
  { name: 'Test One', email: 'helpdesk.calmspaces+test1@sgtuniversity.org', reg_no: 900000101, type: 'STUDENT' },
  { name: null, email: null, reg_no: null, type: 'PEER' },
];

describe('admin user search', () => {
  it('khaali registration number par crash nahi hota', () => {
    expect(() => filterAdminUsers(users, 'xyz', null)).not.toThrow();
    expect(filterAdminUsers(users, 'xyz', null)).toEqual([]);
  });

  it('naam, email aur registration se match karta hai', () => {
    expect(filterAdminUsers(users, 'manushree', null)).toHaveLength(1);
    expect(filterAdminUsers(users, 'TEST1@', null)).toHaveLength(1);
    expect(filterAdminUsers(users, '900000101', null)).toHaveLength(1);
  });

  it('khaali search par sab, type filter ke saath sirf wahi type', () => {
    expect(filterAdminUsers(users, '', null)).toHaveLength(4);
    expect(filterAdminUsers(users, '', 'EXPERT')).toHaveLength(1);
    expect(filterAdminUsers(users, 'laksh', 'STUDENT')).toHaveLength(0);
  });

  it('screen purana crash wala filter istemal nahi karti', () => {
    const screen = fs.readFileSync(
      path.join(process.cwd(), 'src/features/admin/screens/AdminHomeScreen.tsx'), 'utf8');
    expect(screen).toContain('filterAdminUsers(users, searchQuery, userTypeFilter)');
    expect(screen).not.toContain('reg_no.toString()');
  });

  it('Change User Type mein sirf Student, Peer, Expert — ADMIN nahi', () => {
    const modal = fs.readFileSync(
      path.join(process.cwd(), 'components/admin/modals/UserTypeModal.tsx'), 'utf8');
    expect(modal).toContain("['STUDENT', 'PEER', 'EXPERT']");
    expect(modal).not.toContain("'ADMIN'");
    const screen = fs.readFileSync(
      path.join(process.cwd(), 'src/features/admin/screens/AdminHomeScreen.tsx'), 'utf8');
    expect(screen).not.toContain('Make ADMIN');
  });
});
