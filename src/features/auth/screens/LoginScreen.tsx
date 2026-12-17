import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet, ActivityIndicator, StatusBar } from 'react-native';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { useAuth } from '@/providers/AuthProvider';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateEmail, validateRegistrationNumber } from '@/lib/validation';
import { resolveLoginEmail } from '@/lib/loginEmail';
import { ensureOwnProfile } from '@/lib/ensureProfile';
import { recordAudit } from '@/lib/integrity';
import { checkLoginBlock, loginBlockMessage, recordLoginAttempt } from '@/lib/loginGuard';
import { isPasskeyAvailable, signInWithPasskey } from '@/lib/passkey';
import { Alert } from '@/lib/appAlert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ADMIN_BLOCKED_MESSAGE, ADMIN_BLOCKED_NOTICE_KEY, fetchAdminBlockedStatus,
} from '@/lib/adminUpdates';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function FrontPage() {
  const router = useRouter();
  const [loginModalVisible, setLoginModalVisible] = useState(false);
  const [loginInput, setLoginInput] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [isForgotPasswordLoading, setIsForgotPasswordLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [profileFetchFailed, setProfileFetchFailed] = useState(false);
  const [profileRetryNonce, setProfileRetryNonce] = useState(0);
  // Synchronous guards prevent duplicate auth requests before React rerenders.
  const loginRequestInFlight = useRef(false);
  const redirectedForUserRef = useRef<string | null>(null);
  const passwordResetInFlight = useRef(false);
  const { session, loading } = useAuth();

  // Admin ne chalu session mein block kiya ho to AuthProvider bahar
  // nikal kar ye notice chhodta hai; login screen par saaf dikhao.
  useEffect(() => {
    if (loading || session?.user?.id) return;
    let active = true;
    void AsyncStorage.getItem(ADMIN_BLOCKED_NOTICE_KEY).then(async (notice) => {
      if (!active || !notice) return;
      await AsyncStorage.removeItem(ADMIN_BLOCKED_NOTICE_KEY).catch(() => undefined);
      if (active) {
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [loading, session?.user?.id]);

  const isCaptchaAuthError = (error: { message?: string } | null | undefined) => {
    const message = (error?.message || '').toLowerCase();
    return (
      message.includes('captcha') ||
      message.includes('bot protection') ||
      message.includes('verification required')
    );
  };

  const getAuthErrorDetails = (error: { message?: string } | null | undefined, fallback: string) => {
    if (isCaptchaAuthError(error)) {
      return {
        title: 'Security check required',
        message:
          'A security check is required right now. Please try again in a little while.',
      };
    }

    const message = error?.message || fallback;

    // Sanitize error messages for production to prevent user enumeration
    const lowerMessage = message.toLowerCase();
    if (
      lowerMessage.includes('invalid login credentials') ||
      lowerMessage.includes('email not confirmed') ||
      lowerMessage.includes('user not found') ||
      lowerMessage.includes('registration number not found')
    ) {
      return {
        title: 'Authentication failed',
        message: 'Unable to sign in. Please check your credentials and try again.',
      };
    }

    if (lowerMessage.includes('network') || lowerMessage.includes('fetch')) {
      return {
        title: 'Network error',
        message: 'Please check your internet connection and try again.',
      };
    }

    return {
      title: 'Authentication failed',
      message: 'An unexpected error occurred. Please try again.',
    };
  };

  // One format check for both sign-in and forgot-password: anything
  // with '@' must be a real email, anything else must be this app's
  // numeric registration number. Malformed input (inner spaces,
  // symbols, an over-long number) is rejected here with a plain
  // message instead of reaching the lookup/auth calls and coming
  // back as a misleading "check your credentials".
  const parseLoginInput = ():
    | { kind: 'email'; value: string }
    | { kind: 'registration'; value: string }
    | null => {
    const trimmed = loginInput.trim();
    if (trimmed.includes('@')) {
      const checked = validateEmail(trimmed);
      return checked.ok ? { kind: 'email', value: checked.value } : null;
    }
    const checked = validateRegistrationNumber(trimmed);
    return checked.ok && /^\d+$/.test(checked.value)
      ? { kind: 'registration', value: checked.value }
      : null;
  };

  const handleForgotPassword = async () => {
  if (passwordResetInFlight.current || loginRequestInFlight.current) return;
  if (!loginInput.trim()) {
    Toast.show({ type: 'error', text1: 'Enter your email or registration number first' });
    return;
  }
  const parsedInput = parseLoginInput();
  if (!parsedInput) {
    Toast.show({ type: 'error', text1: 'Enter a valid email or registration number' });
    return;
  }

  passwordResetInFlight.current = true;
  setIsForgotPasswordLoading(true);
  // Neutral response either way: never reveal whether an account exists
  // for the typed email/registration number (enumeration).
  const showNeutralMessage = () => {
    Toast.show({
      type: 'success',
      text1: 'Check your email',
      text2: 'If an account exists for those details, a password reset link has been sent.',
    });
  };
  try {
    let emailToUse = parsedInput.value;
    if (parsedInput.kind === 'registration') {
      const { email: resolvedEmail } = await resolveLoginEmail(parsedInput.value);
      if (!resolvedEmail) {
        showNeutralMessage();
        return;
      }
      emailToUse = resolvedEmail.trim().toLowerCase();
    }

    const { error } = await supabase.auth.resetPasswordForEmail(emailToUse, {
      redirectTo: 'calmspace://reset-password',
    });

    if (error) {
      // Rate-limit/captcha errors are safe to surface; anything that could
      // distinguish "no such account" stays behind the neutral message.
      const lowerMessage = (error.message || '').toLowerCase();
      if (isCaptchaAuthError(error) || lowerMessage.includes('rate limit') || error.status === 429) {
        const authError = getAuthErrorDetails(error, 'Failed to send reset email');
        Toast.show({ type: 'error', text1: authError.title, text2: authError.message });
      } else {
        showNeutralMessage();
      }
    } else {
      showNeutralMessage();
    }
  } catch {
    Toast.show({
      type: 'error',
      text1: 'Network error',
      text2: 'Please check your internet connection'
    });
  } finally {
    passwordResetInFlight.current = false;
    setIsForgotPasswordLoading(false);
  }
};

useEffect(() => {
  const redirectUser = async () => {
    if (loading) return;

    if (!session?.user?.id) {
      redirectedForUserRef.current = null;
      setIsRedirecting(false);
      setProfileFetchFailed(false);
      return;
    }

    // One redirect attempt per signed-in user (Retry bumps the nonce).
    // Re-running on every session refresh bounced login <-> home and
    // made the login page blink.
    if (redirectedForUserRef.current === session.user.id && profileRetryNonce === 0) return;
    redirectedForUserRef.current = session.user.id;

    if (isRedirecting || isProfileLoading) return;

    setIsRedirecting(true);
    setIsProfileLoading(true);
    setProfileFetchFailed(false);

    try {
      // Admin-blocked account andar nahi jayega, chahe login kisi
      // bhi raaste se hua ho (password/passkey/purana session).
      if (await fetchAdminBlockedStatus(session.user.id)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
        setIsRedirecting(false);
        return;
      }
      // Self-heal a missing profile row from signup metadata and
      // normalize the role case (legacy/web rows may be lowercase):
      // both used to leave a correct login stuck on this screen.
      const profileType = await ensureOwnProfile(session.user);

      // Never guess a destination: only a verified type routes home.
      if (!profileType) {
        logger.error('Profile fetch error during redirect');
        setProfileFetchFailed(true);
        setIsRedirecting(false);
        return;
      }

      switch (profileType) {
        case 'STUDENT':
        case 'PEER':
          router.replace('/student/student-home');
          break;
        case 'EXPERT':
          router.replace('/expert/expert-home');
          break;
        case 'ADMIN':
          router.replace('/admin/admin-home');
          break;
        default:
          logger.error('Unknown profile type during redirect');
          setProfileFetchFailed(true);
          setIsRedirecting(false);
      }
    } catch (err) {
      logger.error('Redirect exception', err);
      setProfileFetchFailed(true);
      setIsRedirecting(false);
    } finally {
      setIsProfileLoading(false);
    }
  };

  redirectUser();
  // isRedirecting/isProfileLoading are guards, not triggers.
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [session?.user?.id, loading, profileRetryNonce]);

  async function signInWithEmail() {
    if (loginRequestInFlight.current || passwordResetInFlight.current) return;
    if (!loginInput.trim() || !password) {
      Toast.show({ type: 'error', text1: 'Enter your email or registration number and password' });
      return;
    }
    const parsedInput = parseLoginInput();
    if (!parsedInput) {
      Toast.show({ type: 'error', text1: 'Enter a valid email or registration number' });
      return;
    }
    loginRequestInFlight.current = true;
    setIsLoading(true);

    try {
      // Validated above: emails arrive trimmed/lowercased, registration
      // numbers are digits only.
      let email = parsedInput.value;

      if (parsedInput.kind === 'registration') {
        // Find user by registration number
        const { email: resolvedEmail, lookupFailed } =
          await resolveLoginEmail(parsedInput.value);
        const profileData = resolvedEmail ? { email: resolvedEmail } : null;
        const profileError = lookupFailed ? new Error('lookup failed') : null;
        
        if (profileError) {
          logger.error('Profile lookup error during login', profileError);
          Toast.show({
            type: 'error',
            text1: 'Registration-number login unavailable',
            text2: 'Please sign in with your email address instead.',
            position: 'top',
            visibilityTime: 3000
          });
          setIsLoading(false);
          return;
        }
        
        if (!profileData) {
          logger.info('Login attempt with non-existent registration number');
          Toast.show({
            type: 'error', 
            text1: 'Authentication failed',
            text2: 'Unable to sign in. Please check your credentials.',
            position: 'top', 
            visibilityTime: 2000 
          });
          setIsLoading(false);
          return;
        }
        
        email = profileData.email.trim().toLowerCase();
      }
      
      // 1-minute pause after repeated wrong attempts (account + IP,
      // counted server-side). Fail-open if the guard is not live yet.
      const block = await checkLoginBlock(email);
      if (block.blocked) {
        Toast.show({
          type: 'error',
          text1: 'Please wait a minute',
          text2: loginBlockMessage(block.secondsLeft),
          position: 'top',
          visibilityTime: 3000,
        });
        setIsLoading(false);
        return;
      }

      // Login with email and password
      const { data: signInData, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const after = await recordLoginAttempt(email, false);
        if (after.blocked) {
          Toast.show({
            type: 'error',
            text1: 'Please wait a minute',
            text2: loginBlockMessage(after.secondsLeft),
            position: 'top',
            visibilityTime: 3000,
          });
          setIsLoading(false);
          return;
        }
        const authError = getAuthErrorDetails(error, 'Login failed');
        Toast.show({
          type: 'error',
          text1: authError.title,
          text2: authError.message,
          position: 'top',
          visibilityTime: 2000,
        });
        setIsLoading(false);
        return;
      }
      
      // Admin-blocked hai to success dikhaye bina hi bahar rakho.
      if (signInData.user?.id &&
          await fetchAdminBlockedStatus(signInData.user.id)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        setPassword('');
        setIsLoading(false);
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
        return;
      }
      void recordLoginAttempt(email, true);
      void recordAudit('auth.login', 'auth', signInData.user?.id ?? null);
      // Success - close modal and let useEffect handle redirect
      Toast.show({ type: 'success', text1: 'Login successful', position: 'top', visibilityTime: 1000 });
      setLoginModalVisible(false);
      setLoginInput('');
      setPassword('');
      setIsLoading(false);
      // useEffect will automatically redirect when session updates
    } catch {
      Toast.show({ 
        type: 'error', 
        text1: 'Network error', 
        text2: 'Please check your internet connection',
        position: 'top', 
        visibilityTime: 2000 
      });
      setIsLoading(false);
    } finally {
      loginRequestInFlight.current = false;
      setIsLoading(false);
    }
  }

  // Half-deleted account (profile gone, login bacha): let the user
  // finish deleting from here instead of being stuck at login.
  const finishDeletingAccount = () => {
    Alert.alert(
      'Delete this account?',
      'Your profile could not be found. If you had asked to delete your account, this finishes deleting it permanently.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { data, error } = await supabase.rpc('delete_my_account');
              if (error || data !== true) {
                Alert.alert('Deletion failed', 'Your account could not be deleted. Please try again or contact the university help desk.');
                return;
              }
              await supabase.auth.signOut({ scope: 'local' });
              setProfileFetchFailed(false);
              Alert.alert('Account deleted', 'Your account and associated data have been deleted.');
            })();
          },
        },
      ],
    );
  };

  if (profileFetchFailed && session?.user?.id) {
    return (
      <View style={[styles.loaderContainer, { padding: 24 }]}>
        <Text style={{ color: '#7452C2', fontSize: 16, textAlign: 'center', marginBottom: 16, fontFamily: 'Tinos' }}>
          We could not load your profile. Please check your connection and try again.
        </Text>
        <TouchableOpacity
          style={[styles.loginButton, { width: 'auto', paddingHorizontal: 40 }]}
          onPress={() => setProfileRetryNonce((nonce) => nonce + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading profile"
        >
          <Text style={styles.loginButtonText}>Retry</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center', marginTop: 8 }}
          onPress={() => { void supabase.auth.signOut({ scope: 'local' }); }}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
        >
          <Text style={{ color: '#7452C2', fontSize: 16, fontWeight: 'bold', fontFamily: 'Tinos' }}>Sign Out</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center' }}
          onPress={finishDeletingAccount}
          accessibilityRole="button"
          accessibilityLabel="Delete this account"
        >
          <Text style={{ color: '#B3261E', fontSize: 16, fontWeight: 'bold', fontFamily: 'Tinos' }}>Delete This Account</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Show loader while determining destination to prevent UI flash
  if (loading || isRedirecting || isProfileLoading) {
    return (
      <View style={styles.loaderContainer}>
        <ActivityIndicator size="large" color="#7452C2" />
      </View>
    );
  }

  return (
    <LinearGradient colors={['#FFFFFF', '#FFFFFF', '#F7F2FC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.container}>
      {/* Help Button - Top Right */}
      <View style={{ position: 'absolute', top: HEADER_TOP_PADDING, right: 16, zIndex: 100 }}>
        <TouchableOpacity
          style={{
            backgroundColor: '#7452C2',
            paddingVertical: 10,
            paddingHorizontal: 16,
            borderRadius: 25,
            elevation: 4,
            shadowColor: '#C3A6E8',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.3,
            shadowRadius: 4,
          }}
          onPress={() => router.push('/help')}
        >
          <Text style={{ color: 'white', fontSize: 16, fontWeight: 'bold', fontFamily: 'Tinos' }}>Help</Text>
        </TouchableOpacity>
      </View>

      <Image source={require('../../../../assets/images/icon.png')} style={styles.logo} />
      <Text style={styles.mainTitle} numberOfLines={1} adjustsFontSizeToFit>Calm Space</Text>

      <View style={styles.buttonContainer}>
        <TouchableOpacity style={styles.loginButton} onPress={() => setLoginModalVisible(true)}>
          <Text style={styles.loginButtonText}>Login</Text>
        </TouchableOpacity>
        {/* Passkey button appears only when a ceremony can really run
            on this device (see lib/passkey.ts); never a broken button. */}
        {isPasskeyAvailable() ? (
          <TouchableOpacity style={styles.signupButton} disabled={isLoading}
            onPress={() => { void (async () => { const r = await signInWithPasskey(); if (!r.ok) Toast.show({ type: 'error', text1: r.error }); })(); }}
            accessibilityRole="button" accessibilityLabel="Sign in with passkey">
            <Text style={styles.signupButtonText}>Sign in with passkey</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.signupButton} onPress={() => router.push('/student-register')}>
          <Text style={styles.signupButtonText}>Sign up</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={loginModalVisible} animationType="fade" transparent={true} statusBarTranslucent={true} onRequestClose={() => { if (!isLoading && !isForgotPasswordLoading) setLoginModalVisible(false); }}>
        {/* Android window already resizes for the keyboard (adjustResize);
            behavior="height" on top of that double-compensates and the
            centred modal oscillates up/down. iOS needs padding. */}
        <KeyboardAvoidingView style={styles.modalBackground} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
          <View style={styles.modalContainer}>
            <Text style={styles.modalTitle}>Login</Text>

            <Text style={styles.inputLabel}>Registration No / Email</Text>
            <TextInput style={styles.input} placeholder="Enter registration number or email" value={loginInput} onChangeText={setLoginInput} autoCapitalize="none"
            maxLength={INPUT_LIMITS.loginId}
          />

            <Text style={styles.inputLabel}>Password</Text>
            <View style={styles.passwordContainer}>
              <TextInput style={styles.passwordInput} placeholder="Enter password" value={password} onChangeText={setPassword} secureTextEntry={!passwordVisible}
              maxLength={INPUT_LIMITS.existingPassword}
            />
              <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
                <Ionicons name={passwordVisible ? 'eye-off' : 'eye'} size={24} color="#7452C2" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity 
              onPress={handleForgotPassword} 
              style={{ alignSelf: 'flex-end', marginBottom: 8, marginTop: -10, minHeight: 44, justifyContent: 'center', opacity: isForgotPasswordLoading || isLoading ? 0.5 : 1 }}
              disabled={isForgotPasswordLoading || isLoading}
            >
              <Text style={{ color: '#7452C2', fontSize: 15, fontWeight: '600', fontFamily: 'Tinos', textDecorationLine: 'underline' }}>
                {isForgotPasswordLoading ? 'Sending...' : 'Forgot Password?'}
              </Text>
            </TouchableOpacity>

            <View style={styles.modalButtonsRow}>
              <TouchableOpacity style={[styles.cancelButton, (isLoading || isForgotPasswordLoading) && { opacity: 0.5 }]} disabled={isLoading || isForgotPasswordLoading} onPress={() => { setLoginModalVisible(false); setLoginInput(''); setPassword(''); }}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmButton, (isLoading || isForgotPasswordLoading) && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isLoading || isForgotPasswordLoading} accessibilityState={{ disabled: isLoading || isForgotPasswordLoading, busy: isLoading }}>
                {isLoading && <ActivityIndicator size="small" color="#FBF8FE" />}
                <Text style={styles.confirmButtonText}>{isLoading ? 'Logging in...' : 'Login'}</Text>
              </TouchableOpacity>
            </View>
            <MedicalDisclaimer />
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  loaderContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { width: '100%', maxWidth: 400, aspectRatio: 400 / 250, maxHeight: 250, marginLeft: 5 },
  mainTitle: { textAlign: 'center', fontSize: 80, maxWidth: '100%', paddingHorizontal: 16, fontWeight: '600', color: '#7452C2', fontFamily: 'Agbalumo', letterSpacing: -1 },
  buttonContainer: { marginTop: 40, width: '80%', alignItems: 'center' },
  loginButton: { backgroundColor: '#7452C2', paddingVertical: 16, paddingHorizontal: 40, borderRadius: 25, marginBottom: 16, width: '100%', alignItems: 'center', shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 3.84, elevation: 5 },
  loginButtonText: { color: 'white', fontSize: 18, fontWeight: 'bold', fontFamily: 'Tinos' },
  signupButton: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#7452C2', paddingVertical: 16, paddingHorizontal: 40, borderRadius: 25, width: '100%', alignItems: 'center' },
  signupButtonText: { color: '#7452C2', fontSize: 18, fontWeight: 'bold', fontFamily: 'Tinos' },
  modalBackground: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  modalScrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24 },
  modalContainer: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 30, width: '90%', maxWidth: 400, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 10 },
  modalTitle: { fontSize: 24, fontWeight: 'bold', color: '#7452C2', textAlign: 'center', marginBottom: 20, fontFamily: 'Tinos' },
  inputLabel: { fontSize: 16, color: '#666', marginBottom: 8, fontFamily: 'Tinos' },
  input: { borderWidth: 2, borderColor: '#7452C2', borderRadius: 12, padding: 12, fontSize: 16, marginBottom: 16, fontFamily: 'Tinos', color: '#35215E' },
  passwordContainer: { position: 'relative', marginBottom: 20 },
  passwordInput: { borderWidth: 2, borderColor: '#7452C2', borderRadius: 12, padding: 12, paddingRight: 45, fontSize: 16, fontFamily: 'Tinos', color: '#35215E' },
  eyeIcon: { position: 'absolute', right: 12, top: 12, padding: 4 },
  modalButtonsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  cancelButton: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, flex: 0.45, justifyContent: 'center', minHeight: 48 },
  cancelButtonText: { color: '#7452C2', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
  confirmButton: { backgroundColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, flex: 0.45, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48 },
  confirmButtonText: { color: 'white', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
});
