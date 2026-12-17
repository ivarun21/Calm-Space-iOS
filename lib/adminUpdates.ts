// Admin updates jo sach mein save hon (16 Dec 2026).
//
// Pehle admin role change seedha profiles UPDATE tha, purane type par
// eq() ke saath: list/cache purana ho to 0 row milti thi, RLS admin ko
// roke to bhi 0 row (koi error nahi) — dono haal mein "Role change
// failed" aata tha, wajah kabhi dikhti nahi thi. Announcement edit aur
// block bhi isi tarah chup-chaap ruk sakte the.
//
// Ab pehla raasta security-definer RPC hai (migration
// 20261216_admin_block_login_and_updates.sql): server khud admin
// jaanchta hai aur RLS ke purane niyam beech mein nahi aate.
// Migration live na ho to purana seedha raasta fallback hai, lekin
// purane type wali eq() shart ke bina, aur 0 row par dobara padh kar
// pakka kiya jata hai ki asal mein kya save hai. Raw error user ko
// kabhi nahi dikhta.

import { supabase } from './supabase';

export interface AdminUpdateError {
  code?: string;
  message?: string;
}

/** RPC abhi live nahi hai (migration baaki) — tabhi fallback chalega. */
export function isMissingRpcError(error: AdminUpdateError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  const message = (error.message ?? '').toLowerCase();
  return message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'));
}

export type AdminRole = 'STUDENT' | 'PEER' | 'EXPERT';

export function isAdminAssignableRole(value: unknown): value is AdminRole {
  return value === 'STUDENT' || value === 'PEER' || value === 'EXPERT';
}

/** RPC ka jawab row, row-list, type string ya boolean — sab samjho. */
export function roleFromRpcResult(data: unknown): string | null {
  if (typeof data === 'string') return data.toUpperCase();
  if (Array.isArray(data)) return data.length ? roleFromRpcResult(data[0]) : null;
  if (data && typeof data === 'object') {
    const type = (data as { type?: unknown }).type;
    return typeof type === 'string' ? type.toUpperCase() : null;
  }
  return null;
}

export type ChangeUserRoleResult =
  | { ok: true; via: 'rpc' | 'direct' }
  | { ok: false; error: string };

const ROLE_FAILED = 'Role could not be changed right now. Please try again.';

/**
 * Admin dusre user ka role badle. Khud ka aur ADMIN ka role yahan se
 * kabhi nahi badalta; naya signup hamesha STUDENT hi rehta hai.
 */
export async function changeUserRole(
  adminId: string | null | undefined,
  targetId: string | null | undefined,
  newType: string,
  client: any = supabase,
): Promise<ChangeUserRoleResult> {
  if (!adminId || !targetId || adminId === targetId || !isAdminAssignableRole(newType)) {
    return { ok: false, error: 'This role cannot be changed from here.' };
  }
  try {
    const rpc = await client.rpc('admin_set_user_role', {
      target_user_id: targetId,
      new_type: newType,
    });
    if (!rpc.error) {
      // RPC ne row/type wapas diya to wahi pakka saboot hai; sirf
      // boolean aaya to bhi server ne kaam kiya hai.
      const savedType = roleFromRpcResult(rpc.data);
      if (savedType === newType || rpc.data === true) return { ok: true, via: 'rpc' };
      if (savedType !== null) return { ok: false, error: ROLE_FAILED };
      return { ok: true, via: 'rpc' };
    }
    if (!isMissingRpcError(rpc.error)) {
      return { ok: false, error: ROLE_FAILED };
    }
  } catch {
    return { ok: false, error: ROLE_FAILED };
  }

  // Fallback (migration baaki): purane type ki eq() shart nahi — list
  // purani ho tab bhi sahi row badlegi. 0 row aaye to dobara padho:
  // ho sakta hai role pehle hi wahi ho (tab ye safal hai), ya RLS ne
  // chup-chaap roka ho (tab saaf fail, jhooti safalta nahi).
  try {
    const { data, error } = await client
      .from('profiles')
      .update({ type: newType })
      .eq('id', targetId)
      .select('id, type')
      .maybeSingle();
    if (!error && data?.id === targetId &&
        String(data.type).toUpperCase() === newType) {
      return { ok: true, via: 'direct' };
    }
    if (error) return { ok: false, error: ROLE_FAILED };
    const reread = await client
      .from('profiles')
      .select('id, type')
      .eq('id', targetId)
      .maybeSingle();
    if (!reread.error && reread.data?.id === targetId &&
        String(reread.data.type).toUpperCase() === newType) {
      return { ok: true, via: 'direct' };
    }
    return { ok: false, error: ROLE_FAILED };
  } catch {
    return { ok: false, error: ROLE_FAILED };
  }
}

export type SetAdminBlockResult =
  | { ok: true; via: 'rpc' | 'direct' }
  | { ok: false; error: string };

const BLOCK_FAILED = 'Block could not be saved right now. Please try again.';

/**
 * Admin block/unblock. RPC live ho to wahi profiles.is_admin_blocked
 * lagata hai, user ke saare session khatm karta hai aur user_blocks
 * row bhi rakhta hai (UI ki blocked list wahi se aati hai).
 * Migration baaki ho to user_blocks row fallback hai — blocked list
 * turant sahi dikhegi, login-band migration lagte hi pakka hoga
 * (migration purani admin block rows ko backfill karti hai).
 */
