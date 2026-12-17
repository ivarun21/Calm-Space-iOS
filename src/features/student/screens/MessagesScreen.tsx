import { shouldCatchUp, shouldRetry, uniqueChannelName } from '@/lib/realtimeChannel';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import { supabase } from '@/lib/supabase';
import { ReceivedMessage } from '@/types/Message';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';
import { seedChatCacheFromInbox } from '@/lib/chatMessageCache';
import { logger } from '@/lib/logger';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { isUnreadIncomingMessage, normalizeSenderType } from '@/lib/chatConversationSafety';
import {
  chatClearPrefix,
  chatClearStorageKey,
  isMessageVisibleAfterClear,
  parseChatClearCutoff,
  parseChatClearCutoffs,
} from '@/lib/chatClearStorage';
import { Alert } from '@/lib/appAlert';
import { PeopleSearchSection } from '@/components/chat/PeopleSearchSection';
import type { PeopleSearchProfile } from '@/lib/publicProfiles';
import { BackButton } from '@/components/BackButton';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { resolveProfilePictureIndex } from '@/lib/chatAvatar';
import { profilePics } from '@/constants/ProfilePhotos';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function MessagesPage({ chatPathname = '/student/chat' }: { chatPathname?: string } = {}) {
  const router = useRouter();
  const { session } = useAuth();
  const signedInUserId = session?.user.id ?? null;
  const activeAccountRef = useRef(signedInUserId);
  activeAccountRef.current = signedInUserId;
  const { data: profile } = useProfile(signedInUserId);

  const [searchText, setSearchText] = useState('');
  const [sentMessages, setSentMessages] = useState<ReceivedMessage[]>([]);
  const [filteredMessages, setFilteredMessages] = useState<ReceivedMessage[]>([]);
  const [isSelectMode, setIsSelectMode] = useState(false);
  // Selection holds partner ids, not latest-message ids: a poll that
  // brings a newer message must not silently drop the selection.
  const [selectedMessages, setSelectedMessages] = useState<string[]>([]);
  const [isChatDeleteMode, setIsChatDeleteMode] = useState(false);
  const [aliases, setAliases] = useState<{[participantId: string]: string}>({});
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // Pehla load pura hone tak "No Conversations" nahi: skeleton.
  const [settledAccountId, setSettledAccountId] = useState<string | null>(null);

  // A screen may stay mounted through account switching.
  useEffect(() => {
    setAliases({});
    setSentMessages([]);
    setFilteredMessages([]);
    setSelectedMessages([]);
    setSettledAccountId(null);
  }, [signedInUserId]);

  // Load once on focus, then poll only while the message inbox is visible.
  // Avoid three simultaneous initial fetches on a fresh inbox mount.
  useFocusEffect(
    useCallback(() => {
      if (!profile?.id) return;

      void loadSentMessages();

      const refreshInterval = setInterval(() => {
        void loadSentMessages();
      }, RefreshConfig.MESSAGES_REFRESH_INTERVAL);

      return () => clearInterval(refreshInterval);
    }, [profile?.id])
  );

  // Group messages by contact for chat delete mode
  const getUniqueContacts = (messages: ReceivedMessage[]) => {
    const contactMap = new Map<string, ReceivedMessage>();

    messages.forEach(message => {
      const contactKey = message.sender_id; // This is now the conversation partner
      if (!contactMap.has(contactKey)) {
        contactMap.set(contactKey, message);
      } else {
        // Keep the most recent message for each contact
        const existing = contactMap.get(contactKey)!;
        if (new Date(message.created_at) > new Date(existing.created_at)) {
          contactMap.set(contactKey, message);
        }
      }
    });

    return Array.from(contactMap.values());
  };  // Set up real-time subscription for new messages
  useFocusEffect(
    useCallback(() => {
    if (!profile?.id) return;

    // Postgres Changes supports a single-column filter per binding; an
    // or(...) filter never matches. Subscribe to each direction separately.
    const onInsert = () => {
      loadSentMessages();
    };
    const onUpdate = () => {
      loadSentMessages();
    };
    const channel = supabase
      .channel(uniqueChannelName(`conversations_${profile.id}`))
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profile.id}`,
      }, onInsert)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `sender_id=eq.${profile.id}`,
      }, onInsert)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profile.id}`,
      }, onUpdate)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `sender_id=eq.${profile.id}`,
      }, onUpdate)
      .subscribe((status) => {
        if (shouldCatchUp(status) || shouldRetry(status)) onInsert();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
    }, [profile?.id])
  );

  // Filter messages based on search text
  useEffect(() => {
    // Block ke baad bhi purani conversations dikhti rehti hain —
    // kisi panel mein message hide nahi hota, admin ko to bilkul nahi.
    const term = searchText.trim().toLowerCase();
    if (term === '') {
      setFilteredMessages(sentMessages);
    } else {
      const filteredMsgs = sentMessages.filter(message =>
        // Legacy rows can carry a null sender_name/message; searching
        // must not crash the inbox on one. Nickname se bhi dhoondho.
        (message.sender_name ?? '').toLowerCase().includes(term) ||
        (aliases[message.sender_id] ?? '').toLowerCase().includes(term) ||
        (message.message ?? '').toLowerCase().includes(term)
      );
      setFilteredMessages(filteredMsgs);
    }
    // Selection is intentionally kept across polls and filtering; it is
    // cleared only by the user's own actions (toggle/delete).
  }, [searchText, sentMessages, aliases]);


  // Local-hide cutoffs (delete-chat / clear-chat) for this account.
  const loadClearCutoffs = async (ownerId: string): Promise<Map<string, number>> => {
    try {
      const keys = (await AsyncStorage.getAllKeys())
        .filter(key => key.startsWith(chatClearPrefix(ownerId)));
      if (keys.length === 0) return new Map();
      const entries = await AsyncStorage.multiGet(keys);
      return parseChatClearCutoffs(ownerId, entries);
    } catch {
      return new Map();
    }
  };

  const loadSentMessages = async () => {
    try {
      if (!profile || profile.id !== activeAccountRef.current) return;

      // Fetch ALL messages where current student is either sender OR receiver (private conversations)
      const { data: messages, error } = await supabase
        .from('messages')
        .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
        .or(`sender_id.eq.${profile.id},receiver_id.eq.${profile.id}`)
        .order('created_at', { ascending: false }).limit(1000);

      if (error) {
        logger.error('Error fetching messages:', error);
        if (profile.id === activeAccountRef.current) {
          setLoadError(true);
          setSettledAccountId(profile.id);
        }
        return;
      }

      if (messages) {
        const cutoffs = await loadClearCutoffs(profile.id);
        if (profile.id !== activeAccountRef.current) return;
        // Locally hidden conversations stay hidden until a newer message.
        const visibleMessages = messages.filter(msg => {
          const partnerId = msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id;
          return isMessageVisibleAfterClear(msg, cutoffs.get(partnerId) ?? null);
        });
        // Group messages by conversation partner
        const conversationMap = new Map<string, any>();
        const participantIds = new Set<string>();

        // First, collect all unique participant IDs
        visibleMessages.forEach(msg => {
          const partnerId = msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id;
          participantIds.add(partnerId);
        });

        // Fetch names for all participants from profiles table
        const { data: profilesData, error: profilesError } =
          await fetchPublicProfilesByIds(Array.from(participantIds));

        if (profilesError) {
          logger.error('Error fetching participant profiles:', profilesError);
        }

        // Create a map of participant IDs to their profiles
        const profilesMap = new Map<string, any>();
        if (profilesData) {
          profilesData.forEach(p => {
            profilesMap.set(p.id, p);
          });
        }

        visibleMessages.forEach(msg => {
          // Determine who the conversation partner is
          const partnerId = msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id;

          // Only keep the most recent message for each conversation
          if (!conversationMap.has(partnerId) ||
              new Date(msg.created_at) > new Date(conversationMap.get(partnerId)!.created_at)) {

            // Partner identity: the latest message may be our own, so its
            // sender_name/type describe us, not the partner.
            const partnerProfile = profilesMap.get(partnerId);
            const partnerName = partnerProfile?.name ||
              (msg.sender_id === partnerId ? msg.sender_name : null) || 'Unknown User';
            const partnerType = normalizeSenderType(
              partnerProfile?.type ||
              (msg.sender_id === partnerId ? msg.sender_type : 'student'));

            // Create a standardized message format for display
            conversationMap.set(partnerId, {
              id: msg.id,
              sender_id: partnerId, // Show partner as sender for consistency
              receiver_id: profile.id,
              sender_name: partnerName,
              sender_type: partnerType,
              message: msg.sender_id === profile.id ?
                `You: ${msg.message ?? ''}` : (msg.message ?? ''), // Prefix with "You:" if student sent it
              created_at: msg.created_at,
              is_read: msg.is_read,
              profilePic: resolveProfilePictureIndex(partnerProfile?.profile_picture_index, profilePics.length),
              originalSenderId: msg.sender_id // Keep track of who actually sent the message
            });
          }
        });

        if (profile.id !== activeAccountRef.current) return;
        // Inbox ke messages se har chat ka cache bhar do: chat khulte
        // hi turant dikhega, server copy peeche se mil jaayegi.
        seedChatCacheFromInbox(profile.id, visibleMessages);
        setLoadError(false);
        setSettledAccountId(profile.id);
        const transformedMessages = Array.from(conversationMap.values())
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        setSentMessages(transformedMessages);
        void loadAliases(Array.from(participantIds));
      }
    } catch (error) {
      logger.error('Error loading messages:', error);
      if (error instanceof Error && (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch'))) {
        logger.debug('Network error while loading messages');
      }
      // Keep the inbox already on screen; only flag the error.
      setLoadError(true);
      if (profile?.id && profile.id === activeAccountRef.current) {
        setSettledAccountId(profile.id);
      }
    }
  };

  const toggleSelectMode = () => {
    setIsSelectMode(!isSelectMode);
    setSelectedMessages([]);
    // Exit chat delete mode when entering message selection mode
    if (!isSelectMode) {
      setIsChatDeleteMode(false);
    }
  };

  const toggleMessageSelection = (partnerId: string) => {
    setSelectedMessages(prev =>
      prev.includes(partnerId)
        ? prev.filter(id => id !== partnerId)
        : [...prev, partnerId]
    );
  };

  const selectAllMessages = () => {
    if (selectedMessages.length === filteredMessages.length) {
      setSelectedMessages([]);
    } else {
      setSelectedMessages(filteredMessages.map(msg => msg.sender_id));
    }
  };

  // Delete in the inbox is a local hide on this device (the existing
  // clear-chat cutoff). Server rows belong to both participants and are
  // never deleted from here; the other person keeps their copy.
  const hideConversationsLocally = async (
    partners: { partnerId: string; latestAt: string }[],
  ): Promise<boolean> => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current || partners.length === 0) return false;
    try {
      for (const { partnerId, latestAt } of partners) {
        const key = chatClearStorageKey(owner, partnerId);
        const previous = parseChatClearCutoff(await AsyncStorage.getItem(key)) ?? 0;
        const latest = Date.parse(latestAt);
        const cutoff = Math.max(Date.now(), previous,
          Number.isFinite(latest) ? latest : 0);
        await AsyncStorage.setItem(key, String(cutoff));
      }
      if (owner !== activeAccountRef.current) return false;
      const hiddenIds = new Set(partners.map(partner => partner.partnerId));
      setSentMessages(prev => prev.filter(msg => !hiddenIds.has(msg.sender_id)));
      setFilteredMessages(prev => prev.filter(msg => !hiddenIds.has(msg.sender_id)));
      return true;
    } catch {
      return false;
    }
  };

  const deleteSelectedMessages = async () => {
    if (selectedMessages.length === 0) return;
    const selected = sentMessages.filter(msg => selectedMessages.includes(msg.sender_id));
    Alert.alert(
      'Hide Conversations',
      `Hide ${selected.length} conversation(s) on this device? The other person keeps their messages. A new message will show the conversation again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Hide',
          style: 'destructive',
          onPress: async () => {
            const ok = await hideConversationsLocally(
              selected.map(msg => ({ partnerId: msg.sender_id, latestAt: msg.created_at })),
            );
            if (ok) {
              setSelectedMessages([]);
              setIsSelectMode(false);
              Alert.alert('Hidden', 'Conversation(s) hidden on this device.');
            } else {
              Alert.alert('Error', 'Could not hide the conversation(s). Please try again.');
            }
          },
        },
      ],
    );
  };

  const deleteChatWithContact = async (partnerId: string, partnerName: string) => {
    const latest = sentMessages.find(msg => msg.sender_id === partnerId);
    Alert.alert(
      'Hide Conversation',
      `Hide your conversation with ${partnerName} on this device? ${partnerName} keeps their messages. A new message will show the conversation again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Hide Conversation',
          style: 'destructive',
          onPress: async () => {
            const ok = await hideConversationsLocally([
              { partnerId, latestAt: latest?.created_at ?? new Date().toISOString() },
            ]);
            if (ok) {
              setIsChatDeleteMode(false);
              Alert.alert('Hidden', `Conversation with ${partnerName} hidden on this device.`);
            } else {
              Alert.alert('Error', 'Could not hide the conversation. Please try again.');
            }
          },
        },
      ],
    );
  };

  const toggleChatDeleteMode = () => {
    setIsChatDeleteMode(!isChatDeleteMode);
    // Exit message selection mode when entering chat delete mode
    if (!isChatDeleteMode) {
      setIsSelectMode(false);
      setSelectedMessages([]);
    }
  };

  // Load aliases for all participants
  const loadAliases = async (participantIds: string[]) => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current) return;
    try {
      const aliasMap: { [key: string]: string } = {};
      const keys = participantIds.map(contact => chatAliasStorageKey(owner, contact));
      const entries = await AsyncStorage.multiGet(keys);
      if (owner !== activeAccountRef.current) return;
      entries.forEach((entry, index) => {
        if (entry[1]) aliasMap[participantIds[index]] = entry[1];
      });
      setAliases(aliasMap);
    } catch {
      logger.warn('Unable to load chat nicknames');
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

  const getSenderTypeIcon = (senderType: string) => {
    switch (normalizeSenderType(senderType)) {
      case 'expert': return '🩺';
      case 'peer': return '👥';
      default: return '💬';
    }
  };

  const handleChatWithSender = (message: ReceivedMessage) => {
    // Mark every incoming message from this partner as read on open.
    void markConversationAsRead(message.sender_id);

    router.push({
      pathname: chatPathname as never,
      params: {
        participantId: message.sender_id, // This is now the conversation partner
        participantName: aliases[message.sender_id] || message.sender_name,
        participantType: message.sender_type,
        participantPictureIndex: message.profilePic ?? ''
      }
    });
  };

  const handleChatWithPerson = (person: PeopleSearchProfile) => {
    router.push({
      pathname: chatPathname as never,
      params: {
        participantId: person.id,
        participantName: person.name || 'Calm Space member',
        participantType: person.type || 'STUDENT',
        participantPictureIndex: person.profile_picture_index ?? '',
      },
    } as never);
  };

  const markConversationAsRead = async (partnerId: string) => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current) return;
    try {
      const { error } = await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('sender_id', partnerId)
        .eq('receiver_id', owner)
        .eq('is_read', false);
      if (error || owner !== activeAccountRef.current) return;
      setSentMessages(prev => prev.map(msg =>
        msg.sender_id === partnerId ? { ...msg, is_read: true } : msg));
      setFilteredMessages(prev => prev.map(msg =>
        msg.sender_id === partnerId ? { ...msg, is_read: true } : msg));
    } catch {
      logger.warn('Unable to mark conversation as read');
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await loadSentMessages();
    } catch (error) {
      logger.error('Error refreshing messages:', error);
    } finally {
      setRefreshing(false);
    }
  };

  const renderReceivedMessage = ({ item }: { item: ReceivedMessage }) => {
    const isSelected = selectedMessages.includes(item.sender_id);

    return (
      <TouchableOpacity
        style={[
          styles.messageItem,
          isSelected && styles.selectedMessageItem,
          isChatDeleteMode && styles.chatDeleteModeItem
        ]}
        onPress={() => {
          if (isSelectMode) {
            toggleMessageSelection(item.sender_id);
          } else if (isChatDeleteMode) {
            deleteChatWithContact(item.sender_id, item.sender_name);
          } else {
            handleChatWithSender(item);
          }
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Chat with ${aliases[item.sender_id] || item.sender_name}`}
      >
        {isSelectMode && (
          <View style={styles.selectionCheckbox}>
            <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
              {isSelected && <Text style={styles.checkmark}>✓</Text>}
            </View>
          </View>
        )}

        {isChatDeleteMode && (
          <View style={styles.deleteIndicator}>
            <Text style={styles.deleteIcon}>🗑️</Text>
          </View>
        )}

        <View style={styles.messageHeader}>
          <View style={styles.profileContainer}>
            <ChatAvatar name={aliases[item.sender_id] || item.sender_name} pictureIndex={item.profilePic} size={50} />
            <View style={styles.senderTypeIndicator}>
              <Text style={styles.senderTypeIcon}>{getSenderTypeIcon(item.sender_type)}</Text>
            </View>
          </View>

          <View style={styles.messageContent}>
            <View style={styles.messageTop}>
              <Text style={styles.senderName} numberOfLines={1}>
                {aliases[item.sender_id] || item.sender_name}
              </Text>
              <Text style={styles.timestamp}>{formatTimestamp(item.created_at)}</Text>
            </View>

            <Text style={styles.lastMessage} numberOfLines={2}>
              {item.message}
            </Text>

            <Text style={styles.senderTypeLabel}>
              {isChatDeleteMode
                ? 'Tap to delete all messages with this contact'
                : normalizeSenderType(item.sender_type) === 'expert' ? 'Mental Health Expert' :
                  normalizeSenderType(item.sender_type) === 'peer' ? 'Peer Listener' :
                  normalizeSenderType(item.sender_type) === 'admin' ? 'Administrator' : 'Contact'}
            </Text>
          </View>

          {isUnreadIncomingMessage(item, profile?.id) && (
            <View style={styles.unreadIndicator} />
          )}
        </View>

  {/* chat button moved inside messageContent so it sits directly under the timestamp */}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>My Conversations</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>Private chats{profile?.name ? ` with ${profile.name}` : ''}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      {/* Search Box */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search people or conversations..."
            placeholderTextColor="#999"
            value={searchText}
            onChangeText={setSearchText}
            maxLength={INPUT_LIMITS.search}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchText.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchText('')}
              style={styles.clearButton}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Text style={styles.clearButtonText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <PeopleSearchSection
        query={searchText}
        currentUserId={signedInUserId}
        onSelect={handleChatWithPerson}
      />

      {/* Select Mode Controls */}
      <View style={styles.selectModeControls}>
        <TouchableOpacity
          onPress={toggleSelectMode}
          style={[styles.selectModeButton, isSelectMode && styles.selectModeButtonActive]}
        >
          <Text style={[styles.selectModeButtonText, isSelectMode && styles.selectModeButtonTextActive]}>
            {isSelectMode ? 'Cancel' : 'Select'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={toggleChatDeleteMode}
          style={[styles.chatDeleteButton, isChatDeleteMode && styles.chatDeleteButtonActive]}
        >
          <Text style={[styles.chatDeleteButtonText, isChatDeleteMode && styles.chatDeleteButtonTextActive]}>
            {isChatDeleteMode ? 'Cancel' : 'Delete Chats'}
          </Text>
        </TouchableOpacity>

        {isSelectMode && (
          <>
            <TouchableOpacity
              onPress={selectAllMessages}
              style={styles.selectAllButton}
            >
              <Text style={styles.selectAllButtonText}>
                {selectedMessages.length === filteredMessages.length ? 'Deselect All' : 'Select All'}
              </Text>
            </TouchableOpacity>

            {selectedMessages.length > 0 && (
              <TouchableOpacity
                onPress={deleteSelectedMessages}
                style={styles.deleteButton}
              >
                <Text style={styles.deleteButtonText}>
                  Delete ({selectedMessages.length})
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </View>

      {/* Content Area */}
      <View style={styles.messagesArea}>
        {isChatDeleteMode && filteredMessages.length > 0 && (
          <View style={[styles.footer, { backgroundColor: '#FBEFC4' }]}>
            <Text style={[styles.footerText, { color: '#C27B33' }]}>
              💡 Tap on any message to delete all conversations with that contact
            </Text>
          </View>
        )}

        {/* My Messages View */}
        {(isChatDeleteMode ? getUniqueContacts(filteredMessages) : filteredMessages).length === 0 ? (
          resolveChatBodyState({
            messageCount: 0,
            initialLoadDone: settledAccountId === signedInUserId,
            loadFailed: loadError,
          }) === 'skeleton' && searchText.length === 0 ? (
            <ChatLoadingSkeleton variant="inbox" />
          ) : (
            <View style={styles.emptyContainer}>
              {loadError && searchText.length === 0 ? (
                <>
                  <Text style={styles.emptyIcon}>📡</Text>
                  <Text style={styles.emptyTitle}>Could Not Load Conversations</Text>
                  <Text style={styles.emptyText}>
                    Check your connection and try again.
                  </Text>
                  <TouchableOpacity
                    style={styles.chatButton}
                    onPress={() => void onRefresh()}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading conversations"
                  >
                    <Text style={styles.chatButtonText}>Retry</Text>
                  </TouchableOpacity>
                </>
              ) : searchText.length > 0 ? (
                <>
                  <Text style={styles.emptyIcon}>🔍</Text>
                  <Text style={styles.emptyTitle}>No Conversations Found</Text>
                  <Text style={styles.emptyText}>
                    No older conversations for "{searchText}". People matching your search appear above.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.emptyIcon}>📨</Text>
                  <Text style={styles.emptyTitle}>No Conversations Yet</Text>
                  <Text style={styles.emptyText}>
                    You haven't started any conversations yet.
                    When experts, peers, or admins message you, your conversations will appear here.
                  </Text>
                </>
              )}
            </View>
          )
          ) : (
            <FlatList
              data={isChatDeleteMode ? getUniqueContacts(filteredMessages) : filteredMessages}
              renderItem={renderReceivedMessage}
              keyExtractor={(item) => isChatDeleteMode ? `chat_${item.sender_id}` : item.id}
              showsVerticalScrollIndicator={false}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={9}
              removeClippedSubviews
              style={styles.messagesList}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor="#7736C9"
                  colors={['#7736C9']}
                />
              }
            />
          )
        }
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          {isChatDeleteMode
            ? `${getUniqueContacts(filteredMessages).length} conversation${getUniqueContacts(filteredMessages).length === 1 ? '' : 's'}`
            : searchText
              ? `${filteredMessages.length} conversation${filteredMessages.length === 1 ? '' : 's'} found`
              : `${sentMessages.length} active conversation${sentMessages.length === 1 ? '' : 's'}`}
        </Text>
      </View>
    </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 25,
    alignSelf: 'flex-start',
    marginBottom: 15,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
  },
  debugRefreshButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    padding: 10,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  debugRefreshIcon: {
    fontSize: 20,
    color: '#FBF8FE',
  },
  backButtonText: {
    color: '#FBF8FE',
    fontSize: 16,
    fontWeight: 'bold',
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
  searchContainer: {
    backgroundColor: '#FBF8FE',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FBF8FE',
    borderRadius: 25,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#E6DEF2',
  },
  searchIcon: {
    fontSize: 18,
    marginRight: 10,
    color: '#666',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#35215E',
  },
  clearButton: {
    padding: 5,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  clearButtonText: {
    fontSize: 16,
    color: '#999',
    fontWeight: 'bold',
  },
  messagesArea: {
    flex: 1,
    backgroundColor: '#FBF8FE',
  },
  messagesList: {
    flex: 1,
  },
  messageItem: {
    backgroundColor: '#FBF8FE',
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  profileContainer: {
    position: 'relative',
    marginRight: 15,
  },
  onlineIndicator: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#7FB894',
    borderWidth: 2,
    borderColor: '#FBF8FE',
  },
  messageContent: {
    flex: 1,
    minWidth: 0,
  },
  messageTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  senderName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#35215E',
    flex: 1,
    marginRight: 8,
  },
  timestamp: {
    fontSize: 12,
    color: '#999',
  },
  lastMessage: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  unreadBadge: {
    backgroundColor: '#8A72D6',
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  unreadText: {
    color: '#FBF8FE',
    fontSize: 12,
    fontWeight: 'bold',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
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
    color: '#666',
    textAlign: 'center',
    lineHeight: 24,
  },
  footer: {
    backgroundColor: '#FBF8FE',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#E6DEF2',
  },
  footerText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
  openChatButton: {
    backgroundColor: '#8A72D6',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 15,
    marginTop: 10,
    alignSelf: 'flex-end',
  },
  openChatButtonText: {
    color: '#FBF8FE',
    fontSize: 14,
    fontWeight: 'bold',
  },
  senderTypeIndicator: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: '#FBF8FE',
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E6DEF2',
  },
  senderTypeIcon: {
    fontSize: 12,
  },
  senderTypeLabel: {
    fontSize: 12,
    color: '#8A72D6',
    fontWeight: '600',
    marginTop: 4,
  },
  unreadIndicator: {
    width: 8,
    height: 8,
    backgroundColor: '#D86B6B',
    borderRadius: 4,
    marginLeft: 10,
  },
  chatButton: {
    backgroundColor: '#7FB894',
    paddingHorizontal: 20,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 20,
  },
  chatButtonText: {
    color: '#FBF8FE',
    fontSize: 14,
    fontWeight: 'bold',
    marginLeft: 5,
  },
  toggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#FBF8FE',
    paddingHorizontal: 20,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  toggleButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 20,
    backgroundColor: '#FBF8FE',
    marginHorizontal: 5,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E6DEF2',
  },
  activeToggle: {
    backgroundColor: '#8A72D6',
    borderColor: '#8A72D6',
  },
  toggleText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
  },
  activeToggleText: {
    color: '#FBF8FE',
  },
  selectModeControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FBF8FE',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E6DEF2',
  },
  selectModeButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#7FB894',
  },
  selectModeButtonActive: {
    backgroundColor: '#7FB894',
  },
  selectModeButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#7FB894',
  },
  selectModeButtonTextActive: {
    color: '#FBF8FE',
  },
  selectAllButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 15,
    backgroundColor: '#FBF8FE',
  },
  selectAllButtonText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#666',
  },
  deleteButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#8A72D6',
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FBF8FE',
  },
  selectedMessageItem: {
    backgroundColor: '#F3ECFB',
    borderLeftWidth: 4,
    borderLeftColor: '#A589E8',
  },
  selectionCheckbox: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 1,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#ccc',
    backgroundColor: '#FBF8FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: {
    backgroundColor: '#7FB894',
    borderColor: '#7FB894',
  },
  checkmark: {
    color: '#FBF8FE',
    fontSize: 16,
    fontWeight: 'bold',
  },
  chatDeleteButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#8A72D6',
  },
  chatDeleteButtonActive: {
    backgroundColor: '#8A72D6',
  },
  chatDeleteButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#8A72D6',
  },
  chatDeleteButtonTextActive: {
    color: '#FBF8FE',
  },
  deleteIndicator: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 1,
    backgroundColor: '#8A72D6',
    borderRadius: 12,
    padding: 4,
  },
  deleteIcon: {
    fontSize: 16,
  },
  chatDeleteModeItem: {
    backgroundColor: '#F7F2FC',
    borderLeftWidth: 4,
    borderLeftColor: '#8A72D6',
  },
});