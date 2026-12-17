import { requestEventPush } from '@/lib/notificationService';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import {
  isMissingDeleteRpc,
  planBookingRemoval,
  visibleSessionHistory,
} from '@/lib/bookingDelete';

export const useSessionHistory = (profileId: string | undefined) => {
  const [sessionHistory, setSessionHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const deleting = useRef(new Set<string>());

  const loadSessionHistory = useCallback(async () => {
    if (!profileId) return;
    try {
      setLoadingHistory(true);
      const { data, error } = await supabase
        .from('book_request')
        .select('*')
        .eq('student_id', profileId)
        // Cancelled sessions never sit in the student's history/recent
        // list (admin keeps the full record on the admin side).
        .neq('status', 'cancelled')
        .order('updated_at', { ascending: false })
        // The history renders as one mapped list; cap it so years of
        // bookings cannot make the screen crawl. Newest first.
        .limit(100);

      if (error) throw error;
      setSessionHistory(visibleSessionHistory(data || []));
    } catch (error) {
      logger.error('Error loading session history', error);
      setSessionHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, [profileId]);

  /**
   * Delete (not just cancel) the student's own session:
   * 1. Row leaves the list immediately.
   * 2. delete_my_booking RPC removes it from book_request and keeps an
   *    admin-only archive copy (migration
   *    20261216_community_session_delete_media.sql).
   * 3. Until that migration is live: a direct own-row delete; if the
   *    database policy still blocks that too, the row is cancelled and
   *    the history query above hides it, so it never reappears here.
   * Another student's booking can never be removed: every path is
   * scoped to student_id = this profile (and RLS/RPC enforce it too).
   */
  const deleteSession = async (sessionId: string): Promise<boolean> => {
    if (!profileId || !sessionId || deleting.current.has(sessionId)) return false;
    deleting.current.add(sessionId);
    const previous = sessionHistory;
    try {
      const { data: sessionData, error: fetchError } = await supabase
        .from('book_request').select('*')
        .eq('id', sessionId).eq('student_id', profileId).maybeSingle();
      if (fetchError || !sessionData) throw fetchError || new Error('Session not found');
      const plan = planBookingRemoval(sessionData, profileId);
      if (!plan.allowed) return false;

      // Gone from history/recent at once, whatever path the DB takes.
      setSessionHistory((rows) => rows.filter((row) => row.id !== sessionId));

      let removed = false;
      const { data: rpcResult, error: rpcError } = await supabase
        .rpc('delete_my_booking', { p_booking_id: sessionId });
      if (!rpcError && rpcResult === 'deleted') {
        removed = true;
      } else if (rpcError && !isMissingDeleteRpc(rpcError)) {
        logger.error('delete_my_booking failed, trying direct delete', rpcError);
      }

      if (!removed) {
        const { data: deleted, error: deleteError } = await supabase
          .from('book_request').delete()
          .eq('id', sessionId).eq('student_id', profileId)
          .select('id').maybeSingle();
        if (!deleteError && deleted?.id === sessionId) {
          removed = true;
        } else {
          // Policy still blocks hard delete (migration not live yet):
          // cancel it; the history query hides cancelled rows, and the
          // admin overview still shows the cancelled record.
          const { data: cancelled, error: cancelError } = await supabase
            .from('book_request').update({ status: 'cancelled' })
            .eq('id', sessionId).eq('student_id', profileId)
            .select('id').maybeSingle();
          if (cancelError || !cancelled) {
            throw cancelError || deleteError || new Error('Delete not confirmed');
          }
          logger.error(
            'Booking delete blocked by policy; cancelled + hidden fallback used',
            deleteError,
          );
        }
      }

      if (plan.freeSlot) {
        const table = plan.isPeer ? 'student_schedule' : 'expert_schedule';
        const ownerCol = plan.isPeer ? 'peer_id' : 'expert_id';
        await supabase.from(table)
          .update({ is_available: true, is_booked: false, booked_by: null })
          .eq(ownerCol, sessionData.expert_id)
          .eq('date', sessionData.session_date)
          .eq('start_time', normalizeSessionTime(sessionData.session_time) ?? sessionData.session_time)
          .eq('booked_by', sessionData.student_id);
        void requestEventPush('booking', sessionId);
      }
      return true;
    } catch (error) {
      logger.error('Error deleting session', error);
      setSessionHistory(previous);
      void loadSessionHistory();
      return false;
    } finally {
      deleting.current.delete(sessionId);
    }
  };

  useEffect(() => {
    loadSessionHistory();
    if (!profileId) return undefined;
    // Channel scoped to this student (a shared name collides across
    // mounts/accounts) and filtered to their own rows only.
    const channel = supabase
      .channel(uniqueChannelName(`session_history_${profileId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'book_request',
          filter: `student_id=eq.${profileId}`,
        },
        () => loadSessionHistory(),
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadSessionHistory, profileId]);

  return { sessionHistory, loadingHistory, refreshHistory: loadSessionHistory, deleteSession };
};