export async function setAdminBlock(
  adminId: string | null | undefined,
  targetId: string | null | undefined,
  blocked: boolean,
  client: any = supabase,
): Promise<SetAdminBlockResult> {
  if (!adminId || !targetId || adminId === targetId) {
    return { ok: false, error: 'This user cannot be blocked from here.' };
  }
  try {
    const rpc = await client.rpc('admin_set_user_block', {
      target_user_id: targetId,
      blocked,
    });
    if (!rpc.error) return { ok: true, via: 'rpc' };
    if (!isMissingRpcError(rpc.error)) return { ok: false, error: BLOCK_FAILED };
  } catch {
    return { ok: false, error: BLOCK_FAILED };
  }

  try {
    if (blocked) {
      const { error } = await client
        .from('user_blocks')
        .insert([{ blocker_id: adminId, blocked_id: targetId }]);
      // Pehle se blocked hai to ye safal hai, error nahi.
      if (!error || error.code === '23505') return { ok: true, via: 'direct' };
      return { ok: false, error: BLOCK_FAILED };
    }
    const { error } = await client
      .from('user_blocks')
      .delete()
      .eq('blocker_id', adminId)
      .eq('blocked_id', targetId);
    return error ? { ok: false, error: BLOCK_FAILED } : { ok: true, via: 'direct' };
  } catch {
    return { ok: false, error: BLOCK_FAILED };
  }
}

/**
 * Admin ko sirf un user ids ki list mile jinhone authenticator setup
 * kiya hai — kisi ka secret kabhi nahi. RPC live na ho to null
 * (pata nahi): tab Remove Authenticator button kisi par nahi
 * dikhega, sab par dikhne se behtar hai.
 */
export async function fetchAuthenticatorUserIds(
  adminId: string | null | undefined,
  client: any = supabase,
): Promise<Set<string> | null> {
  if (!adminId) return null;
  try {
    const { data, error } = await client.rpc('admin_list_authenticator_users');
    if (error || !Array.isArray(data)) return null;
    const ids = new Set<string>();
    for (const row of data) {
      const id = typeof row === 'string'
        ? row
        : (row as { user_id?: unknown; id?: unknown })?.user_id ??
          (row as { id?: unknown })?.id;
      if (typeof id === 'string' && id) ids.add(id);
    }
    return ids;
  } catch {
    return null;
  }
}

/**
 * Kya main (signed-in user) admin-blocked hoon? RPC pehle, phir
 * profiles.is_admin_blocked column. Dono na hon (migration baaki)
 * to false — login bina wajah kabhi nahi rukega.
 */
export async function fetchAdminBlockedStatus(
  userId: string | null | undefined,
  client: any = supabase,
): Promise<boolean> {
  if (!userId) return false;
  try {
    const rpc = await client.rpc('am_i_admin_blocked');
    if (!rpc.error && typeof rpc.data === 'boolean') return rpc.data;
    if (!rpc.error && rpc.data != null) return rpc.data === true;
  } catch {
    // Column wala raasta neeche hai.
  }
  try {
    const { data, error } = await client
      .from('profiles')
      .select('is_admin_blocked')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return false;
    return data.is_admin_blocked === true;
  } catch {
    return false;
  }
}

export const ADMIN_BLOCKED_MESSAGE =
  'Your account has been blocked by the admin. Please contact the university help desk.';

/** Blocked hone par login screen par dikhne wala sandesh, device par. */
export const ADMIN_BLOCKED_NOTICE_KEY = 'admin_blocked_notice';

export interface AnnouncementEdit {
  id: string;
  title: string;
  message: string;
  receiver_type: string;
  priority: string;
}

export type UpdateAnnouncementResult =
  | { ok: true; via: 'rpc' | 'direct'; data: any }
  | { ok: false; error: string };

const ANNOUNCEMENT_FAILED = 'Announcement could not be updated right now. Please try again.';

/**
 * Announcement edit (expert/admin). RPC pehle taaki purani RLS
 * chup-chaap 0 row na de; migration baaki ho to seedha update, aur
 * wapas aayi row se pakka jaanch.
 */
export async function updateAnnouncement(
  edit: AnnouncementEdit,
  client: any = supabase,
): Promise<UpdateAnnouncementResult> {
  if (!edit?.id) return { ok: false, error: ANNOUNCEMENT_FAILED };
  const fields = {
    title: edit.title,
    message: edit.message,
    receiver_type: edit.receiver_type,
    priority: edit.priority,
  };
  try {
    const rpc = await client.rpc('update_announcement', {
      announcement_id: edit.id,
      new_title: fields.title,
      new_message: fields.message,
      new_receiver_type: fields.receiver_type,
      new_priority: fields.priority,
    });
    if (!rpc.error) {
      const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      if (row && String(row.id) === String(edit.id) &&
          row.title === fields.title && row.message === fields.message) {
        return { ok: true, via: 'rpc', data: row };
      }
      return { ok: false, error: ANNOUNCEMENT_FAILED };
    }
    if (!isMissingRpcError(rpc.error)) return { ok: false, error: ANNOUNCEMENT_FAILED };
  } catch {
    return { ok: false, error: ANNOUNCEMENT_FAILED };
  }

  try {
    const { data, error } = await client
      .from('notifications')
      .update(fields)
      .eq('id', edit.id)
      .select()
      .maybeSingle();
    if (!error && data && String(data.id) === String(edit.id) &&
        data.title === fields.title && data.message === fields.message) {
      return { ok: true, via: 'direct', data };
    }
    return { ok: false, error: ANNOUNCEMENT_FAILED };
  } catch {
    return { ok: false, error: ANNOUNCEMENT_FAILED };
  }
}
