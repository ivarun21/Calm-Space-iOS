import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage, GroupedConversation } from '@/types/Message';
import { sendLocalNotification } from '@/lib/notificationService';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';
import { friendlyErrorMessage } from '@/lib/userError';
import { fetchPublicProfilesByIds, searchPublicProfiles } from '@/lib/publicProfiles';
import { peopleRoleLabel } from '@/components/chat/PeopleSearchSection';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    chatClearPrefix,
    chatClearStorageKey,
    isMessageVisibleAfterClear,
    parseChatClearCutoffs,
} from '@/lib/chatClearStorage';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';
import { uniqueChannelName } from '@/lib/realtimeChannel';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface Student {
    id: string; // uuid
    name: string;
    type?: string;
    profile_picture_index?: number | null;
}


export default function ConsultationPage() {
    const router = useRouter();

    const { session } = useAuth();
    const { data: profile } = useProfile(session?.user.id);

    const [searchText, setSearchText] = useState('');
    const [students, setStudents] = useState<Student[]>([]);
    const [filteredStudents, setFilteredStudents] = useState<Student[]>([]);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [groupedConversations, setGroupedConversations] = useState<GroupedConversation[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const searchInFlight = useRef(false);
    const notifiedMessageIds = useRef(new Set<string>());
    const { blockedIds } = useBlockedUsers(session?.user.id ?? null);
    const blockedIdsRef = useRef(blockedIds);
    blockedIdsRef.current = blockedIds;
    const [loadError, setLoadError] = useState(false);
    // Pehla load pura hone tak "No Messages" nahi: skeleton.
    const [settledAccountId, setSettledAccountId] = useState<string | null>(null);
    // Hide cutoffs / partner profiles from the last load, so realtime
    // regrouping applies the same filters and names as loadMessages.
    const clearCutoffsRef = useRef(new Map<string, number>());
    const partnerProfilesRef = useRef(new Map<string, { name: string | null; type: string | null; pic: number | null }>());

    // Reload on focus so returning from a chat refreshes previews.
    useFocusEffect(
        useCallback(() => {
            if (profile?.id) void loadMessages();
            // loadMessages reads the current profile; reload when it arrives.
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [profile?.id])
    );

    // Block ke baad bhi purani conversations dikhti rehti hain;
    // blocked list sirf notification chup rakhne ke kaam aati hai.


    // Search people as the expert types (name or registration number).
    useEffect(() => {
        if (searchText.trim().length < 2) { setStudents([]); setFilteredStudents([]); return; }
        const timer = setTimeout(() => { void handleSearch(searchText); }, 300);
        return () => clearTimeout(timer);
        // handleSearch reads the latest term passed to it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchText]);

    // Set up real-time subscription for new messages
    useEffect(() => {
        if (!profile) return;

        const channel = supabase
            .channel(uniqueChannelName(`expert_messages_${profile.id}`))
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${profile.id}`,
                },
                (payload: any) => {
                    logger.debug('New message received');
                    const newMessage = payload.new as ChatMessage;
                    // Generic text only: never put sender name or message
                    // content in a lock-screen notification. Blocked
                    // senders and duplicates stay silent.
                    if (newMessage.id && !notifiedMessageIds.current.has(newMessage.id) &&
                        !blockedIdsRef.current.has(newMessage.sender_id)) {
                        notifiedMessageIds.current.add(newMessage.id);
                        sendLocalNotification(
                            'New message',
                            'You have a new message',
                            { type: 'message', senderId: newMessage.sender_id }
                        ).catch(() => logger.warn('Local notification unavailable'));
                    }
                    setMessages(prev => {
                        const exists = prev.some(msg => msg.id === newMessage.id);
                        if (exists) return prev;
                        const updatedMessages = [newMessage, ...prev];
                        setGroupedConversations(groupMessagesBySender(updatedMessages));
                        return updatedMessages;
                    });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${profile.id}`,
                },
                (payload: any) => {
                    logger.debug('Message updated');
                    const updatedMessage = payload.new as ChatMessage;
                    setMessages(prev => {
                        const updated = prev.map(msg => 
                            msg.id === updatedMessage.id ? updatedMessage : msg
                        );
                        const grouped = groupMessagesBySender(updated);
                        setGroupedConversations(grouped);
                        return updated;
                    });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [profile]);


    const groupMessagesBySender = (allMessages: ChatMessage[]): GroupedConversation[] => {
        // Partner identity from any incoming message, as a fallback when
        // the profile lookup has no row: the latest message may be our
        // own, and messages has no receiver_name column.
        const incomingIdentity = new Map<string, { name: string; type: string }>();
        for (const message of allMessages) {
            if (message.sender_id !== profile?.id && !incomingIdentity.has(message.sender_id)) {
                incomingIdentity.set(message.sender_id, {
                    name: message.sender_name,
                    type: message.sender_type,
                });
            }
        }

        const visible = allMessages.filter(message => {
            const partnerId = message.sender_id === profile?.id ? message.receiver_id : message.sender_id;
            return isMessageVisibleAfterClear(message, clearCutoffsRef.current.get(partnerId) ?? null);
        });

        const grouped = visible.reduce((acc, message) => {
            const partnerId = message.sender_id === profile?.id ? message.receiver_id : message.sender_id;

            if (!acc[partnerId]) {
                const partnerProfile = partnerProfilesRef.current.get(partnerId);
                const fallback = incomingIdentity.get(partnerId);
                acc[partnerId] = {
                    sender_id: partnerId,
                    sender_name: partnerProfile?.name || fallback?.name || 'Calm Space member',
                    sender_type: (partnerProfile?.type || fallback?.type || 'STUDENT').toUpperCase(),
                    latest_message: message.message,
                    latest_timestamp: message.created_at,
                    message_count: 1,
                    is_read: message.is_read,
                    sender_profile_picture_index: partnerProfile?.pic ?? null,
                    unread_count: message.sender_id !== profile?.id && !message.is_read ? 1 : 0
                };
            } else {
                const currentTimestamp = new Date(message.created_at);
                const latestTimestamp = new Date(acc[partnerId].latest_timestamp);

                if (currentTimestamp > latestTimestamp) {
                    acc[partnerId].latest_message = message.message;
                    acc[partnerId].latest_timestamp = message.created_at;
                    acc[partnerId].is_read = message.is_read;
                }
                if (message.sender_id !== profile?.id && !message.is_read) {
                    acc[partnerId].unread_count = (acc[partnerId].unread_count ?? 0) + 1;
                }
                acc[partnerId].message_count += 1;
            }

            return acc;
        }, {} as Record<string, GroupedConversation>);

        return Object.values(grouped).sort((a, b) =>
            new Date(b.latest_timestamp).getTime() - new Date(a.latest_timestamp).getTime()
        );
    };

    // Local-hide cutoffs for this account (same pattern as student inbox).
    const loadClearCutoffs = async (ownerId: string): Promise<Map<string, number>> => {
        try {
            const keys = (await AsyncStorage.getAllKeys())
                .filter(key => key.startsWith(chatClearPrefix(ownerId)));
            if (keys.length === 0) return new Map();
            return parseChatClearCutoffs(ownerId, await AsyncStorage.multiGet(keys));
        } catch {
            return new Map();
        }
    };

    const loadMessages = async () => {
        try {
            if (!profile) return;

            const { data: messagesData, error } = await supabase
                .from('messages')
                .select('*')
                .or(`sender_id.eq.${profile.id},receiver_id.eq.${profile.id}`)
                .order('created_at', { ascending: false })
                .limit(1000);

            if (error || !messagesData) {
                logger.error('Error loading messages:', error);
                // Keep whatever is on screen; flag it so the empty state
                // shows a retry instead of a silent "No Messages".
                setLoadError(true);
                setSettledAccountId(profile.id);
                return;
            }

            clearCutoffsRef.current = await loadClearCutoffs(profile.id);

            // Resolve partner names/types from profiles: when the expert
            // sent last, the message row only carries the expert's name.
            const partnerIds = Array.from(new Set(messagesData.map(msg =>
                msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id)));
            const { data: profilesData, error: profilesError } =
                await fetchPublicProfilesByIds(partnerIds);
            if (profilesError) {
                logger.error('Error fetching partner profiles:', profilesError);
            } else {
                partnerProfilesRef.current = new Map(
                    profilesData.map(p => [p.id, { name: p.name, type: p.type, pic: p.profile_picture_index }]));
            }

            setLoadError(false);
            setSettledAccountId(profile.id);
            setMessages(messagesData);
            setGroupedConversations(groupMessagesBySender(messagesData));
        } catch (error) {
            logger.error('Error loading messages:', error);
            setLoadError(true);
            if (profile) setSettledAccountId(profile.id);
        }
    };

    const handleSearch = async (termOverride?: string) => {
        const term = (termOverride ?? searchText).trim();
        if (term.length < 2) return;
        const checked = validateText(term, {
            label: 'Search', maxLength: INPUT_LIMITS.userIdSearch,
        });
        if (!checked.ok) {
            Alert.alert('Invalid search', checked.error);
            return;
        }

        if (searchInFlight.current) return;
        searchInFlight.current = true;
        setIsSearching(true);
        try {
            logger.debug('Searching people');
            
            // Limited public columns only; search never matches email.
            const { data: searchResults, error } = await searchPublicProfiles(term);

            logger.debug('🔍 Search results:', searchResults?.length || 0);

            if (error) {
                logger.error('❌ Error searching users:', error);
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
                return;
            }

            if (searchResults && searchResults.length > 0) {
                // Convert search results to Student format
                const foundStudents: Student[] = searchResults
                    .filter(result => result.id !== profile?.id)
                    .map(result => ({
                        id: result.id,
                        name: result.name || 'Calm Space member',
                        type: result.type || undefined,
                        profile_picture_index: result.profile_picture_index,
                    }));

                logger.debug('✅ Found users:', foundStudents);
                setStudents(foundStudents);
                setFilteredStudents(foundStudents);

            } else {
                // No results found
                setStudents([]);
                setFilteredStudents([]);

            }
        } catch (error: any) {
            logger.error('❌ Error during search:', error);
            if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
                Alert.alert('Network Error', 'Unable to search. Please check your internet connection and try again.');
            } else {
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
            }
        } finally {
            searchInFlight.current = false;
            setIsSearching(false);
        }
    };

    const selectStudent = (student: Student) => {
        router.push({
            pathname: '/expert/expert-chat',
            params: { studentId: student.id }
        });
    };

    const senderTypeIcon = (type?: string | null) => {
        const t = (type ?? '').toUpperCase();
        if (t === 'EXPERT') return '🩺';
        if (t === 'PEER' || t === 'PEER_LISTENER') return '👥';
        return '💬';
    };

    // Student Messages jaisi hi row: photo, naam, role.
    const renderStudentItem = ({ item }: { item: Student; index: number }) => (
        <TouchableOpacity
            style={styles.messageItem}
            onPress={() => selectStudent(item)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${item.name}`}
        >
            <View style={styles.messageHeader}>
                <View style={styles.profileContainer}>
                    <ChatAvatar name={item.name} pictureIndex={item.profile_picture_index} size={50} />
                    <View style={styles.senderTypeIndicator}>
                        <Text style={styles.senderTypeIcon}>{senderTypeIcon(item.type)}</Text>
                    </View>
                </View>
                <View style={styles.messageContent}>
                    <View style={styles.messageTop}>
                        <Text style={styles.senderName} numberOfLines={1}>{item.name}</Text>
                    </View>
                    <Text style={styles.senderTypeLabel}>{peopleRoleLabel(item.type)}</Text>
                </View>
            </View>
        </TouchableOpacity>
    );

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

    const deleteConversation = async (senderId: string, senderName: string) => {
        Alert.alert('Hide Conversation',
            `Hide conversation with ${senderName} on this device? The other person keeps their messages.`,
            [{ text: 'Cancel', style: 'cancel' },
             { text: 'Hide', style: 'destructive', onPress: async () => {
                try {
                    if (!profile?.id) return;
                    const cutoff = Date.now();
                    await AsyncStorage.setItem(chatClearStorageKey(profile.id, senderId), String(cutoff));
                    clearCutoffsRef.current.set(senderId, cutoff);
                    setGroupedConversations(prev => prev.filter(c => c.sender_id !== senderId));
                    Alert.alert('Hidden', 'Conversation hidden on this device.');
                } catch { Alert.alert('Error', 'Could not hide the conversation.'); }
             }}]);
    };

    // Student Messages jaisi hi row: photo, naam + time, preview, role.
    const renderConversationItem = ({ item }: { item: GroupedConversation }) => (
        <TouchableOpacity
            style={styles.messageItem}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${item.sender_name}`}
            onPress={() => {
                router.push({
                    pathname: '/expert/expert-chat',
                    params: {
                        studentId: item.sender_id,
                        studentName: item.sender_name,
                        expertReg: profile?.registration_number,
                        expertName: profile?.name,
                        expertId: profile?.id
                    }
                });
            }}
        >
            <View style={styles.messageHeader}>
                <View style={styles.profileContainer}>
                    <ChatAvatar name={item.sender_name} pictureIndex={item.sender_profile_picture_index} size={50} />
                    <View style={styles.senderTypeIndicator}>
                        <Text style={styles.senderTypeIcon}>{senderTypeIcon(item.sender_type)}</Text>
                    </View>
                </View>
                <View style={styles.messageContent}>
                    <View style={styles.messageTop}>
                        <Text style={styles.senderName} numberOfLines={1}>{item.sender_name}</Text>
                        <Text style={styles.timestamp}>{formatTimestamp(item.latest_timestamp)}</Text>
                    </View>
                    <Text style={styles.lastMessage} numberOfLines={2}>{item.latest_message}</Text>
                    <Text style={styles.senderTypeLabel}>{peopleRoleLabel(item.sender_type)}</Text>
                </View>
                {(item.unread_count ?? 0) > 0 && <View style={styles.unreadIndicator} />}
                <TouchableOpacity
                    style={styles.deleteButton}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete conversation with ${item.sender_name}`}
                    onPress={() => deleteConversation(item.sender_id, item.sender_name)}
                    activeOpacity={0.7}
                >
                    <Ionicons name="trash-outline" size={20} color="#CA3838" />
                </TouchableOpacity>
            </View>
        </TouchableOpacity>
    );

    // One clean list like student Messages: search on top, chats below.
    // While searching, matching chats and new people share the same list.
    const searchTerm = searchText.trim().toLowerCase();
    const isSearchMode = searchTerm.length >= 2;
    const visibleConversations = isSearchMode
        ? groupedConversations.filter(c => c.sender_name.toLowerCase().includes(searchTerm))
        : groupedConversations;
    const conversationIds = new Set(groupedConversations.map(c => c.sender_id));
    type ConsultationRow =
        | { kind: 'chat'; key: string; conversation: GroupedConversation }
        | { kind: 'person'; key: string; student: Student; index: number };
    const rows: ConsultationRow[] = [
        ...visibleConversations.map(conversation => ({ kind: 'chat' as const, key: `chat-${conversation.sender_id}`, conversation })),
        ...(isSearchMode
            ? filteredStudents.filter(st => !conversationIds.has(st.id))
                .map((student, index) => ({ kind: 'person' as const, key: `person-${student.id}`, student, index }))
            : []),
    ];

    return (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            {/* Header */}
            <View style={styles.header}>
                <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
                <View style={styles.headerTitleContainer}>
                    <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Consultations</Text>
                    <Text style={styles.headerSubtitle} numberOfLines={1}>Private chats{profile?.name ? ` with ${profile.name}` : ''}</Text>
                </View>
                <View style={{ width: 40 }} />
            </View>

            {/* Search on top, one clean list below (student Messages style) */}
            <View style={styles.searchContainer}>
                <View style={styles.searchBox}>
                    <Ionicons name="search" size={20} color="#8A72D6" style={styles.searchIcon} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search people or conversations..."
                        placeholderTextColor="#8B7BB5"
                        value={searchText}
                        onChangeText={setSearchText}
                        maxLength={INPUT_LIMITS.userIdSearch}
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                        accessibilityLabel="Search people or conversations"
                    />
                    {searchText.length > 0 && (
                        <TouchableOpacity
                            onPress={() => { setSearchText(''); setStudents([]); setFilteredStudents([]); }}
                            accessibilityRole="button"
                            accessibilityLabel="Clear search"
                            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <Ionicons name="close-circle" size={20} color="#8B7BB5" />
                        </TouchableOpacity>
                    )}
                </View>
                {isSearching && <Text style={styles.clearSearchText}>Searching...</Text>}
            </View>

            <View style={styles.messagesArea}>
                {rows.length === 0 ? (
                    resolveChatBodyState({
                        messageCount: 0,
                        initialLoadDone: settledAccountId === session?.user.id,
                        loadFailed: loadError,
                    }) === 'skeleton' && !isSearchMode ? (
                        <ChatLoadingSkeleton variant="inbox" />
                    ) : (
                        <View style={styles.emptyContainer}>
                            {loadError && !isSearchMode ? (
                                <>
                                    <Ionicons name="cloud-offline-outline" size={56} color="#C3A6E8" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>Could not load chats</Text>
                                    <Text style={styles.emptyText}>Check your connection and try again.</Text>
                                    <TouchableOpacity
                                        style={[styles.searchButton, { marginTop: 16, marginLeft: 0 }]}
                                        onPress={() => void loadMessages()}
                                        accessibilityRole="button"
                                        accessibilityLabel="Retry loading conversations"
                                    >
                                        <Text style={styles.searchButtonText}>Retry</Text>
                                    </TouchableOpacity>
                                </>
                            ) : isSearchMode ? (
                                <>
                                    <Ionicons name="search-outline" size={56} color="#C3A6E8" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>No results</Text>
                                    <Text style={styles.emptyText}>No one found for &quot;{searchText.trim()}&quot;.</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="chatbubbles-outline" size={56} color="#C3A6E8" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>No chats yet</Text>
                                    <Text style={styles.emptyText}>Search above to start one.</Text>
                                </>
                            )}
                        </View>
                    )
                ) : (
                    <FlatList
                        data={rows}
                        renderItem={({ item }) => item.kind === 'chat'
                            ? renderConversationItem({ item: item.conversation })
                            : renderStudentItem({ item: item.student, index: item.index })}
                        keyExtractor={(item) => item.key}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        initialNumToRender={12}
                        maxToRenderPerBatch={10}
                        windowSize={9}
                        removeClippedSubviews
                        style={styles.messagesList}
                    />
                )}
            </View>

            <View style={styles.footer}>
                <Text style={styles.footerText}>
                    {searchText
                        ? `${rows.length} conversation${rows.length === 1 ? '' : 's'} found`
                        : `${groupedConversations.length} active conversation${groupedConversations.length === 1 ? '' : 's'}`}
                </Text>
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
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitleContainer: {
        flex: 1,
        alignItems: 'center',
    },
    headerSubtitle: {
        color: '#E2D5F0',
        fontSize: 16,
        textAlign: 'center',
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
    headerTitle: {
        color: '#FBF8FE',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
    },
    searchContainer: {
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#FBF8FE',
    },
    searchTypeContainer: {
        flexDirection: 'row',
        marginBottom: 10,
        backgroundColor: '#FBF8FE',
        borderRadius: 20,
        padding: 4,
    },
    searchTypeButton: {
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 16,
        alignItems: 'center',
    },
    activeSearchType: {
        backgroundColor: '#8A72D6',
    },
    searchTypeText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#5F4B8B',
    },
    activeSearchTypeText: {
        color: '#FBF8FE',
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
        marginRight: 10,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        fontSize: 16,
        color: '#35215E',
    },
    searchButton: {
        backgroundColor: '#8A72D6',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 20,
        marginLeft: 10,
    },
    searchButtonText: {
        color: '#FBF8FE',
        fontSize: 14,
        fontWeight: 'bold',
    },
    clearSearchButton: {
        alignSelf: 'center',
        marginTop: 2,
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 12,
    },
    clearSearchText: {
        color: '#8A72D6',
        fontSize: 14,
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
    profileContainer: {
        position: 'relative',
        marginRight: 15,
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
    lastMessage: {
        fontSize: 14,
        color: '#5F4B8B',
        lineHeight: 20,
    },
    unreadIndicator: {
        width: 8,
        height: 8,
        backgroundColor: '#D86B6B',
        borderRadius: 4,
        marginLeft: 10,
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
        color: '#8B7BB5',
        textAlign: 'center',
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
        alignItems: 'flex-start',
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
        color: '#8B7BB5',
    },
    messageText: {
        fontSize: 16,
        color: '#35215E',
        lineHeight: 22,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 40,
    },
    emptyIcon: {
        marginBottom: 16,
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
    inputContainer: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderTopWidth: 1,
        borderTopColor: '#E6DEF2',
        alignItems: 'flex-end',
    },
    messageInput: {
        flex: 1,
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
    studentItem: {
        backgroundColor: '#FBF8FE',
        borderBottomWidth: 1,
        borderBottomColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    studentInfo: {
        flex: 1,
    },
    studentName: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 4,
    },
    userTypeBadge: {
        fontSize: 12,
        fontWeight: 'normal',
        color: '#8A72D6',
        fontStyle: 'italic',
    },
    studentDetails: {
        fontSize: 14,
        color: '#5F4B8B',
        marginBottom: 2,
    },
    selectButton: {
        backgroundColor: '#8A72D6',
        color: '#FBF8FE',
        fontSize: 14,
        fontWeight: 'bold',
        paddingHorizontal: 15,
        paddingVertical: 8,
        borderRadius: 20,
        textAlign: 'center',
        overflow: 'hidden',
    },
    // New User Card Styles
    resultsContainer: {
        flex: 1,
        backgroundColor: '#FBF8FE',
    },
    resultsHeader: {
        backgroundColor: '#8A72D6',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    resultsCount: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#FBF8FE',
        marginBottom: 4,
    },
    userListContainer: {
        paddingHorizontal: 15,
        paddingVertical: 10,
    },
    userCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        marginBottom: 12,
        elevation: 2,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 6,
        borderWidth: 1,
        borderColor: '#E2D5F0',
        overflow: 'hidden',
    },
    userCardSeparator: {
        height: 4,
    },
    userCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 15,
        paddingTop: 15,
        paddingBottom: 10,
        backgroundColor: '#F6F0F9',
        borderBottomWidth: 1,
        borderBottomColor: '#E2D5F0',
    },
    userIconContainer: {
        width: 50,
        height: 50,
        borderRadius: 25,
        backgroundColor: '#8A72D6',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        elevation: 2,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
        shadowRadius: 2,
    },
    userIcon: {
        fontSize: 28,
    },
    userPhoto: { width: 50, height: 50, borderRadius: 25, marginRight: 12, borderWidth: 2, borderColor: '#C3A6E8' },
    userCardInfo: {
        flex: 1,
    },
    userName: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 6,
    },
    userTypeBadgeContainer: {
        alignSelf: 'flex-start',
    },
    userTypeBadgeNew: {
        fontSize: 11,
        fontWeight: 'bold',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
        overflow: 'hidden',
    },
    studentBadge: {
        backgroundColor: '#E2D5F0',
        color: '#7452C2',
    },
    peerBadge: {
        backgroundColor: '#C3A6E8',
        color: '#7452C2',
    },
    userCardBody: {
        paddingHorizontal: 15,
        paddingVertical: 12,
        backgroundColor: '#FBF8FE',
    },
    userDetailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
        paddingVertical: 4,
    },
    userDetailLabel: {
        fontSize: 13,
        fontWeight: '600',
        color: '#8A72D6',
        flexBasis: 110,
        flexShrink: 1,
    },
    userDetailValue: {
        fontSize: 13,
        color: '#5F4B8B',
        flex: 1,
        fontWeight: '500',
    },
    userCardFooter: {
        backgroundColor: '#F7F2FC',
        paddingHorizontal: 15,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: '#E2D5F0',
    },
    chatButtonContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#8A72D6',
        paddingVertical: 10,
        borderRadius: 8,
    },
    chatButtonText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: 'bold',
        marginLeft: 8,
    },
    emptySubtext: {
        fontSize: 14,
        color: '#8B7BB5',
        textAlign: 'center',
        marginTop: 10,
        fontStyle: 'italic',
    },
    searchHint: {
        fontSize: 13,
        color: '#5F4B8B',
        marginBottom: 4,
    },
    // Tab Styles
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        borderBottomWidth: 1,
        borderBottomColor: '#E6DEF2',
    },
    tabButton: {
        flex: 1,
        minHeight: 44,
        justifyContent: 'center',
        paddingVertical: 15,
        paddingHorizontal: 10,
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    activeTab: {
        borderBottomColor: '#8A72D6',
    },
    tabText: {
        fontSize: 14,
        fontWeight: 'bold',
        textAlign: 'center',
        color: '#8B7BB5',
    },
    activeTabText: {
        color: '#8A72D6',
    },
    // Message List Item Styles
    messageListItem: {
        flex: 1,
        minWidth: 0,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    messageListHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    messageInfo: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    messageSender: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 2,
    },
    messageTime: {
        fontSize: 12,
        color: '#8B7BB5',
    },
    messagePreview: {
        fontSize: 14,
        color: '#5F4B8B',
        lineHeight: 20,
    },
    messageId: {
        fontSize: 12,
        color: '#8B7BB5',
        fontStyle: 'italic',
    },
    conversationItemWrapper: {
        flexDirection: 'row',
        alignItems: 'stretch',
        backgroundColor: '#FFFFFF',
        borderWidth: 1,
        borderColor: '#E2D5F0',
        borderRadius: 16,
        marginBottom: 12,
        overflow: 'hidden',
    },
    deleteButton: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'center',
        marginLeft: 4,
    },
});