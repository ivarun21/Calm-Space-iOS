import * as fs from 'fs';
import * as path from 'path';
import { uniqueChannelName } from '../lib/realtimeChannel';
import { enqueueAlert, MAX_QUEUED_ALERTS, type AppAlertRequest } from '../lib/appAlert';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const alert = (id: number, title: string, message?: string): AppAlertRequest => ({
  id,
  title,
  message,
  buttons: [{ text: 'OK' }],
});

describe('crash/hang safety', () => {
  it('realtime channel name har mount ke liye alag hai, base naam bacha rehta hai', () => {
    const names = new Set(
      Array.from({ length: 50 }, () => uniqueChannelName('chat_messages_a_b')),
    );
    expect(names.size).toBe(50);
    for (const name of names) expect(name.startsWith('chat_messages_a_b:')).toBe(true);
  });

  it('student/shared realtime screens unique channel naam use karte hain', () => {
    for (const rel of [
      'src/features/student/hooks/useSessionHistory.ts',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/student/screens/PeerScheduleScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'lib/unreadMessages.ts',
    ]) {
      expect(read(rel)).toContain('uniqueChannelName(');
    }
  });

  it('alert queue: dikh raha ya waiting dialog dobara nahi judta', () => {
    const showing = alert(1, 'Error', 'Failed to load');
    expect(enqueueAlert([], showing, alert(2, 'Error', 'Failed to load'))).toEqual([]);
    const waiting = [alert(3, 'Error', 'Failed to load')];
    expect(enqueueAlert(waiting, null, alert(4, 'Error', 'Failed to load'))).toEqual(waiting);
    // Alag message wala dialog judta hai.
    expect(enqueueAlert([], showing, alert(5, 'Error', 'Something else'))).toHaveLength(1);
  });

  it('alert queue cap se zyada nahi badhti, sabse naye bachte hain', () => {
    let queue: AppAlertRequest[] = [];
    for (let i = 1; i <= 10; i += 1) {
      queue = enqueueAlert(queue, null, alert(i, `Error ${i}`));
    }
    expect(queue).toHaveLength(MAX_QUEUED_ALERTS);
    expect(queue.map((r) => r.id)).toEqual([8, 9, 10]);
  });

  it('root par outer + inner error boundary hai, recovery home le jaati hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout.match(/<AppErrorBoundary/g)).toHaveLength(2);
    expect(layout).toContain("onRecover={() => router.replace('/')}");
    // Outer boundary providers/banner/toast/alert host ko bhi gherta hai.
    const outer = layout.indexOf('<AppErrorBoundary');
    expect(outer).toBeLessThan(layout.indexOf('<AuthProvider>'));
    expect(layout.indexOf('<AppAlertHost />')).toBeLessThan(
      layout.lastIndexOf('</AppErrorBoundary>'),
    );
  });

  it('badi lists par limit hai (history, directory, comments, messages)', () => {
    expect(read('src/features/student/hooks/useSessionHistory.ts')).toContain('.limit(100)');
    expect(read('api/Profile.ts')).toContain('.limit(200)');
    expect(read('api/Profile.ts')).toContain('return (data ?? []) as Profile[];');
    expect(read('src/features/community/hooks/useCommunity.ts')).toContain('.limit(200)');
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx')).toContain('.limit(200)');
    expect(read('api/ExpertMessages.ts')).toContain('.limit(1000)');
  });

  it('inbox search null sender_name/message par crash nahi karta', () => {
    const inbox = read('src/features/student/screens/MessagesScreen.tsx');
    expect(inbox).toContain("(message.sender_name ?? '').toLowerCase()");
    expect(inbox).toContain("(message.message ?? '').toLowerCase()");
  });

  it('peer screens null registration par channel nahi kholte', () => {
    expect(read('src/features/student/screens/PeerClientsScreen.tsx'))
      .toContain('if (!profile?.registration_number) return;');
    expect(read('src/features/student/screens/PeerScheduleScreen.tsx'))
      .toContain('if (profile?.registration_number) {');
  });
});
