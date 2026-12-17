import * as fs from 'fs';
import * as path from 'path';
import { resolveChatBodyState } from '../lib/chatLoadState';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('chat load state (no "No messages" flash)', () => {
  it('load pura hone se pehle skeleton, empty kabhi nahi', () => {
    expect(resolveChatBodyState({ messageCount: 0, initialLoadDone: false }))
      .toBe('skeleton');
  });

  it('cache se messages hon to turant messages, load baaki ho tab bhi', () => {
    expect(resolveChatBodyState({ messageCount: 3, initialLoadDone: false }))
      .toBe('messages');
  });

  it('sach mein khaali chat load ke baad hi empty dikhata hai', () => {
    expect(resolveChatBodyState({ messageCount: 0, initialLoadDone: true }))
      .toBe('empty');
  });

  it('load fail ho to empty ka jhooth nahi, error dikhta hai', () => {
    expect(resolveChatBodyState({
      messageCount: 0, initialLoadDone: true, loadFailed: true,
    })).toBe('error');
  });

  it('messages hon aur baad ka poll fail ho to messages hi rahen', () => {
    expect(resolveChatBodyState({
      messageCount: 2, initialLoadDone: true, loadFailed: true,
    })).toBe('messages');
  });
});

describe('screens par skeleton guard laga hai', () => {
  const screens = [
    'src/features/student/screens/ChatScreen.tsx',
    'src/features/expert/screens/ExpertChatScreen.tsx',
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ];

  it.each(screens)('%s empty se pehle skeleton jaanchta hai', (rel) => {
    const src = read(rel);
    expect(src).toContain('resolveChatBodyState');
    expect(src).toContain('ChatLoadingSkeleton');
    // Skeleton ki jaanch empty text se pehle aati hai.
    const skeletonAt = src.indexOf('ChatLoadingSkeleton');
    const emptyAt = Math.min(
      ...['No messages yet', 'No Conversations Yet', 'No Messages']
        .map((text) => src.indexOf(text))
        .filter((at) => at >= 0),
    );
    expect(skeletonAt).toBeLessThan(emptyAt);
  });

  it('dono chat screens par messages fade se aate hain', () => {
    expect(read(screens[0])).toContain('ChatFadeIn');
    expect(read(screens[1])).toContain('ChatFadeIn');
  });
});
