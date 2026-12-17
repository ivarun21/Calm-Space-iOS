import {
    isConversationMessage, isExpertConversationReady, isNearChatBottom,
    isUnreadIncomingMessage, mergeChatMessages, normalizeSenderType,
} from '@/lib/chatConversationSafety';

describe('expert chat identity and message isolation', () => {
    it('waits until both profiles match the signed-in expert and requested student', () => {
        expect(isExpertConversationReady('expert-a', 'expert-a', 'student-a', 'student-a')).toBe(true);
        expect(isExpertConversationReady('expert-a', null, 'student-a', 'student-a')).toBe(false);
    });

    it('rejects a cached expert profile after account switching', () => {
        expect(isExpertConversationReady('expert-b', 'expert-a', 'student-a', 'student-a')).toBe(false);
    });

    it('rejects a stale or self-addressed student profile', () => {
        expect(isExpertConversationReady('expert-a', 'expert-a', 'student-b', 'student-a')).toBe(false);
        expect(isExpertConversationReady('expert-a', 'expert-a', 'expert-a', 'expert-a')).toBe(false);
    });

    it('accepts messages in either direction for this conversation', () => {
        expect(isConversationMessage({ id: '1', sender_id: 'expert', receiver_id: 'student' }, 'expert', 'student')).toBe(true);
        expect(isConversationMessage({ id: '2', sender_id: 'student', receiver_id: 'expert' }, 'expert', 'student')).toBe(true);
    });

    it('ignores messages involving any third party or malformed payload', () => {
        expect(isConversationMessage({ id: '3', sender_id: 'other', receiver_id: 'expert' }, 'expert', 'student')).toBe(false);
        expect(isConversationMessage({ id: '4', sender_id: 'expert', receiver_id: 'other' }, 'expert', 'student')).toBe(false);
        expect(isConversationMessage(null, 'expert', 'student')).toBe(false);
        expect(isConversationMessage({ sender_id: 'expert', receiver_id: 'student' }, 'expert', 'student')).toBe(false);
    });
});

describe('chat poll merge', () => {
    const msg = (id: string, created_at: string) => ({ id, created_at });

    it('keeps optimistic messages the snapshot does not know yet', () => {
        const merged = mergeChatMessages(
            [msg('a', '2026-12-14T10:00:00Z')],
            [msg('a', '2026-12-14T10:00:00Z'), msg('temp_1', '2026-12-14T10:01:00Z')],
        );
        expect(merged.map(m => m.id)).toEqual(['a', 'temp_1']);
    });

    it('keeps realtime arrivals newer than the snapshot, drops stale ones', () => {
        const merged = mergeChatMessages(
            [msg('a', '2026-12-14T10:00:00Z'), msg('b', '2026-12-14T10:02:00Z')],
            [msg('old', '2026-12-14T09:00:00Z'), msg('new', '2026-12-14T10:03:00Z')],
        );
        expect(merged.map(m => m.id)).toEqual(['a', 'b', 'new']);
    });

    it('drops the optimistic copy once realtime delivers the saved row', () => {
        const real = { id: 'real', created_at: '2026-12-14T10:01:05Z', sender_id: 'me', message: 'hi' };
        const temp = { id: 'temp_1', created_at: '2026-12-14T10:01:00Z', sender_id: 'me', message: 'hi' };
        expect(mergeChatMessages([real], [temp]).map(m => m.id)).toEqual(['real']);
    });

    it('dedupes and sorts by time', () => {
        const merged = mergeChatMessages(
            [msg('b', '2026-12-14T10:02:00Z'), msg('a', '2026-12-14T10:00:00Z')],
            [msg('a', '2026-12-14T10:00:00Z')],
        );
        expect(merged.map(m => m.id)).toEqual(['a', 'b']);
    });
});

describe('chat scroll + unread + sender type helpers', () => {
    it('auto-scrolls only near the bottom', () => {
        expect(isNearChatBottom({ contentOffsetY: 900, layoutHeight: 100, contentHeight: 1000 })).toBe(true);
        expect(isNearChatBottom({ contentOffsetY: 0, layoutHeight: 100, contentHeight: 1000 })).toBe(false);
        expect(isNearChatBottom({ contentOffsetY: 0, layoutHeight: 100, contentHeight: 0 })).toBe(true);
    });

    it('unread dot only for incoming unread messages', () => {
        expect(isUnreadIncomingMessage({ is_read: false, originalSenderId: 'them' }, 'me')).toBe(true);
        expect(isUnreadIncomingMessage({ is_read: false, originalSenderId: 'me' }, 'me')).toBe(false);
        expect(isUnreadIncomingMessage({ is_read: true, originalSenderId: 'them' }, 'me')).toBe(false);
        expect(isUnreadIncomingMessage({ is_read: false, sender_id: 'them' }, null)).toBe(false);
    });

    it('normalizes sender types from messages and profiles', () => {
        expect(normalizeSenderType('EXPERT')).toBe('expert');
        expect(normalizeSenderType('peer')).toBe('peer');
        expect(normalizeSenderType(' Admin ')).toBe('admin');
        expect(normalizeSenderType(undefined)).toBe('student');
        expect(normalizeSenderType('STUDENT')).toBe('student');
    });
});
