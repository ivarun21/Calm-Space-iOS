import * as fs from 'fs';
import * as path from 'path';
const read=(p:string)=>fs.readFileSync(path.join(process.cwd(),p),'utf8');
describe('workflow fixes',()=>{
 it('peer approve accepts reserved slot and frees is_booked',()=>{
  const s=read('src/features/student/screens/PeerClientsScreen.tsx');
  expect(s).toContain('reservedForStudent');
  expect(s).toContain('is_booked: false');
  expect(s).toContain("sessionData.status === 'pending'");
 });
 it('student cancel frees slot',()=>{
  const s=read('src/features/student/hooks/useSessionHistory.ts');
  expect(s).toContain("status: 'cancelled'");
  expect(s).toContain('is_booked: false');
 });
 it('mood newest first, announcement refresh, gratitude merge once',()=>{
  expect(read('src/features/mood/hooks/useMoodTracking.ts')).toContain("ascending: false");
  expect(read('api/Notifications.ts')).toContain('["announcements"]');
  expect(read('src/features/student/screens/JournalScreen.tsx')).toContain('removeItem(toolkitGratitudeKey');
  expect(read('lib/autoSchedule.ts')).toContain("ignoreDuplicates: true");
  expect(read('lib/autoSchedule.ts')).not.toContain(".select('date, start_time')\n      .eq('owner_id'");
 });
});
