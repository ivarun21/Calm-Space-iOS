// File: app/admin/change-password.tsx

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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

export default function AdminChangePassword() {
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

  const signInWithEmail = async () => {
    if (submitInFlight.current) return;
    if (!email) {
      Alert.alert('Error', 'Session expired. Please log in again.');
      return;
    }

    // Local validation first, re-authentication only after it passes.
    if (!password.trim()) {
      Alert.alert('Error', 'Enter your current password.');
      return;
    }
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Alert.alert('Weak Password', passwordCheck.error);
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Invalid', 'New password and confirmation do not match.');
      return;
    }
    if (password === newPassword) {
      Alert.alert('Invalid', 'New password cannot be the same as your current one.');
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    let succeeded = false;
    try {
      const { error: updateError } = await changePasswordWithCurrent(supabase.auth, password, newPassword);
      if (updateError) {
        Alert.alert('Update Failed', friendlyErrorMessage(updateError, 'Your password could not be updated. Please try again.'));
        return;
      }

      Toast.show({
        type: 'success',
        text1: 'Password Changed!',
        text2: 'You have been logged out for security.',
        position: 'bottom',
      });

      succeeded = true;
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => handleLogout(), 1500);
    } finally {
      // Stay locked during the delayed logout so the form cannot resubmit.
      if (!succeeded) {
        submitInFlight.current = false;
        setIsSubmitting(false);
      }
    }
  };

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#FBF8FE', justifyContent: 'center', alignItems: 'center' }}>
        <StatusBar barStyle="light-content" />
        <Text style={{ fontSize: 18, color: '#5F4B8B' }}>Loading...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <LinearGradient
        colors={[Colors.primary, Colors.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />

          <View style={styles.headerTitleContainer}>
            <Ionicons name="key-outline" size={28} color="white" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Change Password</Text>
          </View>

          <View style={{ width: 44 }} />
        </View>
      </LinearGradient>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Greeting */}
        <Text style={styles.greeting} numberOfLines={1} adjustsFontSizeToFit>Hello, {profile?.name || 'Admin'}!</Text>

        {/* Current Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Current Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showCurrent}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your current password"
              placeholderTextColor="#AAA"
              maxLength={INPUT_LIMITS.existingPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowCurrent(!showCurrent)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}>
              <Ionicons
                name={showCurrent ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={Colors.primary}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showNew}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Enter your new password"
              placeholderTextColor="#AAA"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowNew(!showNew)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}>
              <Ionicons
                name={showNew ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={Colors.primary}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Confirm New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Confirm New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showConfirm}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor="#AAA"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowConfirm(!showConfirm)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}>
              <Ionicons
                name={showConfirm ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={Colors.primary}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Change Password Button */}
        <TouchableOpacity style={[styles.changeButton, isSubmitting && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isSubmitting} accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}>
          <Ionicons name="shield-checkmark" size={24} color="white" />
          <Text style={styles.changeButtonText} numberOfLines={1}>{isSubmitting ? 'Changing...' : 'Change Password'}</Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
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
    paddingBottom: 24,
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
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 32,
    paddingBottom: 24,
  },
  greeting: {
    fontSize: 26,
    fontWeight: 'bold',
    color: Colors.text,
    textAlign: 'center',
    marginBottom: 32,
  },
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 12,
  },
  passwordWrapper: {
    position: 'relative',
  },
  passwordInput: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    color: Colors.text,
    paddingRight: 56,
    borderWidth: 1,
    borderColor: '#F7F2FC',
  },
  eyeIcon: {
    position: 'absolute',
    right: 16,
    top: 16,
  },
  changeButton: {
    minHeight: 44,
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 18,
    borderRadius: 16,
    marginTop: 20,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 10,
  },
  changeButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
});