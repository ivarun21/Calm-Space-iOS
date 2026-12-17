import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { ChatMessage } from '@/types/Message';
import { isConversationMessage } from '@/lib/chatConversationSafety';
import {
  isAuthenticatedMessageAccount,
  isAuthenticatedChatParticipant,
  isMessageForAccount,
  isConfirmedMessageInsert,
} from '@/lib/messageAccessSafety';

async function authenticatedAccountId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user?.id ?? null;
}


// Fetch messages for a specific user (sent or received)
export const useMessagesByUserId = (userId: string | null | undefined) => {
  return useQuery<ChatMessage[]>({
    queryKey: ["messages", userId],
    queryFn: async () => {
      if (!userId) return [];
      if (!isAuthenticatedMessageAccount(userId, await authenticatedAccountId())) {
        throw new Error('Cannot load another account\'s messages');
      }

      // Latest 1000 only: an unbounded all-history fetch grows until
      // the screen hangs. Reversed back to oldest-first below.
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(1000);

      if (error) throw new Error('Unable to load messages');
      // A request started before logout/account-switch must not deliver stale data.
      if (!isAuthenticatedMessageAccount(userId, await authenticatedAccountId())) {
        throw new Error('Account changed while loading messages');
      }
      return [...(data ?? [])].reverse().filter((row) => isMessageForAccount(row, userId)) as ChatMessage[];
    },
    enabled: !!userId,
  });
};

// Insert a new message
export const useInsertMessage = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (newMessage: Omit<ChatMessage, "id" | "created_at">) => {
      if (!isAuthenticatedMessageAccount(newMessage.sender_id, await authenticatedAccountId()) ||
          !newMessage.receiver_id || newMessage.receiver_id === newMessage.sender_id) {
        throw new Error('Cannot send a message on behalf of another account');
      }
      const { data, error } = await supabase
        .from("messages")
        .insert([
          {
            ...newMessage,
            created_at: new Date().toISOString(),
          },
        ])
        .select()
        .maybeSingle();

      if (error || !isConfirmedMessageInsert(data, newMessage)) {
        throw new Error('Message send could not be confirmed');
      }
      return data as ChatMessage;
    },
    onSuccess: (data) => {
      // Invalidate both expert & student cache
      queryClient.invalidateQueries({
        queryKey: ["chatMessages", data.sender_id, data.receiver_id],
      });
      queryClient.invalidateQueries({
        queryKey: ["chatMessages", data.receiver_id, data.sender_id],
      });
    },
  });
};


// Delete a message
export const useDeleteMessage = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const accountId = await authenticatedAccountId();
      if (!id || !accountId) throw new Error('Sign in before deleting a message');

      // Delete only messages authored by this account. RLS must enforce this too.
      const { data, error } = await supabase
        .from("messages")
        .delete()
        .eq("id", id)
        .eq("sender_id", accountId)
        .select("id")
        .maybeSingle();

      if (error || data?.id !== id) {
        throw new Error('Message deletion was not confirmed');
      }
      return { id, accountId };
    },
    onSuccess: ({ accountId }) => {
      // Invalidate account-scoped lists rather than writing an unscoped cache key.
      void queryClient.invalidateQueries({ queryKey: ["messages", accountId] });
      void queryClient.invalidateQueries({ queryKey: ["chatMessages"] });
    },
  });
};


export const useChatMessages = (expertId: string | null | undefined, studentId: string | null | undefined) => {
  return useQuery<ChatMessage[]>({
    queryKey: ["chatMessages", expertId, studentId],
    queryFn: async () => {
      if (!expertId || !studentId) return [];
      if (!isAuthenticatedChatParticipant(await authenticatedAccountId(), expertId, studentId)) {
        throw new Error('Cannot read a conversation for other accounts');
      }

      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .or(
          `and(sender_id.eq.${expertId},receiver_id.eq.${studentId}),and(sender_id.eq.${studentId},receiver_id.eq.${expertId})`
        )
        .order("created_at", { ascending: false })
        .limit(1000);

      if (error) throw new Error('Unable to load conversation');
      if (!isAuthenticatedChatParticipant(await authenticatedAccountId(), expertId, studentId)) {
        throw new Error('Account changed while loading conversation');
      }
      return [...(data ?? [])].reverse().filter((row) => isConversationMessage(row, expertId, studentId)) as ChatMessage[];
    },
    enabled: !!expertId && !!studentId,
  });
};
