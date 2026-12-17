import type { ChatMessage } from '@/types/Message';

// Frontend checks prevent stale cached data from crossing account boundaries.
// Supabase RLS must still enforce actual server-side access.
export function isExpertConversationReady(
    authenticatedUserId: string | null,
    expertProfileId: string | null,
    studentProfileId: string | null,
    requestedStudentId: string | null,
): boolean {
    return Boolean(authenticatedUserId && expertProfileId && studentProfileId &&
        requestedStudentId &&
        authenticatedUserId === expertProfileId &&
        studentProfileId === requestedStudentId &&
        expertProfileId !== studentProfileId);
}

export function isConversationMessage(
    message: Partial<ChatMessage> | null | undefined,
    expertId: string,
    studentId: string,
): boolean {
    if (!message || typeof message.id !== 'string' || !message.id ||
        typeof message.sender_id !== 'string' ||
        typeof message.receiver_id !== 'string') return false;
    return (message.sender_id === expertId && message.receiver_id === studentId) ||
        (message.sender_id === studentId && message.receiver_id === expertId);
}

/** Sender types arrive as 'EXPERT' from messages and 'expert' from profiles. */
export function normalizeSenderType(
    value: unknown,
): 'student' | 'expert' | 'peer' | 'admin' {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return normalized === 'expert' || normalized === 'peer' || normalized === 'admin'
        ? normalized
        : 'student';
}

/**
 * Merge a polled server snapshot with what is already on screen.
 * Optimistic (temp_) messages and realtime arrivals newer than the
 * snapshot must not vanish because a poll started before they landed.
 */
export function mergeChatMessages<T extends { id: string; created_at: string; sender_id?: string; message?: string }>(
    serverMessages: readonly T[],
    currentMessages: readonly T[],
): T[] {
    const serverIds = new Set(serverMessages.map(message => message.id));
    const newestServerTime = serverMessages.reduce((latest, message) => {
        const time = Date.parse(message.created_at);
        return Number.isFinite(time) && time > latest ? time : latest;
    }, Number.NEGATIVE_INFINITY);

    const preserved = currentMessages.filter(message => {
        if (serverIds.has(message.id)) return false;
        if (message.id.startsWith('temp_')) {
            // Realtime/poll may deliver the saved row before the send
            // confirms: drop the optimistic copy it matches.
            const tempTime = Date.parse(message.created_at);
            const confirmed = !!message.sender_id && !!message.message &&
              serverMessages.some(server =>
                server.sender_id === message.sender_id &&
                server.message === message.message &&
                Math.abs(Date.parse(server.created_at) - tempTime) <= 2 * 60 * 1000);
            return !confirmed;
        }
        const time = Date.parse(message.created_at);
        return Number.isFinite(time) && time > newestServerTime;
    });

    const seen = new Set<string>();
    return [...serverMessages, ...preserved]
        .filter(message => {
            if (seen.has(message.id)) return false;
            seen.add(message.id);
            return true;
        })
        .sort((a, b) => {
            const diff = Date.parse(a.created_at) - Date.parse(b.created_at);
            return Number.isFinite(diff) && diff !== 0 ? diff : a.id.localeCompare(b.id);
        });
}

/** Auto-scroll only while the reader is already at (near) the bottom. */
export function isNearChatBottom(input: {
    contentOffsetY: number;
    layoutHeight: number;
    contentHeight: number;
    threshold?: number;
}): boolean {
    const threshold = input.threshold ?? 80;
    if (!Number.isFinite(input.contentHeight) || input.contentHeight <= 0) return true;
    return input.contentOffsetY + input.layoutHeight >= input.contentHeight - threshold;
}

/** The unread dot is only for incoming, unread messages. */
export function isUnreadIncomingMessage(
    message: { is_read?: boolean | null; originalSenderId?: string; sender_id?: string },
    viewerId: string | null | undefined,
): boolean {
    if (!viewerId || message.is_read) return false;
    const actualSender = message.originalSenderId ?? message.sender_id;
    return Boolean(actualSender) && actualSender !== viewerId;
}
