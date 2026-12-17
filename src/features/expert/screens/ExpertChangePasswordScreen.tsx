// File: app/expert/change-password.tsx  (or wherever your expert routes are)

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { handleLogout } from '@/api/OtherMethods';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { changePasswordWithCurrent } from '@/lib/changePassword';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertChangePassword() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile, isLoading } = useProfile(session?.user.id);

  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInFlight = useRef(false);

  const email = session?.user?.email;

  async function signInWithEmail() {
    if (submitInFlight.current) return;
    if (!email) {
      Alert.alert("Error", "Email not found in session");
      return;
    }

    // Local validation first, re-authentication only after it passes.
    if (!password.trim()) {
      Alert.alert("Error", "Enter your current password.");
      return;
    }
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Alert.alert("Invalid Password", passwordCheck.error);
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert("Error", "New password and confirmation do not match.");
      return;
    }
    if (password === newPassword) {
      Alert.alert("Error", "New password cannot be the same as the current one.");
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    try {
      const { error: updateError } = await changePasswordWithCurrent(supabase.auth, password, newPassword);
      if (updateError) {
        Alert.alert("Error", friendlyErrorMessage(updateError, "Your password could not be updated. Please try again."));
        return;
      }

      Toast.show({
        type: 'success',
        text1: 'Password changed successfully!',
        position: 'bottom',
        visibilityTime: 2000,
      });

      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      handleLogout();
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <LinearGradient colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]} style={styles.container}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ color: Colors.text, fontSize: 18 }}>Loading...</Text>
        </View>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]} style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Change Password</Text>
        <View style={styles.refreshButton} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={styles.settingContainer} keyboardShouldPersistTaps="handled">
        {/* Greeting */}
        <Text style={styles.greetingText} numberOfLines={1} adjustsFontSizeToFit>Hello, {profile?.name}!</Text>

        {/* Current Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Current Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showCurrent}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter current password"
              placeholderTextColor="#8B7BB5"
              maxLength={INPUT_LIMITS.existingPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowCurrent(!showCurrent)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}>
              <Ionicons name={showCurrent ? "eye-off-outline" : "eye-outline"} size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>New Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showNew}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Enter new password"
              placeholderTextColor="#8B7BB5"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowNew(!showNew)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}>
              <Ionicons name={showNew ? "eye-off-outline" : "eye-outline"} size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Confirm New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Confirm New Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showConfirm}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor="#8B7BB5"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowConfirm(!showConfirm)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}>
              <Ionicons name={showConfirm ? "eye-off-outline" : "eye-outline"} size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Change Password Button */}
        <TouchableOpacity style={[styles.changePasswordBtn, isSubmitting && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isSubmitting} accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}>
          <Ionicons name="key-outline" size={22} color="#BB5232" style={{ marginRight: 10 }} />
          <Text style={styles.changePasswordText} numberOfLines={1}>{isSubmitting ? 'Changing...' : 'Change Password'}</Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: { padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  backButtonText: { color: Colors.primary, fontSize: 16, fontWeight: '600' },
  headerTitle: { color: Colors.primary, fontSize: 20, fontWeight: 'bold', flex: 1, textAlign: 'center', paddingHorizontal: 8 },
  refreshButton: { width: 44, height: 44 }, // placeholder to balance layout

  settingContainer: {
    padding: 20,
    flexGrow: 1,
  },
  greetingText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: Colors.primary,
    textAlign: 'center',
    marginBottom: 30,
  },

  inputCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  inputLabel: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  passwordInputWrapper: {
    position: 'relative',
  },
  passwordInput: {
    backgroundColor: Colors.backgroundLight,
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    color: Colors.text,
    paddingRight: 50,
  },
  eyeIcon: {
    position: 'absolute',
    right: 16,
    top: 16,
  },

  changePasswordBtn: {
    minHeight: 44,
    backgroundColor: '#F7F2FC',
    borderRadius: 16,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  changePasswordText: {
    color: '#BB5232',
    fontSize: 17,
    fontWeight: '600',
  },
});