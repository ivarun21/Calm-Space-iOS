import AsyncStorage from '@react-native-async-storage/async-storage';
import { signOutCurrentSession } from '@/lib/sessionLogout';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, StyleSheet, ActivityIndicator, StatusBar, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '@/lib/supabase';
import { Colors } from '@/constants/Colors';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount, verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { ContentReports } from '@/components/admin/ContentReports';
import { AppVersionSettingsSection } from '@/components/admin/AppVersionSettingsSection';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { profilePics } from '@/constants/ProfilePhotos';
import { AuthorProfilePopup } from '@/components/expert/AuthorProfilePopup';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { uniqueChannelName } from '@/lib/realtimeChannel';



// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function AdminSetting() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const adminId = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile)
    ? session!.user.id : null;
  const currentAdminId = useRef<string | null>(adminId);
  currentAdminId.current = adminId;
  const [helpMessages, setHelpMessages] = useState<{ id: string; message: string; sender_id?: string | null; sender_type?: string; sender_name?: string | null; sender_email?: string | null; sender_registration_number?: number | null; created_at: string }[]>([]);
  const [senderPics, setSenderPics] = useState<Record<string, number>>({});
  const [helpSender, setHelpSender] = useState<{ id: string; name: string; type: string; pic: number } | null>(null);
  const [helpSenderDetails, setHelpSenderDetails] = useState<AuthorDetails | null>(null);
  const [helpSenderLoading, setHelpSenderLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const { blockedIds, toggleBlock } = useAdminBlockToggle(adminId);
  const [refreshing, setRefreshing] = useState(false);

  const fetchHelpMessages = useCallback(async (isRefresh = false) => {
    const viewerId = adminId;
    if (!viewerId || currentAdminId.current !== viewerId) {
      setHelpMessages([]);
      return;
    }
    const cached = peekScreenCache<typeof helpMessages>(viewerId, 'admin-help');
    if (cached) {
      setHelpMessages(cached);
      setIsLoading(false);
    } else if (!isRefresh) {
      setIsLoading(true);
    }
    try {
      if (!await verifyActiveAdminAccount(viewerId)) {
        if (currentAdminId.current === viewerId) setHelpMessages([]);
        return;
      }
      let { data, error } = await supabase
        .from('help')
        .select('id, message, sender_id, sender_type, sender_name, sender_email, sender_registration_number, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error && (error.code === 'PGRST204' || error.code === '42703')) {
        // Contact columns not live yet: purane columns se padho.
        ({ data, error } = await supabase
          .from('help')
          .select('id, message, sender_id, sender_type, sender_name, created_at')
          .order('created_at', { ascending: false })
          .limit(100) as typeof data extends never ? never : { data: typeof data; error: typeof error });
      }
      if (error) throw new Error('Help messages are unavailable');
      if (currentAdminId.current !== viewerId) return;
      setHelpMessages(data || []);
      saveScreenCache(viewerId, 'admin-help', data || []);
      // Sender photos for the help cards; tapping one opens details.
      const senderIds = [...new Set((data || [])
        .map(row => row.sender_id).filter((id): id is string => Boolean(id)))];
      if (senderIds.length > 0) {
        const { data: picRows } = await supabase
          .from('profiles')
          .select('id, profile_picture_index')
          .in('id', senderIds);
        if (currentAdminId.current === viewerId && picRows) {
          setSenderPics(Object.fromEntries(picRows.map(row => [
            row.id, row.profile_picture_index ?? 0,
          ])));
        }
      }
    } catch {
      if (currentAdminId.current === viewerId && !cached) {
        setHelpMessages([]);
        Alert.alert('Help messages unavailable', 'Check your connection or admin permissions and try again.');
      }
    } finally {
      if (currentAdminId.current === viewerId) {
        setIsLoading(false);
        setRefreshing(false);
      }
    }
  }, [adminId]);

  useEffect(() => {
    setHelpMessages([]);
    setHelpSender(null);
    setHelpSenderDetails(null);
    if (!adminId) {
      setIsLoading(false);
      setRefreshing(false);
      return;
    }

    void fetchHelpMessages();
    const channel = supabase
      .channel(uniqueChannelName('admin_help_messages_' + adminId))
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'help',
      }, () => { void fetchHelpMessages(true); })
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [adminId, fetchHelpMessages]);

  const onRefresh = () => {
    if (!adminId || refreshing) return;
    setRefreshing(true);
    void fetchHelpMessages(true);
  };

  const [deletingHelpId, setDeletingHelpId] = useState<string | null>(null);
  const handleDeleteHelpMessage = (messageId: string) => {
    if (!adminId || deletingHelpId) return;
    Alert.alert('Delete help message?', 'This message will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          setDeletingHelpId(messageId);
          try {
            if (!await verifyActiveAdminAccount(adminId)) return;
            const { data, error } = await supabase
              .from('help')
              .delete()
              .eq('id', messageId)
              .select('id')
              .maybeSingle();
            if (error || String(data?.id) !== String(messageId)) {
              Alert.alert('Delete failed', 'The message could not be deleted. Please try again.');
              return;
            }
            setHelpMessages(previous => {
              const next = previous.filter(message => String(message.id) !== String(messageId));
              saveScreenCache(adminId, 'admin-help', next);
              return next;
            });
          } catch {
            Alert.alert('Delete failed', 'The message could not be deleted. Please try again.');
          } finally {
            setDeletingHelpId(null);
          }
        },
      },
    ]);
  };

  // Tap a help sender's photo: full details popup + direct message.
  const openHelpSender = (messageObj: (typeof helpMessages)[number]) => {
    if (!messageObj.sender_id) return;
    const sender = {
      id: messageObj.sender_id,
      name: messageObj.sender_name || 'User',
      type: messageObj.sender_type || 'STUDENT',
      pic: senderPics[messageObj.sender_id] ?? 0,
    };
    setHelpSender(sender);
    setHelpSenderDetails(null);
    setHelpSenderLoading(true);
    void fetchAuthorDetails(sender.id).then(details => {
      setHelpSenderDetails(details);
      setHelpSenderLoading(false);
    });
  };

  const messageHelpSender = () => {
    if (!helpSender) return;
    const sender = helpSender;
    setHelpSender(null);
    router.push({
      pathname: '/admin/chat',
      params: {
        participantId: sender.id,
        participantName: helpSenderDetails?.name || sender.name,
        participantType: helpSenderDetails?.type || sender.type,
        participantPictureIndex: helpSenderDetails?.profile_picture_index ?? sender.pic,
      },
    } as never);
  };

  const handleLogout = async () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              const status = await signOutCurrentSession();
              try {
                await AsyncStorage.removeItem('adminUser');
              } catch {
                // Authentication already signed out. Local legacy cache cleanup
                // failure should not be misreported as a failed logout.
              }
              router.replace('/');
              if (!status.pushTokenRemoved || !status.localNotificationsCleared) {
                Alert.alert('Logout complete', 'Notification cleanup could not be fully confirmed.');
              }
            } catch {
              // Keep the current screen rather than treating an error as logout.
              Alert.alert('Error', 'Logout could not be completed. Please try again.');
            }
          }
        }
      ]
    );
  };

  const getSenderIcon = (senderType?: string) => {
    switch (senderType?.toUpperCase()) {
      case 'STUDENT':
        return 'school-outline';
      case 'EXPERT':
        return 'medical-outline';
      case 'PEER':
        return 'people-outline';
      default:
        return 'person-outline';
    }
  };

  const getSenderColor = (senderType?: string) => {
    switch (senderType?.toUpperCase()) {
      case 'STUDENT':
        return '#8A72D6';
      case 'EXPERT':
        return '#D35959';
      case 'PEER':
        return '#50C878';
      default:
        return '#B659AD';
    }
  };

  if (!adminId) {
    return (
      <View style={[styles.container, { justifyContent: 'center', padding: 24 }]}>
        <Text style={{ textAlign: 'center', color: '#35215E' }}>
          {session?.user.id && checkingAdmin ? 'Checking admin access...' : 'Admin access required.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      {/* Header with Gradient */}
      <LinearGradient
        colors={[Colors.primary, Colors.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <View style={{ width: 44 }} />
          
          <View style={styles.headerTitleContainer}>
            <Ionicons name="settings-outline" size={28} color="white" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Settings</Text>
          </View>
          
          <View style={{ width: 44 }} />
        </View>
      </LinearGradient>

      <ScrollView 
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} progressBackgroundColor="#FFFFFF" />
        }
      >
        {/* Quick Actions Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} numberOfLines={1}>Quick Actions</Text>
          
          <View style={styles.actionGrid}>
            <TouchableOpacity
              style={[styles.actionCard, { backgroundColor: '#7452C2' }]}
              onPress={() => router.push('/admin/location')}
              activeOpacity={0.8}
            >
              <View style={styles.actionIconContainer}>
                <Ionicons name="location" size={32} color="white" />
              </View>
              <Text style={styles.actionTitle} numberOfLines={2}>Manage Location</Text>
              <Text style={styles.actionSubtitle} numberOfLines={2}>View & update locations</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionCard, { backgroundColor: '#8A72D6' }, refreshing && { opacity: 0.6 }]}
              onPress={onRefresh}
              activeOpacity={0.8}
              disabled={refreshing}
              accessibilityState={{ disabled: refreshing, busy: refreshing }}
            >
              <View style={styles.actionIconContainer}>
                <Ionicons name="refresh" size={32} color="white" />
              </View>
              <Text style={styles.actionTitle} numberOfLines={2}>{refreshing ? 'Refreshing...' : 'Refresh'}</Text>
              <Text style={styles.actionSubtitle} numberOfLines={2}>Update help messages</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Help Messages Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="chatbubbles-outline" size={24} color={Colors.primary} />
              <Text style={styles.sectionTitle} numberOfLines={1}>Help Messages</Text>
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{helpMessages.length}</Text>
            </View>
          </View>

          {isLoading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={Colors.primary} />
              <Text style={styles.loadingText}>Loading messages...</Text>
            </View>
          ) : helpMessages.length > 0 ? (
            <View style={styles.messageList}>
              {helpMessages.map((messageObj, index) => (
                <View key={`message-${messageObj.id}-${index}`} style={styles.messageCard}>
                  <View style={styles.messageHeader}>
                    <View style={styles.senderInfo}>
                      {messageObj.sender_id ? (
                        <TouchableOpacity
                          onPress={() => openHelpSender(messageObj)}
                          accessibilityRole="button"
                          accessibilityLabel={`View details of ${messageObj.sender_name || 'help sender'}`}
                          style={styles.senderPicTouch}
                        >
                          <Image
                            source={profilePics[senderPics[messageObj.sender_id] ?? 0] ?? profilePics[0]}
                            style={styles.senderPic}
                            accessible={false}
                          />
                        </TouchableOpacity>
                      ) : (
                        <View
                          style={[
                            styles.senderIconContainer,
                            { backgroundColor: getSenderColor(messageObj.sender_type) + '20' }
                          ]}
                        >
                          <Ionicons
                            name={getSenderIcon(messageObj.sender_type) as any}
                            size={20}
                            color={getSenderColor(messageObj.sender_type)}
                          />
                        </View>
                      )}
                      <TouchableOpacity
                        onPress={() => openHelpSender(messageObj)}
                        disabled={!messageObj.sender_id}
                        accessibilityRole="button"
                        accessibilityLabel={`View details of ${messageObj.sender_name || 'help sender'}`}
                        style={{ flexShrink: 1, minHeight: 44, justifyContent: 'center' }}
                      >
                        <Text style={[styles.senderType, { color: getSenderColor(messageObj.sender_type) }]} numberOfLines={1}>
                          {messageObj.sender_name
                            ? `${messageObj.sender_name} (${messageObj.sender_type || 'User'})`
                            : messageObj.sender_type || 'Anonymous'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.timestamp}>{formatDateTime(messageObj.created_at)}</Text>
                  </View>
                  {(messageObj.sender_email || messageObj.sender_registration_number) ? (
                    <Text style={styles.senderContact} numberOfLines={2}>
                      {[messageObj.sender_email,
                        messageObj.sender_registration_number
                          ? `Reg. No. ${messageObj.sender_registration_number}` : null,
                      ].filter(Boolean).join('  •  ')}
                    </Text>
                  ) : null}
                  
                  <Text style={styles.messageText}>{messageObj.message}</Text>

                  <TouchableOpacity
                    onPress={() => handleDeleteHelpMessage(messageObj.id)}
                    disabled={deletingHelpId === messageObj.id}
                    accessibilityRole="button"
                    accessibilityLabel="Delete this help message"
                    style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
                  >
                    <Text style={{ color: '#C94F6D', fontWeight: 'bold' }}>
                      {deletingHelpId === messageObj.id ? 'Deleting...' : 'Delete'}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.messageDivider} />
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="chatbubbles-outline" size={64} color="#C3A6E8" />
              <Text style={styles.emptyTitle}>No Help Messages</Text>
              <Text style={styles.emptySubtitle}>Messages from users will appear here</Text>
            </View>
          )}
        </View>

        <View style={styles.section}>
          <ContentReports />
        </View>

        <View style={styles.section}>
          <AppVersionSettingsSection />
        </View>

        {/* Account Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle} numberOfLines={1}>Account</Text>
          <Text style={{ color: Colors.text, fontWeight: '600', marginBottom: 4 }}>Bio</Text>
          <Text style={{ color: Colors.text, marginBottom: 12 }}>
            {adminProfile?.id === adminId ? (adminProfile?.bio?.trim() || 'No bio yet') : 'No bio yet'}
          </Text>
          <AccountSettingsSection
            profile={adminProfile?.id === adminId ? adminProfile : null}
            userId={adminId} />
          <MfaSettingsSection />
          <PasskeySettingsSection />
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={()=> {router.push('/admin/change-password')}}
            activeOpacity={0.8}
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="log-out-outline" size={24} color="#E08A8A" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={styles.logoutText} numberOfLines={1}>Change Password</Text>
                <Text style={styles.logoutSubtext} numberOfLines={2}>Change your account password</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#8B7BB5" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.logoutButton}
            onPress={handleLogout}
            activeOpacity={0.8}
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="log-out-outline" size={24} color="#E08A8A" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={styles.logoutText} numberOfLines={1}>Logout</Text>
                <Text style={styles.logoutSubtext} numberOfLines={2}>Sign out of your account</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#8B7BB5" />
            </View>
          </TouchableOpacity>
        </View>

        <View style={{ height: GLASS_TAB_BAR_SPACE }} />
      </ScrollView>

      <AuthorProfilePopup
        visible={Boolean(helpSender)}
        fallbackName={helpSender?.name || 'User'}
        fallbackType={helpSender?.type || 'STUDENT'}
        fallbackPic={helpSender?.pic ?? 0}
        details={helpSenderDetails}
        loading={helpSenderLoading}
        onClose={() => setHelpSender(null)}
        onMessage={messageHelpSender}
        blocked={helpSender ? blockedIds.has(helpSender.id) : false}
        onToggleBlock={helpSender && helpSender.id !== adminId
          ? () => toggleBlock(helpSender.id, helpSenderDetails?.name || helpSender.name)
          : undefined}
      />
      <PanelTabBar panel="admin" active="settings" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBF8FE',
  },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
  },
  content: {
    flex: 1,
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sectionTitleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: Colors.text,
  },
  badge: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  actionCard: {
    flex: 1,
    minWidth: 140,
    minHeight: 44,
    borderRadius: 20,
    padding: 20,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
  },
  actionIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  actionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  actionSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#5F4B8B',
  },
  messageList: {
    gap: 12,
  },
  messageCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  senderInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  senderIconContainer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderPicTouch: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderPic: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  senderType: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
    color: '#8B7BB5',
    marginLeft: 8,
  },
  senderContact: {
    fontSize: 13,
    color: '#5F4B8B',
    marginBottom: 8,
  },
  messageText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 22,
  },
  messageDivider: {
    height: 1,
    backgroundColor: '#FBF8FE',
    marginTop: 12,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#8B7BB5',
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#C3A6E8',
    marginTop: 8,
  },
  logoutButton: {
    minHeight: 44,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    marginBottom: 16,
  },
  logoutContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  logoutIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F7F2FC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  logoutTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  logoutText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 2,
  },
  logoutSubtext: {
    fontSize: 13,
    color: '#8B7BB5',
  },
});
