import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';

export default function ResetPassword() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [isRecoverySession, setIsRecoverySession] = useState(false);
  const resetInFlight = useRef(false);
  const exchangeStarted = useRef(false);

  // A reset is only possible with a recovery credential from the email
  // link: fragment tokens (forwarded by the deep-link sanitizer as
  // access_token/refresh_token with type=recovery) or a PKCE ?code=.
  // An ordinary signed-in session must never reset a password here --
  // that path is change-password, which re-authenticates first.
  useEffect(() => {
    if (exchangeStarted.current) return;
    exchangeStarted.current = true;

    const firstParam = (value: string | string[] | undefined) =>
      Array.isArray(value) ? value[0] : value;
    const accessToken = firstParam(params.access_token);
    const refreshToken = firstParam(params.refresh_token);
    const code = firstParam(params.code);
    const isRecoveryLink = params.type === 'recovery' && !!accessToken && !!refreshToken;

    const fail = () => {
      Toast.show({ type: 'error', text1: 'Invalid or expired link' });
      router.replace('/');
    };

    const exchange = async () => {
      try {
        if (isRecoveryLink) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error || !data.session) return fail();
        } else if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error || !data.session) return fail();
        } else {
          return fail();
        }
        setIsRecoverySession(true);
      } catch {
        return fail();
      } finally {
        setIsChecking(false);
      }
    };
    void exchange();
    // Params are read once on mount; the credential is single-use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving this screen (cancel or success) ends the recovery session so
  // it cannot be reused as a general login.
  const leaveWithSignOut = async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Local sign-out is best-effort; still leave the reset screen.
    }
    router.replace('/');
  };

  const handleResetPassword = async () => {
    if (resetInFlight.current || !isRecoverySession) return;
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Toast.show({ type: 'error', text1: passwordCheck.error });
      return;
    }
    if (newPassword !== confirmPassword) {
      Toast.show({ type: 'error', text1: 'Passwords do not match' });
      return;
    }

    resetInFlight.current = true;
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        Toast.show({ type: 'error', text1: friendlyErrorMessage(error, 'Unable to update password. Please try again.') });
        return;
      }
      Toast.show({ type: 'success', text1: 'Password updated successfully!' });
      await leaveWithSignOut();
    } catch {
      Toast.show({ type: 'error', text1: 'Unable to update password. Please try again.' });
    } finally {
      resetInFlight.current = false;
      setIsLoading(false);
    }
  };

  if (isChecking) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#7452C2" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <View style={styles.modalContainer}>
        <Text style={styles.modalTitle}>Reset Password</Text>

        <Text style={styles.inputLabel}>New Password</Text>
        <View style={styles.passwordContainer}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Enter new password"
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry={!passwordVisible}
            autoCapitalize="none"
            maxLength={INPUT_LIMITS.newPassword}
          />
          <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide new password' : 'Show new password'}>
            <Ionicons name={passwordVisible ? 'eye-off' : 'eye'} size={24} color="#7452C2" />
          </TouchableOpacity>
        </View>

        <Text style={styles.inputLabel}>Confirm New Password</Text>
        <View style={styles.passwordContainer}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Confirm new password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry={!confirmVisible}
            autoCapitalize="none"
            maxLength={INPUT_LIMITS.newPassword}
          />
          <TouchableOpacity onPress={() => setConfirmVisible(!confirmVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={confirmVisible ? 'Hide confirm password' : 'Show confirm password'}>
            <Ionicons name={confirmVisible ? 'eye-off' : 'eye'} size={24} color="#7452C2" />
          </TouchableOpacity>
        </View>

        <View style={styles.modalButtonsRow}>
          <TouchableOpacity style={[styles.cancelButton, isLoading && { opacity: 0.5 }]} onPress={() => { void leaveWithSignOut(); }} disabled={isLoading}>
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.confirmButton, isLoading && { opacity: 0.6 }]} onPress={handleResetPassword} disabled={isLoading} accessibilityState={{ disabled: isLoading, busy: isLoading }}>
            <Text style={styles.confirmButtonText}>
              {isLoading ? 'Updating...' : 'Update Password'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24 },
  modalContainer: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 30, width: '90%', maxWidth: 400, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 10 },
  modalTitle: { fontSize: 24, fontWeight: 'bold', color: '#7452C2', textAlign: 'center', marginBottom: 20, fontFamily: 'Tinos' },
  inputLabel: { fontSize: 16, color: '#666', marginBottom: 8, fontFamily: 'Tinos' },
  passwordContainer: { position: 'relative', marginBottom: 20 },
  passwordInput: { borderWidth: 2, borderColor: '#7452C2', borderRadius: 12, padding: 12, paddingRight: 45, fontSize: 16, fontFamily: 'Tinos', color: '#35215E' },
  eyeIcon: { position: 'absolute', right: 12, top: 12, padding: 4 },
  modalButtonsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  cancelButton: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, flex: 0.45 },
  cancelButtonText: { color: '#7452C2', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
  confirmButton: { backgroundColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, flex: 0.45 },
  confirmButtonText: { color: 'white', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
});