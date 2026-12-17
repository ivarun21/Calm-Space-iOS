import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View, StatusBar } from 'react-native';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { isValidProfilePhotoIndex, profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { useProfile, useUpdateProfilePicture, useDeleteAccount } from '@/api/Profile';
import { handleLogout } from '@/api/OtherMethods';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { DeleteAccountGate } from '@/components/settings/DeleteAccountGate';
import { ProfilePhotoChooser } from '@/components/settings/ProfilePhotoChooser';
import { exportMyData } from '@/lib/dataExport';
import { logger } from '@/lib/logger';
import { friendlyErrorMessage } from '@/lib/userError';
import { journalStorageKeys, toolkitGratitudeKey, legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { accountDeletionExtraKeys } from '@/lib/localDataCleanup';
import { chatAliasKeysForUser } from '@/lib/chatAliasStorage';
import { chatClearKeysForUser } from '@/lib/chatClearStorage';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { facultyLabel } from '@/constants/courses';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);


export default function StudentSetting() {
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const photoSaveInFlight = useRef(false);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const router = useRouter();
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  currentUserRef.current = currentUserId;
  const { data: profile, isLoading } = useProfile(currentUserId);
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;
  const updateProfilePicture = useUpdateProfilePicture();
  const deleteAccount = useDeleteAccount();
  const deletionInFlight = useRef(false);
  const [deleteGateVisible, setDeleteGateVisible] = useState(false);

  // Prefer the server photo; use only this authenticated user's local key.
  useEffect(() => {
    let active = true;
    setSelectedProfilePic(0);
    setPhotoOwnerId(null);
    setChoosePicModal(false);
    if (!currentUserId || profile?.id !== currentUserId) {
      return () => { active = false; };
    }

    const loadProfilePic = async () => {
      const remoteIndex = profile.profile_picture_index;
      if (isValidProfilePhotoIndex(remoteIndex, profilePics.length)) {
        if (active && currentUserRef.current === currentUserId) {
          setSelectedProfilePic(remoteIndex);
          setPhotoOwnerId(currentUserId);
        }
        try {
          await AsyncStorage.setItem(profilePhotoStorageKey(currentUserId), String(remoteIndex));
        } catch {
          logger.warn('Unable to cache student profile photo');
        }
        return;
      }
      try {
        const stored = await AsyncStorage.getItem(profilePhotoStorageKey(currentUserId));
        const candidate = stored === null ? NaN : Number(stored);
        if (active && currentUserRef.current === currentUserId) {
          setSelectedProfilePic(isValidProfilePhotoIndex(candidate, profilePics.length) ? candidate : 0);
          setPhotoOwnerId(currentUserId);
        }
      } catch {
        if (active && currentUserRef.current === currentUserId) setPhotoOwnerId(currentUserId);
      }
    };
    void loadProfilePic();
    return () => { active = false; };
  }, [currentUserId, profile?.id, profile?.profile_picture_index]);

  const handleSelectProfilePic = async (index: number) => {
    const owner = currentUserId;
    if (!owner || safeProfile?.id !== owner || photoSaveInFlight.current ||
        !isValidProfilePhotoIndex(index, profilePics.length)) return;
    photoSaveInFlight.current = true;
    setChoosePicModal(false);
    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (authError || identity.user?.id !== owner || currentUserRef.current !== owner) {
        throw new Error('Stale profile session');
      }

      await updateProfilePicture.mutateAsync({ id: owner, profilePictureIndex: index });
      if (currentUserRef.current !== owner) return;
      setSelectedProfilePic(index);
      setPhotoOwnerId(owner);
      try {
        await AsyncStorage.setItem(profilePhotoStorageKey(owner), String(index));
      } catch {
        logger.warn('Unable to cache student profile photo');
      }
    } catch {
      if (currentUserRef.current === owner) {
        Alert.alert('Save failed', 'Unable to update your profile photo. Please try again.');
      }
    } finally {
      photoSaveInFlight.current = false;
    }
  };

  // Handle Account Deletion logic (Compliance Requirement)
  const performDeleteAccount = async () => {
            if (deletionInFlight.current || !session?.user.id) return;
            deletionInFlight.current = true;
            const deletedUserId = session.user.id;
            const legacyReg = profile?.id === deletedUserId && profile.registration_number != null
              ? String(profile.registration_number) : null;

            let signOutFailed = false;
            try {
              // Keep local drafts until the server confirms deletion.
              const result = await deleteAccount.mutateAsync(deletedUserId);
              signOutFailed = result.signOutFailed;
            } catch (deletionError) {
              logger.error('Account deletion was not completed');
              Alert.alert('Deletion failed', friendlyErrorMessage(deletionError, 'Your account could not be deleted. Please check your connection and try again.'));
              deletionInFlight.current = false;
              return;
            }

            // Server deletion confirmed: remove every local trace of the
            // account BEFORE reporting success.
            try {
              const savedKeys = await AsyncStorage.getAllKeys();
              await AsyncStorage.multiRemove([
                ...journalStorageKeys(deletedUserId),
                toolkitGratitudeKey(deletedUserId),
                ...chatAliasKeysForUser(deletedUserId, savedKeys),
                ...chatClearKeysForUser(deletedUserId, savedKeys),
                ...(legacyReg ? [legacyToolkitGratitudeKey(legacyReg)] : []),
                ...accountDeletionExtraKeys(deletedUserId, savedKeys),
                profilePhotoStorageKey(deletedUserId),
              ]);
            } catch {
              logger.error('Local cleanup after account deletion was not completed');
            } finally {
              deletionInFlight.current = false;
            }

            Alert.alert(
              'Account deleted',
              signOutFailed
                ? 'Your account and associated data have been deleted. Local sign-out could not be confirmed; please restart the app.'
                : 'Your account and associated data have been deleted.',
              [{ text: 'OK', onPress: () => router.replace('/') }],
            );
  };

  const handleDeleteAccount = () => {
    if (deletionInFlight.current || !session?.user.id) return;
    setDeleteGateVisible(true);
  };

  // Fade in animation for profile picture
  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 800,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  if (isLoading) {
    return (
      <LinearGradient
        colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]}
        style={styles.container}
      >
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Loading your data...</Text>
        </View>
      </LinearGradient>
    );
  }


  const confirmLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: () => { void handleLogout(); } },
    ]);
  };

  return (
    <LinearGradient
      colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]}
      style={styles.container}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerSpacer} />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Settings</Text>
        <View style={styles.headerSpacer} />
      </View>

      {/* Profile Section with ScrollView */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.settingContainer}>
        <Animated.View style={[styles.profilePicContainer, { opacity: fadeAnim }]}>
          <Image source={profilePics[visibleProfilePhoto]} style={styles.profilePic} />
        </Animated.View>
        <Text style={styles.welcomeText}>Welcome, {profile?.name}!</Text>

        <TouchableOpacity style={styles.editPhotoBtn} onPress={() => setChoosePicModal(true)}>
          <Text style={styles.editPhotoText}>Edit your profile photo</Text>
        </TouchableOpacity>

        {/* Student Information */}
        <View style={styles.infoBox}>
          <View style={styles.sectionTitleRow}>
            <Ionicons name="person-circle" size={24} color={Colors.primary} />
            <Text style={styles.sectionTitle}>Student Information</Text>
          </View>

          <View style={styles.infoRow}>
            <View style={styles.statIcon}>
              <Ionicons name="person-outline" size={22} color={Colors.primary} />
            </View>
            <View style={styles.statContent}>
              <Text style={styles.infoLabel}>Full Name</Text>
              <Text style={styles.infoValue}>{profile?.name}</Text>
            </View>
          </View>

          {profile?.username && (
            <View style={styles.infoRow}>
            <View style={styles.statIcon}>
                <Ionicons name="at-outline" size={22} color={Colors.primary} />
              </View>
              <View style={styles.statContent}>
                <Text style={styles.infoLabel}>Username</Text>
                <Text style={styles.infoValue}>@{profile?.username}</Text>
              </View>
            </View>
          )}

          <View style={styles.infoRow}>
            <View style={styles.statIcon}>
              <Ionicons name="id-card-outline" size={22} color={Colors.primary} />
            </View>
            <View style={styles.statContent}>
              <Text style={styles.infoLabel}>Registration Number</Text>
              <Text style={styles.infoValue}>{profile?.registration_number}</Text>
            </View>
          </View>

          <View style={styles.infoRow}>
            <View style={styles.statIcon}>
              <Ionicons name="mail-outline" size={22} color={Colors.primary} />
            </View>
            <View style={styles.statContent}>
              <Text style={styles.infoLabel}>Email</Text>
              <Text style={styles.infoValue}>{profile?.email}</Text>
            </View>
          </View>


          <View style={styles.infoRow}>
            <View style={styles.statIcon}>
              <Ionicons name="call-outline" size={22} color={Colors.primary} />
            </View>
            <View style={styles.statContent}>
              <Text style={styles.infoLabel}>Phone</Text>
              <Text style={styles.infoValue}>{profile?.phone_number}</Text>
            </View>
          </View>

          {facultyLabel(profile?.course) && (
            <View style={styles.infoRow}>
              <View style={styles.statIcon}>
                <Ionicons name="school-outline" size={22} color={Colors.primary} />
              </View>
              <View style={styles.statContent}>
                <Text style={styles.infoLabel}>Faculty</Text>
                <Text style={styles.infoValue}>{facultyLabel(profile?.course)}</Text>
              </View>
            </View>
          )}

          <View style={styles.infoRow}>
              <View style={styles.statIcon}>
                <Ionicons name="chatbubble-ellipses-outline" size={22} color={Colors.primary} />
              </View>
              <View style={styles.statContent}>
                <Text style={styles.infoLabel}>Bio</Text>
                <Text style={styles.infoValue}>{profile?.bio?.trim() || 'No bio yet'}</Text>
            </View>
          </View>
        </View>

        <AccountSettingsSection profile={safeProfile} userId={currentUserId} />
        <MfaSettingsSection />
        <PasskeySettingsSection />

        {/* Legal */}
        <Text style={styles.menuGroupTitle}>Legal</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/settings/privacy')} accessibilityRole="button" accessibilityLabel="Privacy Policy">
          <Ionicons name="shield-checkmark-outline" size={20} color={Colors.primary} />
          <Text style={styles.menuText} numberOfLines={1}>Privacy Policy</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/term')} accessibilityRole="button" accessibilityLabel="Terms of Service">
          <Ionicons name="document-text-outline" size={20} color={Colors.primary} />
          <Text style={styles.menuText} numberOfLines={1}>Terms of Service</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>

        {/* Account */}
        <Text style={styles.menuGroupTitle}>Account</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/student/change-password')} accessibilityRole="button" accessibilityLabel="Change Password">
          <Ionicons name="key-outline" size={20} color={Colors.primary} />
          <Text style={styles.menuText} numberOfLines={1}>Change Password</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>

        {/* Logout sits apart from the menu and asks first, so a stray
            tap never signs the user out. */}
        <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout} accessibilityRole="button" accessibilityLabel="Logout">
          <Ionicons name="log-out-outline" size={20} color={Colors.error} />
          <Text style={styles.logoutText} numberOfLines={1}>Logout</Text>
        </TouchableOpacity>

        {/* Delete Account Button (Compliance Required) */}
        <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteAccount} accessibilityRole="button" accessibilityLabel="Delete Account and Data">
          <Ionicons name="trash-outline" size={20} color={Colors.error} />
          <Text style={styles.logoutText} numberOfLines={1}>Delete Account & Data</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>

            <DeleteAccountGate
        visible={deleteGateVisible}
        email={session?.user.email ?? safeProfile?.email}
        onClose={() => setDeleteGateVisible(false)}
        onExport={async () => { if (currentUserId) await exportMyData(currentUserId, safeProfile); }}
        onConfirmed={() => { void performDeleteAccount(); }}
      />
      <ProfilePhotoChooser
        visible={choosePicModal}
        selectedIndex={visibleProfilePhoto}
        onSelect={(index) => { void handleSelectProfilePic(index); }}
        onClose={() => setChoosePicModal(false)}
      />
      <PanelTabBar panel="student" active="settings" isPeer={profile?.type === 'PEER'} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 16,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.primary,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  backButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: Colors.text,
    fontSize: 24,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.05)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  headerSpacer: {
    width: 80,
  },
  settingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 40,
    paddingHorizontal: 24,
    width: '100%',
  },
  profilePicContainer: {
    overflow: 'hidden',
    borderRadius: 65,
    width: 130,
    height: 130,
    marginBottom: 16,
    borderWidth: 4,
    borderColor: Colors.accent,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  profilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  welcomeText: {
    textAlign: 'center',
    alignSelf: 'stretch',
    color: Colors.primary,
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  editPhotoBtn: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginBottom: 30,
    borderWidth: 2,
    borderColor: Colors.primary,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editPhotoText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  infoBox: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 20,
    width: '100%',
    marginBottom: 20,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.15,
    shadowRadius: 4.65,
    elevation: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  infoLabel: {
    color: Colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  infoValue: {
    color: Colors.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  menuGroupTitle: {
    alignSelf: 'flex-start',
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 10,
  },
  menuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    minHeight: 56,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  menuText: {
    flex: 1,
    color: Colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 56,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingHorizontal: 16,
    marginTop: 28,
    marginBottom: 10,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 56,
    backgroundColor: '#F7F2FC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  logoutText: {
    color: Colors.error,
    fontSize: 16,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginLeft: 8,
    color: Colors.primary,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: Colors.text,
    fontSize: 18,
    fontWeight: '500',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.backgroundLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  statContent: {
    flex: 1,
    justifyContent: 'center',
  },
});
