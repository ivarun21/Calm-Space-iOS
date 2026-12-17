import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius } from '@/constants/Colors';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import Toast from 'react-native-toast-message';
import { useInsertNotification, useNotificationsByExpertId } from '@/api/Notifications';
import { ensureAutoSlots } from '@/lib/autoSchedule';
import { AnnouncementManager } from '@/components/expert/AnnouncementManager';
import { BlurTargetView } from 'expo-blur';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { AnimatedBackground } from '@/components/AnimatedBackground';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { useCommunity } from '@/hooks/useCommunity';
import { ExpertMoodTab } from '@/components/expert/ExpertMoodTab';
import { ExpertCommunityTab } from '@/components/expert/ExpertCommunityTab';
import { AuthorProfilePopup } from '@/components/expert/AuthorProfilePopup';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { NotificationSender } from '@/components/expert/NotificationSender';
import type { AnnouncementForm } from '@/components/expert/NotificationSender';
import { PostModal } from '@/components/admin/modals/PostModal';
import { CommentsModal } from '@/components/admin/modals/CommentsModal';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import {
  friendlyCommunityMediaError,
  pickCommunityMedia,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import type { CommunityPost, PostComment } from '@/types/Community';
import { Alert } from '@/lib/appAlert';
import SmoothFadeIn from '@/components/SmoothFadeIn';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertHome() {
  const blurTargetRef = useRef<View>(null);
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'home' | 'mood' | 'community'>('home');
  const tabParam = useLocalSearchParams<{ tab?: string }>().tab;
  // SOS/Settings ke tab bar se aane par wahi tab khule.
  useEffect(() => {
    if (tabParam === 'home' || tabParam === 'mood' || tabParam === 'community') setActiveTab(tabParam);
  }, [tabParam]);
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [sendingNotification, setSendingNotification] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const notificationInFlight = useRef(false);

  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { data: profile } = useProfile(session?.user.id);

  // Expert slots for the next 30 days appear automatically.
  useEffect(() => { void ensureAutoSlots(profile); }, [profile]);
  const { mutateAsync: insertNotification } = useInsertNotification();
  const { data: announcements = [] } = useNotificationsByExpertId(session?.user.id);

  const { 
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry, dismissMoodPrompt
  } = useMoodTracking(session?.user.id, 'EXPERT');

  const {
    posts, loadingPosts, fetchNextPage, hasNextPage, deletePost, createPost,
    fetchComments, addComment, deleteOwnComment,
  } = useCommunity(profile?.registration_number?.toString());
  const { block } = useBlockedUsers(session?.user.id ?? null);

  // Community add-post / comments (existing modals reused).
  const [postModalVisible, setPostModalVisible] = useState(false);
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<CommunityMediaSelection | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const commentsRequest = useRef(0);

  // Never keep another account's drafts/comments on screen.
  useEffect(() => {
    commentsRequest.current++;
    setPostModalVisible(false);
    setCommentsModalVisible(false);
    setSelectedPost(null);
    setComments([]);
    setNewComment('');
    setAuthorPost(null);
    setAuthorDetails(null);
    setPostText('');
    setSelectedMedia(null);
  }, [session?.user.id]);

  const handlePickMedia = async () => {
    try {
      const media = await pickCommunityMedia();
      if (media) setSelectedMedia(media);
    } catch (error) {
      Alert.alert('Media not added', friendlyCommunityMediaError(error));
    }
  };

  const handleCreatePost = async () => {
    if (isPosting) return;
    // Close the composer at once: the post already shows in the feed
    // (optimistic) and no waiting box shakes on screen while it saves.
    const draftText = postText;
    const draftMedia = selectedMedia;
    setPostModalVisible(false);
    Keyboard.dismiss();
    setIsPosting(true);
    setPostText('');
    setSelectedMedia(null);
    try {
      const ok = await createPost(draftText, draftMedia, {
        name: profile?.name || undefined,
        username: profile?.username || undefined,
        profilePic: profile?.profile_picture_index ?? 0,
        type: profile?.type || 'EXPERT',
      });
      if (!ok) {
        setPostText(draftText);
        setSelectedMedia(draftMedia);
        setPostModalVisible(true);
      }
    } finally {
      setIsPosting(false);
    }
  };

  const loadComments = async (postId: string) => {
    const request = ++commentsRequest.current;
    const next = await fetchComments(postId);
    if (commentsRequest.current !== request) return;
    if (next === null) {
      Alert.alert('Comments unavailable', 'Please try again.');
      return;
    }
    setComments(next);
  };

  const handleOpenComments = (post: CommunityPost) => {
    setSelectedPost(post);
    setComments([]);
    setNewComment('');
    setCommentsModalVisible(true);
    void loadComments(post.id);
  };

  const handleAddComment = async () => {
    if (!selectedPost) return;
    const draft = newComment;
    if (await addComment(selectedPost.id, draft)) {
      setNewComment(current => current === draft ? '' : current);
      void loadComments(selectedPost.id);
    }
  };

  const handleDeleteComment = (commentId: string) => {
    if (!selectedPost) return;
    Alert.alert('Delete Comment', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          if (await deleteOwnComment(commentId) && selectedPost) {
            void loadComments(selectedPost.id);
          }
        },
      },
    ]);
  };

  const [menuPost, setMenuPost] = useState<CommunityPost | null>(null);
  const handleOpenPostMenu = (post: CommunityPost) => {
    if (!session?.user.id) return;
    setMenuPost(post);
  };

  // Expert community author popup + direct message (expert panel only).
  const [authorPost, setAuthorPost] = useState<CommunityPost | null>(null);
  const [authorDetails, setAuthorDetails] = useState<AuthorDetails | null>(null);
  const [authorLoading, setAuthorLoading] = useState(false);
  const authorRequest = useRef(0);
  const handleOpenAuthor = (post: CommunityPost) => {
    if (!session?.user.id || !post.author_id) return;
    const request = ++authorRequest.current;
    setAuthorPost(post);
    setAuthorDetails(null);
    setAuthorLoading(true);
    void fetchAuthorDetails(post.author_id).then(details => {
      if (authorRequest.current !== request) return;
      setAuthorDetails(details);
      setAuthorLoading(false);
    });
  };
  const closeAuthor = () => {
    authorRequest.current++;
    setAuthorPost(null);
    setAuthorDetails(null);
    setAuthorLoading(false);
  };
  const messageAuthor = (authorId: string) => {
    if (!authorId || authorId === session?.user.id) return;
    closeAuthor();
    router.push({ pathname: '/expert/expert-chat', params: { studentId: authorId } });
  };

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => {
        router.push({
          pathname: '/expert/expert-chat',
          params: { studentId: senderId },
        });
      },
      onMoodTap: () => {
        void (async () => {
          if (await checkForMoodPrompt()) setMoodModalVisible(true);
        })();
      },
    });

  useEffect(() => {
    const init = async () => {
      if (await checkForMoodPrompt()) setMoodModalVisible(true);
    };
    void init();
  }, [checkForMoodPrompt]);

  const handleSelectMood = async (mood: string, note?: string) => saveMood(mood, note ?? '');

  const handleSendNotification = async (formData: AnnouncementForm): Promise<boolean> => {
    if (notificationInFlight.current) return false;
    if (!session?.user.id || profile?.id !== session.user.id || profile.type !== 'EXPERT') {
      Toast.show({ type: 'error', text1: 'Sign in as an expert to save an announcement' });
      return false;
    }

    notificationInFlight.current = true;
    setSendingNotification(true);
    try {
      await insertNotification({
        sender_id: session.user.id,
        sender_name: profile.name,
        sender_type: 'EXPERT',
        receiver_type: formData.receiver_type,
        title: formData.title,
        message: formData.message,
        priority: formData.priority,
        is_read: false,
        created_at: new Date().toISOString(),
      });
      // A saved database row does not imply push delivery to every recipient.
      Toast.show({ type: 'success', text1: 'Announcement saved' });
      return true;
    } catch {
      Toast.show({ type: 'error', text1: 'Could not save announcement', text2: 'Your draft has been kept.' });
      return false;
    } finally {
      notificationInFlight.current = false;
      setSendingNotification(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {activeTab === 'home' && <AnimatedBackground />}

      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        <SmoothFadeIn key={activeTab} style={{ width: '100%' }}>
        {activeTab === 'home' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: HEADER_TOP_PADDING, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
            <View style={{ alignItems: 'center', marginBottom: 20 }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', color: Colors.primary, maxWidth: '100%', paddingHorizontal: 56 }} numberOfLines={1} adjustsFontSizeToFit>Expert Dashboard</Text>
              <Text style={{ fontSize: 16, color: Colors.textSecondary, maxWidth: '100%' }} numberOfLines={1}>Welcome, {profile?.name}</Text>
              <TouchableOpacity
                onPress={() => setAnnouncementsOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={announcements.length ? `Announcements, ${announcements.length}` : 'Announcements'}
                style={{ position: 'absolute', right: 0, top: 0, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: Colors.accentLight }}
              >
                <Ionicons name="notifications-outline" size={24} color={Colors.primary} />
                {announcements.length > 0 && (
                  <View style={{ position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D64545' }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>{announcements.length > 99 ? '99+' : announcements.length}</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            <NotificationSender onSend={handleSendNotification} isSending={sendingNotification} />

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
              <ActionButton icon="people" label="My Clients" onPress={() => router.push('/expert/expert-client')} />
              <ActionButton icon="chatbubbles" label="Consultations" badge={unreadMessages} onPress={() => router.push(`/expert/consultation`)} />
              <ActionButton icon="calendar" label="Schedule" onPress={() => router.push("/expert/schedule")} />
              <ActionButton icon="book" label="Support" onPress={() => router.push(`/expert/support`)} />
            </View>
          </ScrollView>
        )}

        {activeTab === 'mood' && (
          <ExpertMoodTab moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
        )}

        {activeTab === 'community' && (
          <ExpertCommunityTab
            posts={posts}
            loadingPosts={loadingPosts}
            currentUserId={session?.user.id ?? null}
            onAddPost={() => setPostModalVisible(true)}
            onDeletePost={(post) => { void deletePost(post.id); }}
            onOpenComments={handleOpenComments}
            onOpenPostMenu={handleOpenPostMenu}
            onOpenAuthor={handleOpenAuthor}
            onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
          />
        )}
        </SmoothFadeIn>
      </BlurTargetView>

      <TabBar activeTab={activeTab} setActiveTab={setActiveTab} blurTarget={blurTargetRef} />

      <MoodCheckInModal
        visible={moodModalVisible}
        onClose={() => setMoodModalVisible(false)}
        onSkip={() => { void dismissMoodPrompt(); }}
        onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Expert'}
        currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress}
        missedPromptsQueue={missedPromptsQueue}
        onUndoMood={deleteMoodEntry}
        onUpdateMoodNote={updateMoodEntry}
      />

      <PostModal
        visible={postModalVisible}
        postText={postText}
        selectedMedia={selectedMedia}
        isPosting={isPosting}
        onClose={() => setPostModalVisible(false)}
        onPostTextChange={setPostText}
        onPickMedia={() => { void handlePickMedia(); }}
        onRemoveMedia={() => setSelectedMedia(null)}
        onSubmit={() => { void handleCreatePost(); }}
      />

      <CommentsModal
        visible={commentsModalVisible}
        post={selectedPost}
        comments={comments}
        newComment={newComment}
        currentUserId={session?.user.id ?? null}
        anonymous
        onClose={() => {
          commentsRequest.current++;
          setCommentsModalVisible(false);
          setSelectedPost(null);
          setComments([]);
          setNewComment('');
        }}
        onNewCommentChange={setNewComment}
        onAddComment={() => { void handleAddComment(); }}
        onDeleteComment={handleDeleteComment}
      />

      <PostMenuSheet
        visible={menuPost !== null}
        onClose={() => setMenuPost(null)}
        actions={menuPost && session?.user.id ? [
          ...(menuPost.author_id !== session.user.id ? [{
            key: 'message', label: 'Message', icon: 'chatbubble-outline' as const,
            onPress: () => messageAuthor(menuPost.author_id),
          }] : []),
          {
            key: 'report', label: 'Report post', icon: 'flag-outline',
            onPress: () => promptReport({
              reporterId: session.user.id, targetType: 'post', targetId: menuPost.id,
              reportedUserId: menuPost.author_id,
            }),
          },
          {
            key: 'block', label: 'Block author', icon: 'ban-outline', destructive: true,
            onPress: () => promptBlock('this user', () => {
              void block(menuPost.author_id);
            }),
          },
        ] : []}
      />
      <Modal visible={announcementsOpen} animationType="slide" transparent onRequestClose={() => setAnnouncementsOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(60,40,90,0.35)', justifyContent: 'flex-end' }}
          onPress={() => setAnnouncementsOpen(false)}
          accessibilityLabel="Close announcements"
        >
          <Pressable
            onPress={() => {}}
            style={{ backgroundColor: Colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%', width: '100%', maxWidth: 640, alignSelf: 'center' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 18, fontWeight: 'bold', color: Colors.primary }}>Announcements</Text>
              <TouchableOpacity
                onPress={() => setAnnouncementsOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close announcements"
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="close" size={26} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <AnnouncementManager expertId={session?.user.id} inSheet />
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <AuthorProfilePopup
        visible={authorPost !== null}
        fallbackName={authorPost?.author_name ?? ''}
        fallbackType={authorPost?.author_type ?? ''}
        fallbackPic={authorPost?.author_profile_pic ?? 0}
        details={authorDetails}
        loading={authorLoading}
        onClose={closeAuthor}
        onMessage={() => { if (authorPost) messageAuthor(authorPost.author_id); }}
      />

      <ReportReasonHost />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={() => { void confirmRationale(); }}
        onCancel={cancelRationale}
        title="Notifications"
        description="Calm Space sends notifications only for session reminders, new messages and mood check-ins. You can turn them off anytime in your phone settings."
        iconName="notifications"
        buttonText="Enable"
      />
    </View>
  );
}

const ActionButton = ({ icon, label, onPress, badge }: any) => (
  <TouchableOpacity
    style={{ width: 148, maxWidth: '43%', minHeight: 128, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 30, justifyContent: 'center', alignItems: 'center', margin: 8, paddingHorizontal: 8, paddingVertical: 14, borderWidth: 1, borderColor: Colors.accentLight, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 12, elevation: 4 }}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={badge ? `${label}, ${badge} unread messages` : label}
  >
    <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: Colors.accentLight, alignItems: 'center', justifyContent: 'center', marginBottom: 8, position: 'relative' }}>
      <Ionicons name={icon} size={34} color={Colors.primary} />
      <UnreadBadge count={badge ?? 0} />
    </View>
    <Text style={{ color: Colors.text, fontSize: 14, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </TouchableOpacity>
);

const TabBar = ({ activeTab, setActiveTab, blurTarget }: any) => {
  const router = useRouter();
  return (
    <GlassTabBar
      blurTarget={blurTarget}
      items={[
        { key: 'home', label: 'Home', icon: 'home', active: activeTab === 'home', onPress: () => setActiveTab('home') },
        { key: 'mood', label: 'Mood', icon: 'happy', active: activeTab === 'mood', onPress: () => setActiveTab('mood') },
        { key: 'community', label: 'Community', icon: 'people', active: activeTab === 'community', onPress: () => setActiveTab('community') },
        { key: 'settings', label: 'Settings', icon: 'settings', active: false, onPress: () => router.push('/expert/expert-setting') },
      ]}
    />
  );
};
