/**
 * Blocked-user state for the signed-in account.
 * Reloads on account switch so one account's blocks never leak into
 * another account's feed on a shared device.
 *
 * Ek hi screen par kai instance ho sakte hain (chat + admin block
 * toggle): ek jagah block/unblock ho to baaki instance bhi turant
 * taaza ho jaate hain, warna banner/button purani haalat dikhata
 * rehta tha.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { blockUser, loadBlockedIds, unblockUser } from '@/lib/userSafety';
import { setBlockedSenderIds } from '@/lib/notificationNavigation';

type ReloadListener = () => void;
const listenersByViewer = new Map<string, Set<ReloadListener>>();

function notifyBlockedChanged(viewerId: string, except?: ReloadListener): void {
  listenersByViewer.get(viewerId)?.forEach((listener) => {
    if (listener !== except) listener();
  });
}

export function useBlockedUsers(viewerId: string | null) {
  const [blockedIds, setBlockedIds] = useState<ReadonlySet<string>>(new Set());
  const activeViewer = useRef(viewerId);
  activeViewer.current = viewerId;

  const reload = useCallback(async () => {
    if (!viewerId) {
      setBlockedIds(new Set());
      setBlockedSenderIds(new Set());
      return;
    }
    const ids = await loadBlockedIds(viewerId);
    if (activeViewer.current === viewerId) {
      setBlockedIds(ids);
      // Foreground message notifications from blocked senders stay silent.
      setBlockedSenderIds(ids);
    }
  }, [viewerId]);

  useEffect(() => {
    setBlockedIds(new Set());
    void reload();
    if (!viewerId) return;
    const listener: ReloadListener = () => { void reload(); };
    const set = listenersByViewer.get(viewerId) ?? new Set();
    set.add(listener);
    listenersByViewer.set(viewerId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) listenersByViewer.delete(viewerId);
    };
  }, [reload, viewerId]);

  const reloadAndNotify = useCallback(async () => {
    await reload();
    if (viewerId) notifyBlockedChanged(viewerId);
  }, [reload, viewerId]);

  const block = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await blockUser(viewerId, blockedId);
      // Reflect the real stored state even when the server write failed:
      // the device list already hides this author.
      if (activeViewer.current === viewerId) await reloadAndNotify();
      return ok;
    },
    [viewerId, reloadAndNotify],
  );

  const unblock = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await unblockUser(viewerId, blockedId);
      // A failed server unblock means the server copy still blocks; the
      // reload shows that instead of pretending the unblock succeeded.
      if (activeViewer.current === viewerId) await reloadAndNotify();
      return ok;
    },
    [viewerId, reloadAndNotify],
  );

  return { blockedIds, block, unblock, reloadBlocked: reloadAndNotify };
}
