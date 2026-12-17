import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { logger } from '@/lib/logger';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { presenceLabel, withDateSeparators, type ChatListItem } from '@/lib/chatDates';
import { QuotedBlock, ReplyBar, SwipeToReply } from '@/components/chat/ReplyQuote';
import { messagesById, quoteFor, toReplyTarget, type ReplyTarget } from '@/lib/chatReply';
import { shouldCatchUp, shouldRetry } from '@/lib/realtimeChannel';
import { FlatList, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { validateChatMessage } from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage } from '@/types/Message';
import { notifyNewMessage } from '@/lib/backgroundNotifications';
import { isExpertConversationReady, isConversationMessage, isNearChatBottom, mergeChatMessages } from '@/lib/chatConversationSafety';
import { setActiveChatSenderId } from '@/lib/notificationNavigation';
import { Alert } from '@/lib/appAlert';
import { sendChatMessage } from '@/lib/sendChatMessage';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { BackButton } from '@/components/BackButton';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { ProfileBioSheet } from '@/components/chat/ProfileBioSheet';
import { cleanBio } from '@/lib/profileBio';
import { useComposerBottomPadding, useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { peekCachedMessages, loadCachedMessages, saveCachedMessages } from '@/lib/chatMessageCache';
import { parseChatParticipantReference } from '@/lib/chatParticipantSafety';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatFadeIn, ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';
import { uniqueChannelName } from '@/lib/realtimeChannel';



// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertChatPage() {
  useScreenCaptureProtection('expert-chat');
    const router = useRouter();
    const composerPaddingBottom = useComposerBottomPadding();
    const keyboardInset = useKeyboardComposerInset();
    const online = useOnline();
    const params = useLocalSearchParams<{ studentId?: string }>();
    const requestedStudentId = typeof params.studentId === 'string' ? params.studentId : null;

    const { session } = useAuth();
    const currentUserId = session?.user.id ?? null;
    const { data: profile } = useProfile(currentUserId);
    const { data: studentProfile } = useProfile(requestedStudentId);
    // Messages dono profile ke load hone ka wait nahi karte: session
    // aur route ka student id kaafi hai, naam/photo baad mein aate hain.
    // Profile aa jaye aur account se na mile to chat band rehti hai.
    const expertId = currentUserId;
    const studentId = requestedStudentId &&
        parseChatParticipantReference(requestedStudentId)?.kind === 'uuid'
        ? requestedStudentId : studentProfile?.id ?? null;
    const chatReady = Boolean(currentUserId && studentId &&
        currentUserId !== studentId &&
        (!profile || profile.id === currentUserId) &&
        isExpertConversationReady(
            currentUserId, currentUserId, studentId, studentId));
    const chatKey = chatReady ? `${expertId}:${studentId}` : null;
    const activeChatRef = useRef(chatKey);
    activeChatRef.current = chatKey;

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [displayedChatKey, setDisplayedChatKey] = useState<string | null>(null);
    const [newMessage, setNewMessage] = useState('');
    const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
    const [bioSheetOpen, setBioSheetOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [retryCount, setRetryCount] = useState(0);
    const [isSending, setIsSending] = useState(false);
    const flatListRef = useRef<FlatList>(null);
    const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sendInFlightRef = useRef(false);
    const isNearBottomRef = useRef(true);

    // Immediately mask the old conversation during sign-out or account switches.
    const visibleMessages = chatKey !== null && displayedChatKey === chatKey ? messages : [];
    const visibleStudentProfile = chatKey ? studentProfile : null;

    const scrollToLatest = useCallback((animated: boolean) => {
        if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = setTimeout(() => {
            scrollTimeoutRef.current = null;
            flatListRef.current?.scrollToEnd({ animated });
        }, 100);
    }, []);

    useEffect(() => {
        if (keyboardInset > 0 && isNearBottomRef.current) scrollToLatest(true);
    }, [keyboardInset, scrollToLatest]);

    // Internet wapas aate hi chat taaza ho jaye.
    useEffect(() => subscribeOnline((isOnline) => {
        if (isOnline) setRetryCount(count => count + 1);
    }), []);

    useEffect(() => {
        setMessages([]);
        setDisplayedChatKey(null);
        setNewMessage('');
        setReplyTarget(null);
        setLoadFailed(false);
        setLoading(Boolean(chatKey));
    }, [chatKey]);

    // Load as soon as BOTH profiles resolve. Only poll and subscribe while
    // this chat is focused, and discard responses from the previous account.
    useFocusEffect(useCallback(() => {
        if (!chatKey || !expertId || !studentId) return;

        let active = true;
        let requestNumber = 0;
        let initialLoad = true;
        const stillActive = () => active && activeChatRef.current === chatKey;

        const markIncomingAsRead = async () => {
            try {
                const { error } = await supabase
                    .from('messages')
                    .update({ is_read: true })
                    .eq('sender_id', studentId)
                    .eq('receiver_id', expertId)
                    .eq('is_read', false);
                if (!error && stillActive()) {
                    setMessages(previous => previous.map(message =>
                        message.sender_id === studentId && !message.is_read
                            ? { ...message, is_read: true }
                            : message));
                }
            } catch {
                // Read receipts are best effort.
            }
        };

        const loadMessages = async () => {
            const request = ++requestNumber;
            // Cache turant dikhao, server peeche se taaza laata hai.
            const cached = peekCachedMessages(expertId, studentId);
            if (cached.length > 0 && initialLoad) {
                setMessages(cached);
                setDisplayedChatKey(chatKey);
                setLoading(false);
                scrollToLatest(false);
            } else if (initialLoad) {
                void loadCachedMessages(expertId, studentId).then(stored => {
                    if (stillActive() && stored.length > 0) {
                        setMessages(previous =>
                            previous.length > 0 ? previous : stored);
                        setDisplayedChatKey(chatKey);
                        setLoading(false);
                        scrollToLatest(false);
                    }
                });
            }
            try {
                const { data, error } = await supabase
                    .from('messages')
                    .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
                    .or(`and(sender_id.eq.${expertId},receiver_id.eq.${studentId}),and(sender_id.eq.${studentId},receiver_id.eq.${expertId})`)
                    .order('created_at', { ascending: false }).limit(100);

                if (!stillActive() || request !== requestNumber) return;
                if (error) {
                    logger.warn('Expert chat history could not be loaded');
                    if (initialLoad) setLoadFailed(true);
                    return;
                }

                const conversation = ((data ?? []) as ChatMessage[]).slice().reverse().filter((message: ChatMessage) =>
                    isConversationMessage(message, expertId, studentId));
                const firstLoad = initialLoad;
                // Poll merge keeps realtime/just-sent messages; a failed
                // poll above returns early and keeps the loaded history.
                setMessages(previous => {
                    const merged = mergeChatMessages(conversation, previous);
                    saveCachedMessages(expertId, studentId, merged);
                    return merged;
                });
                setDisplayedChatKey(chatKey);
                setLoadFailed(false);
                if (firstLoad || isNearBottomRef.current) scrollToLatest(false);
                if (conversation.some(message =>
                    message.sender_id === studentId && !message.is_read)) {
                    void markIncomingAsRead();
                }
            } catch {
                if (stillActive()) {
                    logger.warn('Expert chat history unavailable');
                    if (initialLoad) setLoadFailed(true);
                }
            } finally {
                if (stillActive() && request === requestNumber && initialLoad) {
                    initialLoad = false;
                    setLoading(false);
                }
            }
        };

        const onMessageInserted = (payload: { new: Record<string, unknown> }) => {
            if (!stillActive()) return;
            const incoming = payload.new as unknown as ChatMessage;
            // Realtime filters match one column; verify BOTH participants
            // before putting any payload in this conversation.
            if (!isConversationMessage(incoming, expertId, studentId)) return;

            setMessages(previous => previous.some(item => item.id === incoming.id)
                ? previous : [...previous, incoming]);
            setDisplayedChatKey(chatKey);

            // This chat is on screen: no local notification for it.
            if (incoming.sender_id === studentId) void markIncomingAsRead();
            if (isNearBottomRef.current) scrollToLatest(true);
        };

        const channel = supabase
            .channel(uniqueChannelName(`expert_chat_${expertId}_${studentId}`))
            .on('postgres_changes', {
                event: 'INSERT',
                schema: 'public',
                table: 'messages',
                filter: `receiver_id=eq.${expertId}`,
            }, onMessageInserted)
            .on('postgres_changes', {
                event: 'INSERT',
                schema: 'public',
                table: 'messages',
                filter: `sender_id=eq.${expertId}`,
            }, onMessageInserted)
            .subscribe((status) => {
                if (shouldCatchUp(status) || shouldRetry(status)) void loadMessages();
            });

        setActiveChatSenderId(studentId);
        void loadMessages();
        const refreshInterval = setInterval(() => { void loadMessages(); }, 30000);
        return () => {
            active = false;
            setActiveChatSenderId(null);
            clearInterval(refreshInterval);
            if (scrollTimeoutRef.current) {
                clearTimeout(scrollTimeoutRef.current);
                scrollTimeoutRef.current = null;
            }
            void supabase.removeChannel(channel);
        };
    }, [chatKey, expertId, studentId, scrollToLatest, retryCount]));

    const sendMessage = async () => {
        if (!online) {
            Alert.alert('No internet', 'You are offline. Your message is kept here; send it when internet is back.');
            return;
        }
        const text = newMessage.trim();
        const checked = validateChatMessage(text);
        if (!checked.ok) {
            Alert.alert('Error', checked.error);
            return;
        }
        if (!chatKey || !expertId || !studentId || !chatReady) {
            Alert.alert('Error', 'Missing expert or student information');
            return;
        }
        if (sendInFlightRef.current) return;
        sendInFlightRef.current = true;
        setIsSending(true);
        const replySnapshot = replyTarget;
        setReplyTarget(null);
        const tempId = generateIdempotencyKey();
        setMessages(previous => [...previous, {
            id: tempId, sender_id: expertId, receiver_id: studentId,
            sender_name: profile?.name || 'Expert', sender_type: 'EXPERT',
            message: text, created_at: new Date().toISOString(), is_read: false,
            reply_to: replySnapshot?.id ?? null,
        } as ChatMessage]);
        scrollToLatest(true);

        try {
            // Auth check ka alag network roundtrip message late karta tha;
            // session local hai aur RLS server par final rok hai.
            const { outcome, data, errorCode } = await sendChatMessage(
                async (payload) => {
                    const { data: saved, error } = await supabase
                        .from('messages')
                        .insert([payload])
                        .select()
                        .maybeSingle();
                    return { data: saved, error };
                },
                {
                    senderId: expertId,
                    receiverId: studentId,
                    senderName: profile?.name || 'Expert',
                    senderType: 'EXPERT',
                    message: text,
                    id: tempId,
                    replyTo: replySnapshot?.id ?? null,
                },
            );
            if (outcome === 'failed') {
                logger.warn('Message insert failed', { code: errorCode });
                setMessages(previous => previous.filter(item => item.id !== tempId));
                if (replySnapshot) {
                    setReplyTarget(current => current ?? replySnapshot);
                }
                if (activeChatRef.current === chatKey) {
                    Alert.alert('Message not sent', 'Your message could not be sent. Please try again.');
                }
                return;
            }
            if (activeChatRef.current !== chatKey) return;

            if (data) {
                // Optimistic copy usi jagah pakki hoti hai, message hilta nahi.
                setMessages(previous => {
                    const next = previous.map(item =>
                        item.id === tempId || item.id === data.id ? data : item);
                    saveCachedMessages(expertId, studentId, next);
                    return next;
                });
                // Push is best-effort; the message was already persisted.
                void notifyNewMessage(studentId, expertId, data.id)
                    .catch(() => logger.warn('Message push notification unavailable'));
            }
            setDisplayedChatKey(chatKey);
            scrollToLatest(true);
            setNewMessage(current => current === text ? '' : current);
        } catch {
            setMessages(previous => previous.filter(item => item.id !== tempId));
            if (replySnapshot) {
                setReplyTarget(current => current ?? replySnapshot);
            }
            if (activeChatRef.current === chatKey) {
                Alert.alert('Error', 'Failed to send message. Please try again.');
            }
        } finally {
            sendInFlightRef.current = false;
            setIsSending(false);
        }
    };

    const formatTimestamp = (timestamp: string) => {
        const messageDate = new Date(timestamp);
        const now = new Date();
        const diffInHours = (now.getTime() - messageDate.getTime()) / (1000 * 60 * 60);

        if (diffInHours < 1) {
            const diffInMinutes = Math.floor(diffInHours * 60);
            return `${diffInMinutes}m ago`;
        } else if (diffInHours < 24) {
            return `${Math.floor(diffInHours)}h ago`;
        } else {
            return messageDate.toLocaleDateString();
        }
    };

    const renderMessageItem = ({ item: listItem }: { item: ChatListItem<ChatMessage> }) => {
        if (listItem.kind === 'separator') {
            return (
                <View style={{ alignSelf: 'center', backgroundColor: '#E2D5F0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 8 }}>
                    <Text style={{ color: '#7452C2', fontSize: 12, fontWeight: 'bold' }}>{listItem.label}</Text>
                </View>
            );
        }
        const item = listItem.message;
        const fromExpert = item.sender_id === expertId;
        const quote = quoteFor(item, messagesById(visibleMessages), expertId,
            profile?.name, visibleStudentProfile?.name);
        return (
        <SwipeToReply onReply={() => {
            const target = toReplyTarget(item, expertId, profile?.name,
                visibleStudentProfile?.name);
            if (target) setReplyTarget(target);
        }}>
        <View style={[
            styles.messageItem,
            fromExpert ? styles.expertMessage : styles.studentMessage
        ]}>
            <View style={styles.messageHeader}>
                <ChatAvatar
                    name={fromExpert ? (profile?.name || item.sender_name)
                        : (visibleStudentProfile?.name || item.sender_name)}
                    pictureIndex={fromExpert ? profile?.profile_picture_index
                        : visibleStudentProfile?.profile_picture_index}
                    size={28}
                    style={styles.messageAvatar}
                />
                <Text style={styles.senderName} numberOfLines={1}>
                    {item.sender_name}
                </Text>
                <Text style={styles.timestamp}>{formatTimestamp(item.created_at)}</Text>
            </View>
            {quote ? <QuotedBlock target={quote} onMine={false} /> : null}
            <Text style={styles.messageText}>{item.message}</Text>
        </View>
        </SwipeToReply>
        );
    };

    // Student ka aakhri message 5 minute ke andar aaya ho to Online.
    const lastStudentMessageAt = [...visibleMessages].reverse()
        .find(message => message.sender_id === studentId)?.created_at ?? null;
    const studentPresence = presenceLabel(lastStudentMessageAt);

    return (
        <KeyboardAvoidingView
            style={[styles.container, { paddingBottom: keyboardInset }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={0}
        >
            {/* Header */}
            <View style={styles.header}>
                <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
                <TouchableOpacity
                    style={styles.headerRow}
                    onPress={() => setBioSheetOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={`View profile of ${visibleStudentProfile?.name ?? 'student'}`}
                    activeOpacity={0.7}
                >
                    <ChatAvatar
                        name={visibleStudentProfile?.name}
                        pictureIndex={visibleStudentProfile?.profile_picture_index}
                        size={40}
                        style={styles.headerAvatar}
                    />
                    <View style={styles.headerText}>
                        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Chat</Text>
                        <Text style={styles.headerSubtitle} numberOfLines={1}>
                            {visibleStudentProfile?.name} ({visibleStudentProfile?.registration_number})
                        </Text>
                        {!!cleanBio(visibleStudentProfile?.bio) && (
                            <Text style={styles.headerBio} numberOfLines={1}>
                                {cleanBio(visibleStudentProfile?.bio)}
                            </Text>
                        )}
                        {studentPresence ? (
                            <View style={styles.presenceRow}>
                                {studentPresence === 'Online' ? (
                                    <View style={styles.onlineDot} />
                                ) : null}
                                <Text style={styles.presenceText} numberOfLines={1}>
                                    {studentPresence}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                </TouchableOpacity>
                <ProfileBioSheet
                    visible={bioSheetOpen}
                    name={visibleStudentProfile?.name}
                    type={visibleStudentProfile?.type}
                    bio={visibleStudentProfile?.bio}
                    pictureIndex={visibleStudentProfile?.profile_picture_index}
                    onClose={() => setBioSheetOpen(false)}
                />
            </View>

            {/* Student Info Card */}
            <View style={styles.studentInfoCard}>
                <Text style={styles.studentInfoTitle}>Student Information</Text>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Name:</Text>
                    <Text style={styles.infoValue} numberOfLines={1}>{visibleStudentProfile?.name}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Registration:</Text>
                    <Text style={styles.infoValue} numberOfLines={1}>{visibleStudentProfile?.registration_number}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Email:</Text>
                    <Text style={styles.infoValue} numberOfLines={1}>{visibleStudentProfile?.email}</Text>
                </View>
            </View>

            {/* Messages Area */}
            <View style={styles.messagesArea}>
                {resolveChatBodyState({
                    messageCount: visibleMessages.length,
                    initialLoadDone: !loading && chatKey !== null &&
                        (displayedChatKey === chatKey || loadFailed),
                    loadFailed,
                }) === 'skeleton' ? (
                    <ChatLoadingSkeleton />
                ) : resolveChatBodyState({
                    messageCount: visibleMessages.length,
                    initialLoadDone: !loading && chatKey !== null &&
                        (displayedChatKey === chatKey || loadFailed),
                    loadFailed,
                }) === 'error' ? (
                    <View style={styles.emptyContainer}>
                        <Text style={styles.emptyTitle}>Could Not Load Messages</Text>
                        <Text style={styles.emptyText}>
                            Check your connection and try again.
                        </Text>
                        <TouchableOpacity
                            style={styles.sendButton}
                            onPress={() => {
                                setLoadFailed(false);
                                setLoading(true);
                                setRetryCount(count => count + 1);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="Retry loading messages"
                        >
                            <Text style={styles.sendButtonText}>Retry</Text>
                        </TouchableOpacity>
                    </View>
                ) : visibleMessages.length === 0 ? (
                    <View style={styles.emptyContainer}>
                        <Text style={styles.emptyIcon}>💬</Text>
                        <Text style={styles.emptyTitle}>Start Conversation</Text>
                        <Text style={styles.emptyText}>
                            No messages yet with {visibleStudentProfile?.name}.
                            Send the first message to start the conversation!
                        </Text>
                    </View>
                ) : (
                    <ChatFadeIn key={chatKey ?? 'chat'}>
                    <FlatList
                        ref={flatListRef}
                        data={withDateSeparators(visibleMessages)}
                        renderItem={renderMessageItem}
                        keyExtractor={(item) => item.id}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        initialNumToRender={15}
                        maxToRenderPerBatch={10}
                        windowSize={10}
                        removeClippedSubviews
                        style={styles.messagesList}
                        contentContainerStyle={styles.messagesContainer}
                        onScroll={(event) => {
                            const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
                            isNearBottomRef.current = isNearChatBottom({
                                contentOffsetY: contentOffset.y,
                                layoutHeight: layoutMeasurement.height,
                                contentHeight: contentSize.height,
                            });
                        }}
                        scrollEventThrottle={100}
                    />
                    </ChatFadeIn>
                )}
            </View>

            {replyTarget ? (
                <ReplyBar target={replyTarget} onCancel={() => setReplyTarget(null)} />
            ) : null}

            {/* Message Input */}
            <View style={[styles.inputContainer, { paddingBottom: composerPaddingBottom }]}>
                <TextInput
                    style={styles.messageInput}
                    placeholder="Type your message..."
                    placeholderTextColor="#8B7BB5"
                    value={newMessage}
                    onChangeText={setNewMessage}
                    multiline
                    maxLength={500}
                    accessibilityLabel="Type your message"
                />
                <TouchableOpacity
                    style={[styles.sendButton, isSending && { opacity: 0.6 }]}
                    onPress={sendMessage}
                    disabled={isSending}
                    accessibilityState={{ disabled: isSending, busy: isSending }}
                >
                    <Text style={styles.sendButtonText} numberOfLines={1}>{isSending ? 'Sending...' : 'Send'}</Text>
                </TouchableOpacity>
            </View>

        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FBF8FE',
    },
    header: {
        backgroundColor: '#8A72D6',
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        paddingHorizontal: 20,
        elevation: 4,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
    },
    backButton: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        paddingVertical: 8,
        paddingHorizontal: 20,
        borderRadius: 25,
        alignSelf: 'flex-start',
        marginBottom: 15,
    },
    backButtonText: {
        color: '#FBF8FE',
        fontSize: 16,
        fontWeight: 'bold',
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
    },
    headerAvatar: {
        marginRight: 10,
    },
    headerText: {
        flex: 1,
        minWidth: 0,
    },
    messageAvatar: {
        marginRight: 8,
    },
    headerTitle: {
        color: '#FBF8FE',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
    },
    headerSubtitle: {
        color: '#E2D5F0',
        fontSize: 16,
        textAlign: 'center',
    },
    headerBio: {
        color: '#E2D5F0',
        fontSize: 13,
        textAlign: 'center',
        marginTop: 2,
    },
    presenceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 2,
    },
    onlineDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#32BD70',
        marginRight: 6,
    },
    presenceText: {
        color: '#E2D5F0',
        fontSize: 13,
    },
    studentInfoCard: {
        backgroundColor: '#FBF8FE',
        margin: 20,
        padding: 15,
        borderRadius: 15,
        elevation: 2,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    studentInfoTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#8A72D6',
        marginBottom: 10,
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    infoLabel: {
        fontSize: 14,
        color: '#5F4B8B',
        fontWeight: '500',
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    infoValue: {
        fontSize: 14,
        color: '#35215E',
        fontWeight: 'bold',
        flex: 2,
        minWidth: 0,
        textAlign: 'right',
    },
    messagesArea: {
        flex: 1,
        backgroundColor: '#FBF8FE',
        marginHorizontal: 20,
        marginBottom: 10,
        borderRadius: 15,
        elevation: 1,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
    },
    loadingText: {
        fontSize: 16,
        color: '#5F4B8B',
        fontStyle: 'italic',
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
    },
    emptyIcon: {
        fontSize: 64,
        marginBottom: 20,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 10,
        textAlign: 'center',
    },
    emptyText: {
        fontSize: 16,
        color: '#5F4B8B',
        textAlign: 'center',
        lineHeight: 24,
    },
    messagesList: {
        flex: 1,
    },
    messagesContainer: {
        padding: 20,
    },
    messageItem: {
        marginVertical: 8,
        padding: 15,
        borderRadius: 15,
        maxWidth: '80%',
    },
    expertMessage: {
        backgroundColor: '#F3ECFB',
        alignSelf: 'flex-end',
        borderBottomRightRadius: 5,
    },
    studentMessage: {
        backgroundColor: '#F5FAF0',
        alignSelf: 'flex-start',
        borderBottomLeftRadius: 5,
    },
    messageHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 5,
    },
    senderName: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
        fontSize: 14,
        fontWeight: 'bold',
        color: '#35215E',
    },
    timestamp: {
        fontSize: 12,
        color: '#8B7BB5',
    },
    messageText: {
        fontSize: 16,
        color: '#35215E',
        lineHeight: 22,
    },
    inputContainer: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 16,
        paddingTop: 10,
        borderTopWidth: 1,
        borderTopColor: '#E6DEF2',
        alignItems: 'flex-end',
    },
    messageInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 48,
        borderWidth: 1,
        borderColor: '#E6DEF2',
        borderRadius: 20,
        paddingHorizontal: 15,
        paddingVertical: 10,
        fontSize: 16,
        maxHeight: 100,
        backgroundColor: '#FBF8FE',
    },
    sendButton: {
        minHeight: 48,
        justifyContent: 'center',
        backgroundColor: '#8A72D6',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 20,
        marginLeft: 10,
    },
    sendButtonText: {
        color: '#FBF8FE',
        fontSize: 16,
        fontWeight: 'bold',
    },
});