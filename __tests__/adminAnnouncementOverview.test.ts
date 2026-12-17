import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('admin announcement Overview mein, Logs saaf', () => {
  it('send announcement Overview ko diya gaya, Logs mein nahi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('announcementSender={(');
    expect(home.match(/<NotificationSender/g)).toHaveLength(1);
    const logs = home.slice(home.indexOf("activeTab === 'logs'"));
    expect(logs).toContain('<ActivityLogs />');
    expect(logs).not.toContain('NotificationSender');
    expect(logs).not.toContain('<AnnouncementManager expertId={session?.user.id} />');
  });

  it('bell wali announcement sheet waisi hi hai', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('<AnnouncementManager expertId={session?.user.id} inSheet />');
    expect(home.match(/<AnnouncementManager/g)).toHaveLength(1);
  });

  it('sender Recent Bookings ke upar, overview cards ke neeche hai', () => {
    const overview = read('components/admin/AdminOverview.tsx');
    const cards = overview.indexOf('styles.cardGrid');
    const sender = overview.indexOf('{announcementSender ?');
    const bookings = overview.indexOf('>Recent bookings</Text>');
    expect(cards).toBeGreaterThan(-1);
    expect(sender).toBeGreaterThan(cards);
    expect(bookings).toBeGreaterThan(sender);
  });

  it('expert consultations student messages jaisi row use karta hai', () => {
    const screen = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(screen).toContain('styles.messageItem');
    expect(screen).toContain('sender_profile_picture_index');
    expect(screen).toContain('unread_count');
    expect(screen).not.toContain('styles.userCard');
    expect(screen).not.toContain('Start Chat');
  });
});
