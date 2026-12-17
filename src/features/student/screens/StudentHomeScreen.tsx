import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, StatusBar, useWindowDimensions } from 'react-native';
import { Colors, Radius } from '@/constants/Colors';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import PeerScreen from './PeerScreen';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { AnimatedBackground } from '@/components/AnimatedBackground';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { ToolkitModal } from '@/components/student/ToolkitModal';
import { AnnouncementsCard } from '@/components/student/AnnouncementsCard';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { profilePics } from '@/constants/ProfilePhotos';
import { BlurTargetView } from 'expo-blur';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import SmoothFadeIn from '@/components/SmoothFadeIn';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(40, (StatusBar.currentHeight ?? 0) + 20);

// Base tabs for all users
const BASE_TABS: { key: string; label: string; icon: string }[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'mood', label: 'Mood', icon: 'happy' },
  { key: 'sos', label: 'SOS', icon: 'alert-circle' },
  { key: 'setting', label: 'Settings', icon: 'settings' },
];

const PEER_TAB = { key: 'peer', label: 'Peer', icon: 'people' };

function getGreeting(userName?: string) {
  const now = new Date();
  let hour = now.getHours();
  let greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 21 ? 'Good evening' : 'Good night';
  return userName ? `${greeting}, ${userName}!` : greeting;
}

export default function StudentHome() {
  const blurTargetRef = useRef<View>(null);
  const { width: windowWidth } = useWindowDimensions();
  const narrowPhone = windowWidth < 380;
  const params = useLocalSearchParams<{ registration: string; tab?: string }>();
  const [activeTab, setActiveTab] = useState('home');
  // SOS/Settings ke tab bar se aane par wahi tab khule.
  React.useEffect(() => {
    if (params.tab && ['home', 'mood', 'peer'].includes(params.tab)) setActiveTab(params.tab);
  }, [params.tab]);
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [showToolkitPage, setShowToolkitPage] = useState(false);

  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { data: profile } = useProfile(session?.user.id);
  const {
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry, dismissMoodPrompt
  } = useMoodTracking(session?.user.id, profile?.type);

  const router = useRouter();

  const TABS = React.useMemo(() => {
    const tabs = [...BASE_TABS];
    if (profile?.type === "PEER") tabs.splice(2, 0, PEER_TAB);
    return tabs;
  }, [profile?.type]);

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => {
        router.push({
          pathname: '/student/chat',
          params: { participantId: senderId },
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
      const shouldShow = await checkForMoodPrompt();
      if (shouldShow) setMoodModalVisible(true);
    };
    void init();
  }, [checkForMoodPrompt]);

  useFocusEffect(
    useCallback(() => {
      if (profile?.profile_picture_index !== undefined) {
        setSelectedProfilePic(profile.profile_picture_index);
      }
    }, [profile])
  );

  const handleSelectMood = async (mood: string, note?: string) => saveMood(mood, note ?? '');

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {activeTab === 'home' && <AnimatedBackground />}

      <BlurTargetView ref={blurTargetRef} style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10 }}>
        <SmoothFadeIn key={activeTab} style={{ width: '100%' }}>
        {activeTab === 'home' && (
          <>
            <View style={{ position: 'absolute', top: HEADER_TOP_PADDING, left: 16, right: 16, zIndex: 10, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 26, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 1, borderColor: Colors.accentLight, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.25, shadowRadius: 14, elevation: 5 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Image source={profilePics[selectedProfilePic] ?? profilePics[0]} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: Colors.secondaryLight }} />
                <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
                  <Text style={{ color: Colors.text, fontSize: narrowPhone ? 15 : 17, lineHeight: narrowPhone ? 20 : 22, fontWeight: '700', flexShrink: 1 }} numberOfLines={2}>{getGreeting(profile?.name)}</Text>
                  <Text style={{ color: Colors.textSecondary, fontSize: narrowPhone ? 12 : 13, lineHeight: narrowPhone ? 17 : 18, marginTop: 2, flexShrink: 1 }} numberOfLines={3}>Take a slow breath. You are in a calm space.</Text>
                </View>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.sunGlow }} />
              </View>
            </View>

            <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ alignItems: 'center', paddingTop: narrowPhone ? 156 : 132, paddingHorizontal: 8, paddingBottom: GLASS_TAB_BAR_SPACE }} showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
                <HomeButton icon={require('@/assets/images/self help tool kit.png')} label="Toolkit" onPress={() => setShowToolkitPage(true)} />
                <HomeButton icon={require('@/assets/images/calmcampanion.png')} label="CALM Support" onPress={() => router.push('/student/student-calm')} />
                <HomeButton icon={require('@/assets/images/community.png')} label="Community" onPress={() => router.push('/student/buddy-connect')} />
                <HomeButton icon={require('@/assets/images/journal.png')} label="Journal" onPress={() => router.push('/student/journal')} />
                <HomeButton icon={require('@/assets/images/supportself.png')} label="Support" onPress={() => router.push('/student/support')} />
                <HomeButton icon={require('@/assets/images/message.png')} label="Messages" badge={unreadMessages} onPress={() => router.push(params.registration ? `/student/message?registration=${params.registration}` : '/student/message')} />
              </View>
              <AnnouncementsCard profileType={profile?.type} />
            </ScrollView>
          </>
        )}

        {activeTab === 'mood' && (
          <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingBottom: GLASS_TAB_BAR_SPACE }}>
            <MoodCalendar moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
          </ScrollView>
        )}
        {activeTab === 'peer' && profile?.type === "PEER" && <PeerScreen />}
        </SmoothFadeIn>
      </BlurTargetView>

      <TabBar tabs={TABS} activeTab={activeTab} setActiveTab={setActiveTab} registration={params.registration} blurTarget={blurTargetRef} />

      <MoodCheckInModal
        visible={moodModalVisible}
        onClose={() => setMoodModalVisible(false)}
        onSkip={() => { void dismissMoodPrompt(); }}
        onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Student'}
        currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress}
        missedPromptsQueue={missedPromptsQueue}
        onUndoMood={deleteMoodEntry}
        onUpdateMoodNote={updateMoodEntry}
        onOpenToolkit={() => setShowToolkitPage(true)}
        onOpenSupport={() => router.push('/student/support')}
      />

      <ToolkitModal
        visible={showToolkitPage}
        onClose={() => setShowToolkitPage(false)}
        registration={params.registration}
      />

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

