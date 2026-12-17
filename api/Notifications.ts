import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Notification } from "@/types/Notification";
import { audiencesForProfile, visibleAnnouncements, withoutConsultationCompleted, isConsultationCompletedMessage } from "@/lib/announcements";
import { logger } from "@/lib/logger";
import { requestEventPush } from "@/lib/notificationService";
import { updateAnnouncement } from "@/lib/adminUpdates";
import {
  isAuthenticatedNotificationOwner,
  isAuthorizedNotificationAuthor,
  isValidNotificationDraft,
  isConfirmedNotificationInsert,
  isConfirmedNotificationDelete,
  isConfirmedNotificationUpdate,
} from "@/lib/notificationAccessSafety";

async function getAuthenticatedId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user?.id ?? null;
}

/** Every announcement, for expert/admin management (edit/delete any). */
export const useAllAnnouncements = (managerId: string | null | undefined) => {
  return useQuery<Notification[]>({
    queryKey: ["notifications", "manage-all", managerId],
    queryFn: async () => {
      if (!managerId) return [];
      if (!isAuthenticatedNotificationOwner(managerId, await getAuthenticatedId())) {
        throw new Error('Cannot load announcements for another account');
      }
      await assertAnnouncementManager(managerId);
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error('Unable to load announcements');
      // Consultation-completed message announcement nahi hai.
      return withoutConsultationCompleted((data ?? []) as Notification[]);
    },
    enabled: !!managerId,
  });
};

/** Back-compat name: the manager list is no longer own-only. */
export const useNotificationsByExpertId = useAllAnnouncements;

/** Fresh profile check: only EXPERT/ADMIN may manage announcements. */
async function assertAnnouncementManager(userId: string): Promise<void> {
  const { data: profile, error } = await supabase
    .from('profiles').select('id, type').eq('id', userId).maybeSingle();
  if (error || !profile || !['EXPERT', 'ADMIN'].includes(String(profile.type))) {
    throw new Error('Announcement permission could not be verified');
  }
}

export const useInsertNotification = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (newNotification: Omit<Notification, "id">) => {
      const senderId = await getAuthenticatedId();
      // Session complete ka message announcement bankar nahi jayega;
      // complete sirf booking status mein mark hota hai.
      if (isConsultationCompletedMessage(newNotification)) {
        throw new Error('Session completion is not an announcement');
      }
      if (!isAuthenticatedNotificationOwner(newNotification.sender_id, senderId) ||
          !isValidNotificationDraft(newNotification)) {
        throw new Error('Invalid announcement or account');
      }

      // Never trust caller-provided sender name or role. Validate the role
      // against a fresh profile read before attempting to save.
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, name, type')
        .eq('id', senderId!)
        .maybeSingle();
      if (profileError || !profile || !isAuthorizedNotificationAuthor(senderId, profile, newNotification.sender_type)) {
        throw new Error('Announcement permission could not be verified');
      }
      if (!isAuthenticatedNotificationOwner(senderId, await getAuthenticatedId())) {
        throw new Error('Account changed while preparing announcement');
      }

      const announcement: Omit<Notification, 'id'> = {
        sender_id: senderId!,
        sender_name: (profile.name as string).trim(),
        sender_type: newNotification.sender_type,
        receiver_type: newNotification.receiver_type,
        title: newNotification.title.trim(),
        message: newNotification.message.trim(),
        priority: newNotification.priority,
        is_read: false,
        created_at: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from("notifications")
        .insert([announcement])
        .select()
        .maybeSingle();

      if (error || !isConfirmedNotificationInsert(data, announcement)) {
        throw new Error('Announcement save was not confirmed');
      }
      return data as Notification;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["announcements"] });
      // Push to the audience (app open or closed); server verifies.
      if (data?.id) void requestEventPush('announcement', String(data.id));
    },
  });
};

export const useDeleteNotification = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const senderId = await getAuthenticatedId();
      if (!id || !senderId) throw new Error('Sign in before deleting an announcement');
      await assertAnnouncementManager(senderId);

      const { data, error } = await supabase
        .from("notifications")
        .delete()
        .eq("id", id)
        .select('id')
        .maybeSingle();

      if (error || !isConfirmedNotificationDelete(data, id)) {
        throw new Error('Announcement deletion was not confirmed');
      }
      return { id, senderId };
    },
    onSuccess: ({ senderId }) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
};

/** Edit any announcement (expert/admin, confirmed write, logged). */
export const useUpdateNotification = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      title: string;
      message: string;
      receiver_type: Notification['receiver_type'];
      priority: Notification['priority'];
      sender_id: string;
      sender_type: Notification['sender_type'];
    }) => {
      const actorId = await getAuthenticatedId();
      if (!input.id || !actorId) throw new Error('Sign in before editing an announcement');
      await assertAnnouncementManager(actorId);
      const draft = {
        sender_id: input.sender_id,
        sender_type: input.sender_type,
        receiver_type: input.receiver_type,
        title: input.title.trim(),
        message: input.message.trim(),
        priority: input.priority,
      };
      if (!isValidNotificationDraft(draft)) throw new Error('Invalid announcement');
      // RPC pehle: purani RLS announcement edit ko chup-chaap
      // 0 row dekar gira deti thi. Migration baaki ho to helper
      // seedha update karke wapas aayi row se pakka jaanchta hai.
      const result = await updateAnnouncement({
        id: input.id,
        title: draft.title,
        message: draft.message,
        receiver_type: draft.receiver_type,
        priority: draft.priority,
      });
      if (!result.ok ||
          !isConfirmedNotificationUpdate(result.data, { ...draft, id: input.id })) {
        throw new Error('Announcement update was not confirmed');
      }
      return result.data as Notification;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
  });
};

/** Announcements addressed to this profile's audience (receiver side). */
export const useAnnouncements = (profileType: string | null | undefined) => {
  const audiences = audiencesForProfile(profileType);
  return useQuery<Notification[]>({
    queryKey: ["announcements", audiences.join(",")],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, sender_id, sender_name, sender_type, receiver_type, title, message, priority, is_read, created_at")
        .in("receiver_type", audiences)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) {
        // Keep the real cause in logs (missing table/policy shows up
        // here as a PostgREST code) instead of hiding it entirely.
        logger.warn('Announcements query failed', error.code ?? error.message);
        throw new Error('Unable to load announcements');
      }
      return visibleAnnouncements((data ?? []) as Notification[], profileType, 20);
    },
    enabled: !!profileType,
    retry: 2,
    staleTime: 1000 * 60 * 5,
  });
};
