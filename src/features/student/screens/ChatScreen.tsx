import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View, StatusBar } from 'react-native';
import { supabase } from '@/lib/supabase';
import { validateChatMessage, validateText } from '@/lib/validation';
import { ChatMessage } from '@/types/Message';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { notifyNewMessage } from '@/lib/backgroundNotifications';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';
import { isConversationMessage, isNearChatBottom, mergeChatMessages, normalizeSenderType } from '@/lib/chatConversationSafety';
import { setActiveChatSenderId } from '@/lib/notificationNavigation';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { parseChatParticipantReference } from '@/lib/chatParticipantSafety';
import {
  chatClearStorageKey,
  parseChatClearCutoff,
  isMessageVisibleAfterClear,
} from '@/lib/chatClearStorage';
import { sendChatMessage } from '@/lib/sendChatMessage';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { logger } from '@/lib/logger';
import { fetchPublicProfileByRegistration, fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { withDateSeparators, type ChatListItem } from '@/lib/chatDates';
import { shouldCatchUp, shouldRetry, uniqueChannelName } from '@/lib/realtimeChannel';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { ProfileBioSheet } from '@/components/chat/ProfileBioSheet';
import { cleanBio } from '@/lib/profileBio';
import { QuotedBlock, ReplyBar, SwipeToReply } from '@/components/chat/ReplyQuote';
import { messagesById, quoteFor, toReplyTarget, type ReplyTarget } from '@/lib/chatReply';
import { useComposerBottomPadding, useKeyboardComposerInset } from '@/lib/useComposerPadding';
import {
  peekCachedMessages, loadCachedMessages, saveCachedMessages,
  clearCachedConversation,
} from '@/lib/chatMessageCache';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatFadeIn, ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(30, (StatusBar.currentHeight ?? 0) + 20);




// Memoized message item component for better performance
const MessageItem = React.memo(({
  item,
  isSentByMe,
  displayName,
  pictureIndex,
  formatTime,
  quote,
  onReply
}: {
  item: ChatMessage;
  isSentByMe: boolean;
  displayName: string;
  pictureIndex: number | null;
  formatTime: (timestamp: string) => string;
  quote: ReplyTarget | null;
  onReply: (message: ChatMessage) => void;
}) => {
  const { width: windowWidth } = useWindowDimensions();
  return (
  <SwipeToReply onReply={() => onReply(item)}>
  <View style={[styles.messageContainer, isSentByMe ? styles.myMessageContainer : styles.theirMessageContainer]}>
    {!isSentByMe && (
      <ChatAvatar name={displayName} pictureIndex={pictureIndex} size={30} style={styles.profileImage} />
    )}

    <View style={[styles.messageBubble, { maxWidth: windowWidth * 0.7 }, isSentByMe ? styles.myMessageBubble : styles.theirMessageBubble]}>
      {!isSentByMe && (
        <Text style={styles.senderName}>{displayName}</Text>
      )}
      {quote ? <QuotedBlock target={quote} onMine={isSentByMe} /> : null}
      <Text style={[styles.messageText, isSentByMe ? styles.myMessageText : styles.theirMessageText]}>
        {item.message}
      </Text>
      <Text style={[styles.messageTime, isSentByMe ? styles.myMessageTime : styles.theirMessageTime]}>
        {formatTime(item.created_at)}
      </Text>
    </View>

    {isSentByMe && (
      <ChatAvatar name={displayName} pictureIndex={pictureIndex} size={30} style={styles.profileImage} />
    )}
  </View>
  </SwipeToReply>
  );
});
MessageItem.displayName = 'MessageItem';

export default function Chat() {
  useScreenCaptureProtection('student-chat');
  const params = useLocalSearchParams();
  const rawParticipantId = params.expertId || params.peerId || params.participantId;
  const participantId = typeof rawParticipantId === 'string' ? rawParticipantId : '';
  const participantName = (params.expertName || params.peerName || params.participantName) as string;
  const routePictureIndex = typeof params.participantPictureIndex === 'string' &&
    params.participantPictureIndex.trim() !== ''
    ? Number(params.participantPictureIndex) : null;

  const { session } = useAuth();
  const signedInUserId = session?.user.id ?? null;
  const activeAccountRef = useRef(signedInUserId);
  activeAccountRef.current = signedInUserId;
  const { data: profile } = useProfile(signedInUserId);
  const { blockedIds, block, unblock } = useBlockedUsers(signedInUserId);
  // Admin yahan se block kare to wo admin-block hai (logout + login
  // band), personal block nahi. Baaki panels mein personal hi hai.
  const isAdminViewer = String(profile?.type ?? '').toUpperCase() === 'ADMIN';
  const { toggleBlock: toggleAdminBlock } = useAdminBlockToggle(
    isAdminViewer ? signedInUserId : null);

  // State to store the resolved participant UUID (in case participantId is a registration number)
  const [resolvedContact, setResolvedContact] = useState<{ request: string; id: string } | null>(null);
  // Never reuse a prior route's resolved UUID before the new lookup finishes.
  const resolvedParticipantId = resolvedContact?.request === participantId ? resolvedContact.id : null;
  const isContactBlocked = Boolean(resolvedParticipantId && blockedIds.has(resolvedParticipantId));
  const activeContactRef = useRef(resolvedParticipantId);
  activeContactRef.current = resolvedParticipantId;
  // Messages profile ke load hone ka wait nahi karte: session hi kaafi
  // hai, naam/photo baad mein aa jaate hain.
  const chatKey = signedInUserId && resolvedParticipantId &&
    resolvedParticipantId !== signedInUserId ? signedInUserId + ':' + resolvedParticipantId : null;
  const activeChatKeyRef = useRef(chatKey);
  activeChatKeyRef.current = chatKey;
  const [displayedChatKey, setDisplayedChatKey] = useState<string | null>(null);
  // Pehla load pura hone tak empty state nahi: skeleton dikhega.
  const [settledChatKey, setSettledChatKey] = useState<string | null>(null);
  const [failedChatKey, setFailedChatKey] = useState<string | null>(null);
  const displayedChatKeyRef = useRef<string | null>(null);
  displayedChatKeyRef.current = displayedChatKey;
  const latestChatRequest = useRef(0);
  const latestStatusRequest = useRef(0);
  const clearCutoffRef = useRef<{ key: string; cutoff: number | null } | null>(null);
  const clearInFlightRef = useRef<string | null>(null);
  const [isResolvingId, setIsResolvingId] = useState(true);
  const [participantPicture, setParticipantPicture] =
    useState<{ key: string; index: number | null } | null>(null);
  // Saamne wale ka public profile (naam/role/bio) header aur popup ke liye.
  const [participantPublic, setParticipantPublic] =
    useState<{ key: string; name: string | null; type: string | null; bio: string | null } | null>(null);
  const [bioSheetOpen, setBioSheetOpen] = useState(false);

  // Reject malformed IDs and ignore late results after account/contact switching.
  useEffect(() => {
    let active = true;
    setResolvedContact(null);
    setIsResolvingId(true);

    const resolveContact = async () => {
      try {
        if (!signedInUserId) return;
        const reference = parseChatParticipantReference(participantId);
        if (!reference) {
          if (active && participantId) {
            Alert.alert('Invalid contact', 'This chat link is not valid.');
            router.back();
          }
          return;
        }
        if (reference.kind === 'uuid') {
          if (active) setResolvedContact({ request: participantId, id: reference.id });
          return;
        }
        const { data: identity, error: identityError } = await supabase.auth.getUser();
        if (identityError || identity.user?.id !== signedInUserId || !active) return;

        const { data: contact, error } = await fetchPublicProfileByRegistration(
          reference.registrationNumber,
        );
        if (!active) return;

        const { data: latest, error: latestError } = await supabase.auth.getUser();
        if (latestError || latest.user?.id !== signedInUserId || !active) return;

        if (error || !contact || parseChatParticipantReference(contact.id)?.kind !== 'uuid') {
          Alert.alert('Contact unavailable', 'Could not find this participant.');
          router.back();
          return;
        }
        setResolvedContact({ request: participantId, id: contact.id });
      } catch {
        if (active) {
          Alert.alert('Contact unavailable', 'Could not load this chat.');
          router.back();
        }
      } finally {
        if (active) setIsResolvingId(false);
      }
    };
    void resolveContact();
    return () => { active = false; };
  }, [participantId, signedInUserId]);

  // Saamne wale ki asli DP unki profile se aati hai.
  useEffect(() => {
    if (!chatKey || !resolvedParticipantId || !signedInUserId) return;
    let active = true;
    void fetchPublicProfilesByIds([resolvedParticipantId]).then(({ data, error }) => {
      if (!active || error) return;
      const found = data.find((row) => row.id === resolvedParticipantId);
      if (!found) return;
      setParticipantPicture({
        key: chatKey,
        index: typeof found.profile_picture_index === 'number'
          ? found.profile_picture_index : null,
      });
      setParticipantPublic({
        key: chatKey, name: found.name, type: found.type, bio: found.bio ?? null,
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [chatKey, resolvedParticipantId, signedInUserId]);

  // Validation check
  useEffect(() => {
    if (!participantId) {
      logger.error('No participantId provided. Params:', params);
      Alert.alert('Error', 'Cannot load chat. Participant information is missing.');
      router.back();
    }
  }, [participantId, params]);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const visibleChatMessages = chatKey && displayedChatKey === chatKey &&
    clearCutoffRef.current?.key === chatKey
    ? chatMessages.filter(message =>
        // Block ke baad bhi purane messages dikhte rehte hain,
        // kisi panel mein hide nahi hote.
        isMessageVisibleAfterClear(message, clearCutoffRef.current?.cutoff ?? null)) : [];
  const [newMessage, setNewMessage] = useState('');
  const composerPaddingBottom = useComposerBottomPadding();
  const keyboardInset = useKeyboardComposerInset();
  const online = useOnline();
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [isSending, setIsSending] = useState(false);
  // State updates are asynchronous: guard rapid taps before the next render.
  const sendRequestInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [participantOnline, setParticipantOnline] = useState(false);
  const [participantLastSeen, setParticipantLastSeen] = useState<string | null>(null);
  const [alias, setAlias] = useState<string | null>(null);
  const [aliasOwnerKey, setAliasOwnerKey] = useState<string | null>(null);
  const visibleAlias = chatKey && aliasOwnerKey === chatKey ? alias : null;

  // Never leave a previous account or contact's nickname visible.
  useEffect(() => {
    setAlias(null);
    setAliasOwnerKey(null);
  }, [chatKey]);

  useEffect(() => {
    latestChatRequest.current += 1;
    latestStatusRequest.current += 1;
    clearCutoffRef.current = null;
    setChatMessages([]);
    setDisplayedChatKey(null);
    setSettledChatKey(null);
    setFailedChatKey(null);
    setNewMessage('');
    setReplyTarget(null);
    setParticipantOnline(false);
    setParticipantLastSeen(null);
  }, [chatKey]);
  // Keyboard khule to composer ke saath aakhri message bhi upar dikhe.
  useEffect(() => {
    if (keyboardInset > 0 && isNearBottomRef.current) {
      const timer = setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [keyboardInset]);
  const [showChangeNameModal, setShowChangeNameModal] = useState(false);
  const [tempAlias, setTempAlias] = useState('');
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  // Auto-scroll on new messages only while the reader is at the bottom.
  const isNearBottomRef = useRef(true);
  const onlineTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Memoized functions for better performance
  const handleBackPress = useCallback(() => {
    router.back();
  }, []);

  const handleMenuPress = useCallback(() => {
    setShowOptionsModal(true);
  }, []);

  const handleOptionsClose = useCallback(() => {
    setShowOptionsModal(false);
  }, []);

  const handleChangeNamePress = useCallback(() => {
    setShowOptionsModal(false);
    setTempAlias(visibleAlias || participantName || '');
    setShowChangeNameModal(true);
  }, [visibleAlias, participantName]);

  const handleChangeNameClose = useCallback(() => {
    setShowChangeNameModal(false);
  }, []);

  const handleSaveAlias = useCallback(() => {
    // Empty clears the nickname; anything kept must be clean display text.
    const checked = validateText(tempAlias, {
      label: 'Display name', maxLength: INPUT_LIMITS.chatAlias, required: false,
    });
    if (!checked.ok) {
      Alert.alert('Invalid name', checked.error);
      return;
    }
    saveAlias(checked.value);
    setShowChangeNameModal(false);
    setTempAlias('');
    setShowOptionsModal(false);
  }, [tempAlias]);

  const handleSendMessage = useCallback(() => {
    if (!online) {
      // Offline mein message atke nahi: draft wahi rahe, saaf batao.
      Alert.alert('No internet', 'You are offline. Your message is kept here; send it when internet is back.');
      return;
    }
    if (newMessage.trim() === '' || sendRequestInFlight.current ||
        !chatKey || displayedChatKey !== chatKey || profile?.id !== signedInUserId) return;

    // Validation checks
    if (!profile?.id) {
      Alert.alert('Error', 'User profile not loaded. Please try again.');
      return;
    }

    if (!resolvedParticipantId) {
      Alert.alert('Error', 'Cannot send message. Recipient information is missing.');
      return;
    }

    // Validate before the optimistic insert: an invalid message (control
    // characters, over the limit) must never appear sent then vanish.
    const checked = validateChatMessage(newMessage);
    if (!checked.ok) {
      Alert.alert('Invalid message', checked.error);
      return;
    }

    sendRequestInFlight.current = true;
    setIsSending(true);
    const replySnapshot = replyTarget;
    const replyTo = replySnapshot?.id ?? null;

    // Immediate UI update for instant feedback
    const tempMessage = {
      // Asal message id hi optimistic id hai: save hone par
      // duplicate nahi banta, poll/realtime isi se milata hai.
      id: generateIdempotencyKey(),
      sender_id: profile.id,
      receiver_id: resolvedParticipantId,
      message: checked.value,
      created_at: new Date().toISOString(),
      sender_name: profile.name,
      sender_type: (profile.type || 'STUDENT') as never,
      reply_to: replyTo,
    };

    setChatMessages(prev => {
      const next = [...prev, tempMessage as ChatMessage];
      if (signedInUserId && resolvedParticipantId) {
        saveCachedMessages(signedInUserId, resolvedParticipantId, next);
      }
      return next;
    });
    const messageToSend = checked.value;
    setNewMessage('');
    setReplyTarget(null);

    // Scroll immediately
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 0);

    // Server ko turant bhejo: optimistic message pehle hi screen par
    // hai, interaction khatm hone ka wait message ko late karta tha.
    void (async () => {
      try {
        await sendMessage(messageToSend, tempMessage.id, replySnapshot);
      } finally {
        sendRequestInFlight.current = false;
        setIsSending(false);
      }
    })();
  }, [newMessage, profile, resolvedParticipantId, signedInUserId, chatKey, displayedChatKey, replyTarget, online]);

  // Swipe/long-press: usi message ka quote laga kar jawab taiyaar.
  const startReply = useCallback((message: ChatMessage) => {
    const target = toReplyTarget(
      message, signedInUserId, profile?.name,
      visibleAlias || participantName,
    );
    if (target) setReplyTarget(target);
  }, [signedInUserId, profile?.name, visibleAlias, participantName]);

  // Header/message DP: participant ki saved photo, apni saved photo.
  const participantPictureIndex = participantPicture?.key === chatKey
    ? participantPicture.index
    : routePictureIndex;
  const ownPictureIndex = typeof profile?.profile_picture_index === 'number'
    ? profile.profile_picture_index : null;
  const participantBio = participantPublic?.key === chatKey
    ? cleanBio(participantPublic.bio) : '';
  const participantType = participantPublic?.key === chatKey
    ? participantPublic.type : null;

  const loadAlias = async () => {
    const owner = profile?.id;
    const contact = resolvedParticipantId;
    if (!owner || owner !== activeAccountRef.current || !contact) return;
    try {
      const stored = await AsyncStorage.getItem(chatAliasStorageKey(owner, contact));
      if (activeAccountRef.current === owner && activeContactRef.current === contact) {
        setAlias(stored || null);
        setAliasOwnerKey(owner + ':' + contact);
      }
    } catch {
      logger.warn('Unable to load chat nickname');
    }
  };

  const saveAlias = async (value: string) => {
    const owner = profile?.id;
    const contact = resolvedParticipantId;
    if (!owner || owner !== activeAccountRef.current || !contact) return;
    try {
      await AsyncStorage.setItem(chatAliasStorageKey(owner, contact), value);
      if (activeAccountRef.current === owner && activeContactRef.current === contact) {
        setAlias(value);
        setAliasOwnerKey(owner + ':' + contact);
      }
    } catch {
      logger.warn('Unable to save chat nickname');
    }
  };

  // This is recent activity in THIS conversation, not global presence.
  const updateParticipantStatusFromMessages = async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    const request = ++latestStatusRequest.current;
    if (!owner || !contact || !key) return;
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('created_at')
        .eq('sender_id', contact)
        .eq('receiver_id', owner)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activeChatKeyRef.current !== key || request !== latestStatusRequest.current) return;
      if (error || !data?.created_at) {
        setParticipantOnline(false);
        setParticipantLastSeen(null);
        return;
      }

      const timestamp = Date.parse(data.created_at);
      const seconds = (Date.now() - timestamp) / 1000;
      if (!Number.isFinite(seconds) || seconds < 0) {
        setParticipantOnline(false);
        setParticipantLastSeen(null);
        return;
      }
      if (seconds <= 60) {
        setParticipantOnline(true);
        setParticipantLastSeen(null);
        if (onlineTimeoutRef.current) clearTimeout(onlineTimeoutRef.current);
        onlineTimeoutRef.current = setTimeout(() => {
          if (activeChatKeyRef.current !== key) return;
          setParticipantOnline(false);
          setParticipantLastSeen(formatTime(data.created_at));
        }, 90 * 1000);
      } else {
        setParticipantOnline(false);
        setParticipantLastSeen(formatTime(data.created_at));
      }
    } catch {
      if (activeChatKeyRef.current === key && request === latestStatusRequest.current) {
        setParticipantOnline(false);
        setParticipantLastSeen(null);
      }
    }
  };

  // Opening the chat reads everything the contact sent; realtime arrivals
  // while it stays open are read too.
  const markIncomingAsRead = async (owner: string, contact: string, key: string) => {
    try {
      const { error } = await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('sender_id', contact)
        .eq('receiver_id', owner)
        .eq('is_read', false);
      if (!error && activeChatKeyRef.current === key) {
        setChatMessages(prev => prev.map(message =>
          message.sender_id === contact && !message.is_read
            ? { ...message, is_read: true }
            : message));
      }
    } catch {
      // Read receipts are best effort; history stays visible either way.
    }
  };

  const loadChatMessages = async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    const request = ++latestChatRequest.current;
    if (!owner || !contact || !key) return;
    // Cache turant dikhao (memory se bina wait), server peeche se.
    const cached = peekCachedMessages(owner, contact);
    if (cached.length > 0 && displayedChatKeyRef.current !== key) {
      clearCutoffRef.current = { key, cutoff: null };
      setChatMessages(cached);
      setDisplayedChatKey(key);
      setTimeout(() => {
        if (activeChatKeyRef.current === key) {
          flatListRef.current?.scrollToEnd({ animated: false });
        }
      }, 0);
    }
    try {
      // Clear marker aur phone cache ek saath; auth check ke liye alag
      // network roundtrip nahi (session local hai, RLS server par hai) —
      // wahi do extra roundtrip chat ko 1-2 second late karte the.
      const [clearRaw, storedCache] = await Promise.all([
        AsyncStorage.getItem(chatClearStorageKey(owner, contact)),
        cached.length > 0 ? Promise.resolve(cached)
          : loadCachedMessages(owner, contact),
      ]);
      const cutoff = parseChatClearCutoff(clearRaw);
      if (activeChatKeyRef.current !== key || clearInFlightRef.current === key) return;
      const visibleCache = storedCache.filter(message =>
        isMessageVisibleAfterClear(message, cutoff));
      if (visibleCache.length > 0 && displayedChatKeyRef.current !== key) {
        clearCutoffRef.current = { key, cutoff };
        setChatMessages(visibleCache);
        setDisplayedChatKey(key);
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: false });
          }
        }, 0);
      }
      const { data, error } = await supabase
        .from('messages')
        .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
        .or(`and(sender_id.eq.${owner},receiver_id.eq.${contact}),and(sender_id.eq.${contact},receiver_id.eq.${owner})`)
        .order('created_at', { ascending: false }).limit(100);
      if (error) throw new Error('Chat unavailable');
      if (activeAccountRef.current !== owner || activeChatKeyRef.current !== key ||
          request !== latestChatRequest.current || clearInFlightRef.current === key) return;
      const conversation = ((data ?? []) as ChatMessage[]).slice().reverse().filter((msg: ChatMessage) =>
        isConversationMessage(msg, owner, contact) &&
        isMessageVisibleAfterClear(msg, cutoff));
      clearCutoffRef.current = { key, cutoff };
      const firstLoad = displayedChatKeyRef.current !== key;
      // Poll merge: optimistic/realtime messages survive the snapshot.
      setChatMessages(prev => {
        const merged = mergeChatMessages(conversation, prev);
        saveCachedMessages(owner, contact, merged);
        return merged;
      });
      setDisplayedChatKey(key);
      setSettledChatKey(key);
      setFailedChatKey(null);
      if (conversation.some(message => message.sender_id === contact && !message.is_read)) {
        void markIncomingAsRead(owner, contact, key);
      }
      if (firstLoad || isNearBottomRef.current) {
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: false });
          }
        }, 100);
      }
    } catch {
      // A failed poll keeps the history already on screen.
      if (activeChatKeyRef.current === key && request === latestChatRequest.current) {
        logger.warn('Chat refresh failed; keeping loaded history');
        if (displayedChatKeyRef.current !== key) {
          setSettledChatKey(key);
          setFailedChatKey(key);
        }
      }
    }
  };

  const setupRealtimeSubscription = () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!key || !owner || profile?.id !== owner || !contact) return;

    // Postgres Changes supports a single-column filter per subscription.
    // Use two filters so both incoming and outgoing messages (other device)
    // are delivered; the shared callback validates both chat participants.
    const onMessageInserted = (payload: { new: Record<string, unknown> }) => {
          const newMessage = payload.new as unknown as ChatMessage;
          if (activeChatKeyRef.current !== key || activeAccountRef.current !== owner ||
              activeContactRef.current !== contact || clearInFlightRef.current === key ||
              clearCutoffRef.current?.key !== key ||
              !isConversationMessage(newMessage, owner, contact) ||
              !isMessageVisibleAfterClear(newMessage, clearCutoffRef.current.cutoff)) return;
          setChatMessages(prev => {
            const exists = prev.some(msg => msg.id === newMessage.id);
            if (exists) return prev;
            return [...prev, newMessage];
          });
          if (isNearBottomRef.current) {
            setTimeout(() => {
              flatListRef.current?.scrollToEnd({ animated: true });
            }, 50);
          }

          // Incoming while this chat is open: no local notification
          // (the message is already on screen).
          if (newMessage.sender_id === resolvedParticipantId) {
            setParticipantOnline(true);
            setParticipantLastSeen(null);
            void markIncomingAsRead(owner, contact, key);

            if (onlineTimeoutRef.current) clearTimeout(onlineTimeoutRef.current);
            onlineTimeoutRef.current = setTimeout(() => {
              if (activeChatKeyRef.current !== key) return;
              setParticipantOnline(false);
              setParticipantLastSeen(formatTime(newMessage.created_at));
            }, 90 * 1000);
          }
    };

    const channel = supabase
      .channel(uniqueChannelName(`chat_messages_${owner}_${contact}`))
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `receiver_id=eq.${owner}`,
      }, onMessageInserted)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=eq.${owner}`,
      }, onMessageInserted)
      .subscribe((status) => {
        // Catch up on connect/reconnect; poll faster while socket is down.
        if (shouldCatchUp(status)) void loadChatMessages();
        else if (shouldRetry(status)) void loadChatMessages();
      });

    return () => {
      supabase.removeChannel(channel);
    };
  };

  const sendMessage = async (messageText?: string, tempId?: string, replySnapshot?: ReplyTarget | null) => {
    const text = messageText || newMessage.trim();
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!owner || !contact || !key || displayedChatKey !== key) return;
    if (!validateChatMessage(text).ok) return;

    try {
      const { outcome, data, errorCode } = await sendChatMessage(
        async (payload) => {
          const { data: saved, error } = await supabase.from('messages')
            .insert([payload])
            .select()
            .maybeSingle();
          return { data: saved, error };
        },
        {
          senderId: owner,
          receiverId: contact,
          senderName: profile?.name,
          senderType: profile?.type,
          message: text,
          id: tempId,
          replyTo: replySnapshot?.id ?? null,
        },
      );
      if (outcome === 'failed') {
        logger.warn('Message insert failed', { code: errorCode });
        throw new Error('Message could not be sent');
      }
      if (activeChatKeyRef.current !== key) return;

      if (outcome === 'sent-unreturned') {
        // Insert succeeded but the saved row was not returned; keep the
        // optimistic copy and let polling/realtime reconcile it.
        void loadChatMessages();
      } else if (data) {
        // Push is best effort and is not proof of device delivery.
        void notifyNewMessage(contact, owner, data.id);
        // Optimistic copy usi jagah pakki hoti hai: message idhar-udhar
        // nahi hilta, isliye bheja message turant aur sthir dikhta hai.
        setChatMessages(prev => {
          const next = prev.some(item => item.id === data.id)
            ? prev.map(item => item.id === data.id ? data : item)
            : prev.map(item => item.id === tempId ? data : item);
          saveCachedMessages(owner, contact, next);
          return next;
        });
      }
      if (!messageText) setNewMessage('');
      if (!tempId) {
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: true });
          }
        }, 100);
      }
    } catch {
      if (activeChatKeyRef.current === key) {
        if (tempId) setChatMessages(prev => prev.filter(item => item.id !== tempId));
        // If the user has not begun another draft, restore the failed message.
        setNewMessage(current => current || text);
        if (replySnapshot) {
          setReplyTarget(current => current ?? replySnapshot);
        }
        Alert.alert('Message not sent', 'Your message could not be sent. Please try again.');
      }
    }
  };

  // Pull-to-refresh handler
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadChatMessages(),
        updateParticipantStatusFromMessages()
      ]);
    } catch (error) {
      logger.error('Error refreshing chat:', error);
    } finally {
      setRefreshing(false);
    }
  };

  // Keep network polling and realtime updates active only while this chat is visible.
  // The previous separate effects performed duplicate initial loads and left a channel alive.
  useFocusEffect(
    useCallback(() => {
      if (!chatKey || !resolvedParticipantId) return;

      setActiveChatSenderId(resolvedParticipantId);
      void loadChatMessages();
      void updateParticipantStatusFromMessages();
      void loadAlias();

      // Internet wapas aate hi chat taaza ho jaye.
      const unsubscribeOnline = subscribeOnline((isOnline) => {
        if (isOnline) void loadChatMessages();
      });
      const unsubscribe = setupRealtimeSubscription();
      autoRefreshIntervalRef.current = setInterval(() => {
        void loadChatMessages();
        void updateParticipantStatusFromMessages();
      }, RefreshConfig.CHAT_REFRESH_INTERVAL);

      return () => {
        setActiveChatSenderId(null);
        if (autoRefreshIntervalRef.current) {
          clearInterval(autoRefreshIntervalRef.current);
          autoRefreshIntervalRef.current = null;
        }
        if (onlineTimeoutRef.current) {
          clearTimeout(onlineTimeoutRef.current);
          onlineTimeoutRef.current = null;
        }
        unsubscribeOnline();
        unsubscribe?.();
      };
    }, [resolvedParticipantId, participantId, chatKey])
  );

  const clearChat = () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!owner || !contact || !key || profile?.id !== owner ||
        displayedChatKey !== key) return;

    Alert.alert(
      'Clear Chat',
      'Hide existing messages on this device? The other person keeps their messages. History may return on other devices or after reinstalling.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear on this device',
          style: 'destructive',
          onPress: async () => {
            if (clearInFlightRef.current || activeChatKeyRef.current !== key) return;
            clearInFlightRef.current = key;
            try {
              const { data: identity, error: authError } = await supabase.auth.getUser();
              if (authError || identity.user?.id !== owner ||
                  activeChatKeyRef.current !== key) {
                throw new Error('Chat account changed');
              }

              // Persist first: never report success for an unconfirmed local write.
              const previous = clearCutoffRef.current?.key === key
                ? clearCutoffRef.current.cutoff ?? 0 : 0;
              const cutoff = Math.max(Date.now(), previous);
              await AsyncStorage.setItem(chatClearStorageKey(owner, contact), String(cutoff));
              await clearCachedConversation(owner, contact);

              if (activeChatKeyRef.current !== key || activeAccountRef.current !== owner) return;
              latestChatRequest.current += 1;
              clearCutoffRef.current = { key, cutoff };
              setChatMessages([]);
              setDisplayedChatKey(key);
              setShowOptionsModal(false);
              Alert.alert('Chat cleared', 'Previous messages are hidden on this device only.');
            } catch {
              if (activeChatKeyRef.current === key) {
                Alert.alert('Unable to clear chat', 'Please try again.');
              }
            } finally {
              if (clearInFlightRef.current === key) clearInFlightRef.current = null;
            }
          }
        }
      ]
    );
  };

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Optimized memoized message renderer
  const chatListItems = useMemo(() => withDateSeparators(visibleChatMessages), [visibleChatMessages]);
  const visibleById = useMemo(() => messagesById(visibleChatMessages), [visibleChatMessages]);
  const chatBodyState = resolveChatBodyState({
    messageCount: visibleChatMessages.length,
    initialLoadDone: settledChatKey === chatKey,
    loadFailed: failedChatKey === chatKey,
  });
  const renderMessage = useCallback(({ item: listItem }: { item: ChatListItem<ChatMessage> }) => {
    if (listItem.kind === 'separator') {
      return (
        <View style={{ alignSelf: 'center', backgroundColor: '#E2D5F0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 8 }}>
          <Text style={{ color: '#7452C2', fontSize: 12, fontWeight: 'bold' }}>{listItem.label}</Text>
        </View>
      );
    }
    const item = listItem.message;
    const isSentByMe = item.sender_id === profile?.id;
    const displayName = isSentByMe
      ? (profile?.name || item.sender_name)
      : (item.sender_id === resolvedParticipantId && visibleAlias ? visibleAlias : item.sender_name);
    const pictureIndex = isSentByMe ? ownPictureIndex : participantPictureIndex;

    return (
      <MessageItem
        item={item}
        isSentByMe={isSentByMe}
        displayName={displayName}
        pictureIndex={pictureIndex}
        formatTime={formatTime}
        quote={quoteFor(item, visibleById, signedInUserId, profile?.name,
          visibleAlias || participantName)}
        onReply={startReply}
      />
    );
  }, [profile, resolvedParticipantId, visibleAlias, ownPictureIndex, participantPictureIndex,
    visibleById, signedInUserId, participantName, startReply]);

  // Memoized message key extractor for better FlatList performance
  const keyExtractor = useCallback((item: ChatListItem<ChatMessage>) => item.id, []);

  // Show loading while resolving participant ID
  if (isResolvingId || !resolvedParticipantId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, color: '#666' }}>Loading chat...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, paddingBottom: keyboardInset }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      enabled={true}
    >
      <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={handleBackPress} style={styles.backButton} accessibilityLabel="Go back" />

        <TouchableOpacity
          style={styles.headerCenter}
          onPress={() => setBioSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${visibleAlias || participantName || participantPublic?.name || 'Chat'}`}
          activeOpacity={0.7}
        >
          <ChatAvatar
            name={visibleAlias || participantName || participantPublic?.name || 'Chat'}
            pictureIndex={participantPictureIndex}
            size={36}
            style={styles.headerProfileImage}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>{visibleAlias || participantName || participantPublic?.name || 'Chat'}</Text>
            {!!participantBio && (
              <Text style={styles.headerBio} numberOfLines={1}>{participantBio}</Text>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {participantOnline ? (
                <View style={styles.onlineDot} />
              ) : null}
              <Text style={styles.headerStatus} numberOfLines={1}>{participantOnline ? 'Online' : (participantLastSeen ? `Last message ${participantLastSeen}` : '')}</Text>
            </View>
          </View>
        </TouchableOpacity>
        <ProfileBioSheet
          visible={bioSheetOpen}
          name={visibleAlias || participantName || participantPublic?.name}
          type={participantType}
          bio={participantBio}
          pictureIndex={participantPictureIndex}
          onClose={() => setBioSheetOpen(false)}
        />

        <TouchableOpacity
          onPress={handleMenuPress}
          accessibilityRole="button"
          accessibilityLabel="Chat options"
          style={styles.menuButton}
          activeOpacity={0.3}
          delayPressIn={0}
        >
          <Text style={styles.menuButtonText}>⋯</Text>
        </TouchableOpacity>
      </View>

      {/* Messages */}
      <View style={{ flex: 1 }}>
        <ChatFadeIn key={chatKey ?? 'chat'}>
        <FlatList
          ref={flatListRef}
          data={chatListItems}
          renderItem={renderMessage}
          keyExtractor={keyExtractor}
          style={styles.messagesList}
          contentContainerStyle={styles.messagesContainer}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={true}
          maxToRenderPerBatch={10}
          windowSize={10}
          initialNumToRender={15}
          updateCellsBatchingPeriod={50}
          getItemLayout={undefined}
          disableVirtualization={false}
          keyboardShouldPersistTaps="handled"
          onScroll={(event) => {
            const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
            isNearBottomRef.current = isNearChatBottom({
              contentOffsetY: contentOffset.y,
              layoutHeight: layoutMeasurement.height,
              contentHeight: contentSize.height,
            });
          }}
          scrollEventThrottle={100}
          ListEmptyComponent={
            chatBodyState === 'skeleton' ? (
              <ChatLoadingSkeleton />
            ) : chatBodyState === 'error' ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 48 }}>
                <Text style={{ fontSize: 16, color: '#666', textAlign: 'center' }}>Could not load messages. Pull down to try again.</Text>
              </View>
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 48 }}>
                <Text style={{ fontSize: 16, color: '#666', textAlign: 'center' }}>No messages yet. Say hello to start the conversation.</Text>
              </View>
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#7736C9"
              colors={['#7736C9']}
            />
          }
        />
        </ChatFadeIn>
      </View>

      {isContactBlocked && (
        <View style={{ paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' }}>
          <Text style={{ color: '#666', fontSize: 14, textAlign: 'center' }}>
            You blocked this user. Their old messages stay visible, and you cannot
            send new messages until you unblock them from the chat options menu.
          </Text>
        </View>
      )}

      {replyTarget && !isContactBlocked ? (
        <ReplyBar target={replyTarget} onCancel={() => setReplyTarget(null)} />
      ) : null}

      {/* Input */}
      <View style={[styles.inputContainer, { paddingBottom: composerPaddingBottom }]}>
        <TextInput
          style={styles.messageInput}
          value={chatKey ? newMessage : ''}
          onChangeText={setNewMessage}
          editable={Boolean(chatKey) && displayedChatKey === chatKey && !isContactBlocked}
          placeholder="Type a message..."
          placeholderTextColor="#666"
          multiline
          maxLength={500}
          returnKeyType="send"
          blurOnSubmit={false}
          onSubmitEditing={handleSendMessage}
        />
        <TouchableOpacity
          onPress={handleSendMessage}
          style={[styles.sendButton, (isSending || !chatKey || displayedChatKey !== chatKey || isContactBlocked || newMessage.trim() === '') && { opacity: 0.5 }]}
          activeOpacity={0.3}
          delayPressIn={0}
          disabled={isSending || !chatKey || displayedChatKey !== chatKey || isContactBlocked || newMessage.trim() === ''}
        >
          <Text style={styles.sendButtonText}>{isSending ? 'Sending...' : 'Send'}</Text>
        </TouchableOpacity>
      </View>

      {/* Options Modal */}
      <Modal
        visible={showOptionsModal}
        transparent={true}
        animationType="fade"
        onRequestClose={handleOptionsClose}
        hardwareAccelerated={true}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={handleOptionsClose}
          delayPressIn={0}
        >
          <View style={styles.modalContent}>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleChangeNamePress}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={styles.modalOptionText}>Change Name</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={clearChat}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={styles.modalOptionText}>Clear Chat</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                setShowOptionsModal(false);
                if (signedInUserId && resolvedParticipantId) {
                  promptReport({
                    reporterId: signedInUserId, targetType: 'user',
                    targetId: resolvedParticipantId, reportedUserId: resolvedParticipantId,
                  });
                }
              }}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={styles.modalOptionText}>Report User</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                setShowOptionsModal(false);
                if (!resolvedParticipantId) return;
                if (isAdminViewer) {
                  toggleAdminBlock(
                    resolvedParticipantId,
                    participantName || participantPublic?.name || 'this user');
                } else if (isContactBlocked) {
                  void unblock(resolvedParticipantId);
                } else {
                  promptBlock(participantName || 'this user', () => {
                    void block(resolvedParticipantId);
                  });
                }
              }}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={styles.modalOptionText}>{isContactBlocked ? 'Unblock User' : 'Block User'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleOptionsClose}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={styles.modalOptionText}>Cancel</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Change Name Modal */}
      <Modal
        visible={showChangeNameModal}
        transparent={true}
        animationType="fade"
        onRequestClose={handleChangeNameClose}
        hardwareAccelerated={true}
      >
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalContent, { padding: 16, width: '85%', maxWidth: 400, maxHeight: '88%' }]}>
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={[styles.modalOptionText, { fontWeight: '700', marginBottom: 8 }]}>Change Display Name</Text>
            <TextInput
              value={tempAlias}
              onChangeText={setTempAlias}
              placeholder="Enter name"
              placeholderTextColor="#999"
              style={{
                backgroundColor: '#fff',
                color: '#35215E',
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 8,
                marginBottom: 12,
              }}
              autoFocus={true}
              returnKeyType="done"
              onSubmitEditing={handleSaveAlias}
              maxLength={INPUT_LIMITS.chatAlias}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <TouchableOpacity
                onPress={handleChangeNameClose}
                style={{ marginRight: 12, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
                delayPressIn={0}
              >
                <Text style={styles.modalOptionText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveAlias}
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
                delayPressIn={0}
              >
                <Text style={styles.modalOptionText}>Save</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <ReportReasonHost />
    </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  paddingVertical: 12,
  marginTop: HEADER_TOP_PADDING,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#ccc',
  },
  backButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 24,
    color: '#35215E',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginLeft: 16,
  },
  headerProfileImage: {
    marginRight: 8,
  },
  headerBio: {
    fontSize: 12,
    color: '#7452C2',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
  },
  menuButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButtonText: {
    fontSize: 24,
    color: '#35215E',
    fontWeight: 'bold',
  },
  messagesList: {
    flex: 1,
    backgroundColor: '#fff',
  },
  messagesContainer: {
    paddingVertical: 16,
  },
  messageContainer: {
    flexDirection: 'row',
    marginVertical: 4,
    marginHorizontal: 16,
    alignItems: 'flex-end',
  },
  myMessageContainer: {
    justifyContent: 'flex-end',
  },
  theirMessageContainer: {
    justifyContent: 'flex-start',
  },
  profileImage: {
    marginHorizontal: 8,
  },
  messageBubble: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    marginHorizontal: 4,
  },
  myMessageBubble: {
    backgroundColor: '#7452C2',
    borderBottomRightRadius: 6,
  },
  theirMessageBubble: {
    backgroundColor: '#FBF8FE',
    borderWidth: 1,
    borderColor: '#EFE6FA',
    borderBottomLeftRadius: 6,
  },
  senderName: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#7452C2',
    marginBottom: 4,
  },
  messageText: {
    fontSize: 16,
    lineHeight: 20,
  },
  myMessageText: {
    color: '#fff',
  },
  theirMessageText: {
    color: '#35215E',
  },
  messageTime: {
    fontSize: 11,
    marginTop: 4,
  },
  myMessageTime: {
    color: '#ccc',
    textAlign: 'right',
  },
  theirMessageTime: {
    color: '#8B7BB5',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E6DEF2',
    minHeight: 60,
    position: 'relative',
    zIndex: 1000,
  },
  messageInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#E6DEF2',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: '#35215E',
    backgroundColor: '#FBF8FE',
    maxHeight: 100,
    marginRight: 12,
  },
  sendButton: {
    backgroundColor: '#7452C2',
    minHeight: 48,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 25,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  sendButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#000',
    borderRadius: 12,
    paddingVertical: 8,
    minWidth: 160,
    width: '85%',
    maxWidth: 400,
    maxHeight: '88%',
  },
  modalOption: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  modalOptionText: {
    color: '#fff',
    fontSize: 16,
    textAlign: 'center',
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#32BD70',
    marginRight: 6,
  },
  headerStatus: {
    fontSize: 12,
    color: '#666',
  },
});