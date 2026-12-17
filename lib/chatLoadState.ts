// Chat khulte hi "No messages" flash rokne ka niyam.
// Empty state tabhi dikhe jab cache check + pehla server load
// pura ho jaye aur sach mein koi message na ho.

export type ChatBodyState = 'skeleton' | 'empty' | 'messages' | 'error';

export function resolveChatBodyState(input: {
  messageCount: number;
  initialLoadDone: boolean;
  loadFailed?: boolean;
}): ChatBodyState {
  if (input.messageCount > 0) return 'messages';
  if (!input.initialLoadDone) return 'skeleton';
  if (input.loadFailed) return 'error';
  return 'empty';
}