interface HomeButtonProps {
  icon: any;
  label: string;
  onPress: () => void;
  badge?: number;
}

const HomeButton: React.FC<HomeButtonProps> = ({ icon, label, onPress, badge }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={badge ? `${label}, ${badge} unread messages` : label}
    style={{ width: 148, maxWidth: '43%', minHeight: 128, paddingVertical: 14, borderRadius: 30, justifyContent: 'center', alignItems: 'center', margin: 8, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: Colors.accentLight, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 12, elevation: 4 }}
    onPress={onPress}
  >
    <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: Colors.accentLight, alignItems: 'center', justifyContent: 'center', marginBottom: 8, position: 'relative' }}>
      <Image source={icon} style={{ width: 54, height: 54 }} />
      <UnreadBadge count={badge ?? 0} />
    </View>
    <Text style={{ color: Colors.text, fontSize: 14, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </TouchableOpacity>
);

interface TabBarProps {
  tabs: readonly { key: string; label: string; icon: string }[];
  activeTab: string;
  setActiveTab: (key: string) => void;
  registration?: string;
  blurTarget?: React.RefObject<View | null>;
}

const TabBar: React.FC<TabBarProps> = ({ tabs, activeTab, setActiveTab, registration, blurTarget }) => {
  const router = useRouter();
  return (
    <GlassTabBar
      blurTarget={blurTarget}
      items={tabs.map((tab) => ({
        key: tab.key,
        label: tab.label,
        icon: tab.icon as never,
        active: activeTab === tab.key,
        onPress: () => {
          if (tab.key === 'setting') router.push(registration ? `/student/student-setting?registration=${registration}` : '/student/student-setting');
          else if (tab.key === 'sos') router.push('/student/emergency');
          else setActiveTab(tab.key);
        },
      }))}
    />
  );
};
