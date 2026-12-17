import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { canChangeUserRole, recordAudit } from '@/lib/integrity';
import { fetchAdminProfileList } from '@/lib/publicProfiles';
import { AdminUser, UserStatistics } from '@/types/Admin';
import Toast from 'react-native-toast-message';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { useAuth } from '@/providers/AuthProvider';
import {
  verifyActiveAdminAccount, isAllowedAdminRoleChange,
  normalizeAdminRequestStatus,
} from '@/lib/adminAccountSafety';
import { changeUserRole, fetchAuthenticatorUserIds } from '@/lib/adminUpdates';
import { uniqueChannelName } from '@/lib/realtimeChannel';

export const useAdminUsers = (activeTab: string, enabled = true) => {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const activeAccount = useRef<string | null>(accountId);
  activeAccount.current = accountId;
  const changingTypeNow = useRef(false);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [changingType, setChangingType] = useState(false);
  // Kin users ne authenticator setup kiya hai; null = abhi pata nahi
  // (RPC/migration baaki) — tab Remove button kisi par nahi dikhta.
  const [authenticatorIds, setAuthenticatorIds] = useState<ReadonlySet<string> | null>(null);

  // Never show the previous account's cached profile list during an account switch.
  const visibleUsers = loadedFor === accountId ? users : [];
  const stats: UserStatistics = {
    studentCount: visibleUsers.filter(u => u.type === 'STUDENT').length,
    expertCount: visibleUsers.filter(u => u.type === 'EXPERT').length,
    peerCount: visibleUsers.filter(u => u.type === 'PEER').length,
    totalCount: visibleUsers.length,
  };

  const fetchUsers = useCallback(async () => {
    const viewer = accountId;
    if (!viewer) {
      setUsers([]);
      setLoadedFor(null);
      return;
    }
    const cached = peekScreenCache<AdminUser[]>(viewer, 'admin-users');
    if (cached) {
      setUsers(cached);
      setLoadedFor(viewer);
    }
    setLoadingUsers(!cached);
    try {
      if (!await verifyActiveAdminAccount(viewer)) {
        if (activeAccount.current === viewer) {
          setUsers([]);
          setLoadedFor(null);
        }
        return;
      }

      const { data, error } = await fetchAdminProfileList();
      if (error) throw new Error('Admin user list unavailable');
      if (activeAccount.current !== viewer) return;

      const allUsers: AdminUser[] = (data || []).map(p => ({
        id: p.id,
        name: p.name || 'User',
        username: p.username || (p.registration_number ? String(p.registration_number) : ''),
        reg_no: Number(p.registration_number) || 0,
        email: p.email || 'N/A',
        course: p.course || 'N/A',
        type: p.type,
        request_status: normalizeAdminRequestStatus(p.request_status),
        phone: p.phone_number || 0,
        dob: p.date_of_birth || 'N/A',
        details: 'N/A',
        category: p.type?.toLowerCase() || 'student',
      }));
      const typeOrder: Record<string, number> = { STUDENT: 1, EXPERT: 2, PEER: 3, ADMIN: 4 };
      allUsers.sort((a, b) => (typeOrder[a.type] || 99) - (typeOrder[b.type] || 99) ||
        a.name.localeCompare(b.name));
      if (activeAccount.current === viewer) {
        setUsers(allUsers);
        setLoadedFor(viewer);
        saveScreenCache(viewer, 'admin-users', allUsers);
        void fetchAuthenticatorUserIds(viewer).then((ids) => {
          if (activeAccount.current === viewer) setAuthenticatorIds(ids);
        });
      }
    } catch {
      if (activeAccount.current === viewer && !cached) {
        setUsers([]);
        setLoadedFor(null);
      }
    } finally {
      if (activeAccount.current === viewer) setLoadingUsers(false);
    }
  }, [accountId]);

  const handleChangeUserType = async (userId: string, userName: string, newType: string): Promise<boolean> => {
    const viewer = accountId;
    if (!isAllowedAdminRoleChange(viewer, userId, newType) || changingTypeNow.current) {
      return false;
    }
    // Clark-Wilson separation of duties: never your own role.
    if (!canChangeUserRole({ actorId: viewer, actorRole: 'ADMIN', targetId: userId, newRole: newType }).ok) {
      return false;
    }
    const currentUser = visibleUsers.find(user => user.id === userId);
    if (!currentUser || currentUser.type === newType) return false;

    changingTypeNow.current = true;
    setChangingType(true);
    const previousType = currentUser.type;
    // UI turant badlo; server mana kare to wapas purana kar denge.
    setUsers(previous => {
      const next = previous.map(user =>
        user.id === userId ? { ...user, type: newType, category: newType.toLowerCase() } : user);
      if (viewer) saveScreenCache(viewer, 'admin-users', next);
      return next;
    });
    try {
      if (!await verifyActiveAdminAccount(viewer)) {
        throw new Error('Admin session could not be verified');
      }
      // Pakka raasta RPC hai; migration baaki ho to seedha update
      // fallback hai (purane type ki eq() shart ke bina — wahi
      // shart purani list par 0 row dekar role change girati thi).
      const result = await changeUserRole(viewer, userId, newType);
      if (!result.ok) throw new Error(result.error);
      void recordAudit('role.change', 'profiles', userId, { from: previousType, to: newType });
      Toast.show({ type: 'success', text1: 'User type updated', text2: `${userName} is now ${newType}` });
      return true;
    } catch {
      setUsers(previous => {
        const next = previous.map(user =>
          user.id === userId
            ? { ...user, type: previousType, category: previousType.toLowerCase() }
            : user);
        if (viewer) saveScreenCache(viewer, 'admin-users', next);
        return next;
      });
      Toast.show({ type: 'error', text1: 'Role change failed', text2: 'Refresh and try again.' });
      return false;
    } finally {
      changingTypeNow.current = false;
      setChangingType(false);
    }
  };

  useEffect(() => {
    setUsers([]);
    setLoadedFor(null);
    setAuthenticatorIds(null);
    if (activeTab !== 'home' || !enabled || !accountId) {
      setLoadingUsers(false);
      return;
    }
    void fetchUsers();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(uniqueChannelName('admin_users_' + accountId))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' },
        () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => { void fetchUsers(); }, 1500);
        })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [activeTab, enabled, accountId, fetchUsers]);

  const markAuthenticatorRemoved = useCallback((userId: string) => {
    setAuthenticatorIds(previous => {
      if (!previous) return previous;
      const next = new Set(previous);
      next.delete(userId);
      return next;
    });
  }, []);

  return {
    users: visibleUsers, loadingUsers, stats, changingType, fetchUsers, handleChangeUserType,
    authenticatorIds, markAuthenticatorRemoved,
  };
};
