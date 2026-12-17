// Settings section: opt-in authenticator-app MFA (TOTP).
// Enroll -> scan QR (or type the secret) -> enter 6-digit code to turn
// on. Turning off needs the account password and a fresh 6-digit code.
import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Colors } from '@/constants/Colors';
import { recordAudit } from '@/lib/integrity';
import { supabase } from '@/lib/supabase';
import {
  disableMfa, getMfaState, startMfaEnrollment, verifyMfaCode,
  type MfaEnrollment, type MfaFactor,
} from '@/lib/mfa';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { scheduleAutoFocus, useAutoFocusInput } from '@/lib/useAutoFocusInput';

const inputStyle = {
  borderWidth: 1, borderColor: Colors.border, borderRadius: 16, paddingHorizontal: 16,
  minHeight: 56, color: Colors.text, backgroundColor: Colors.white, marginBottom: 10,
  fontSize: 18, letterSpacing: 4, textAlign: 'center' as const,
};
const buttonStyle = {
  backgroundColor: Colors.buttonPrimary, borderRadius: 16, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 12, paddingHorizontal: 12,
};
const ghostButtonStyle = {
  ...buttonStyle, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.border,
};

export function MfaSettingsSection() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [showDisable, setShowDisable] = useState(false);
  const [password, setPassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const enrollCodeRef = useRef<TextInput | null>(null);
  const disablePasswordRef = useRef<TextInput | null>(null);
  const disableCodeRef = useRef<TextInput | null>(null);
  // Turn-off mein aakhri focus wala box yaad rakho: authenticator
  // app se code lekar wapas aane par cursor code box mein hi rahe,
  // password par wapas na jaaye.
  const [disableFocusTarget, setDisableFocusTarget] = useState<'password' | 'code'>('password');

  // Setup/turn-off khulte hi keyboard apne aap khule aur cursor
  // seedha pehle box mein blink kare. Authenticator app se wapas
  // aane par bhi hook dobara focus karta hai.
  useAutoFocusInput(enrollCodeRef, Boolean(enrollment));
  useAutoFocusInput(
    disableFocusTarget === 'code' ? disableCodeRef : disablePasswordRef,
    showDisable,
  );

  const refresh = useCallback(async () => {
    const state = await getMfaState();
    if (state.error) {
      // Keep any factors already known and surface the failure: an
      // unknown status must not render as "no authenticator, set one
      // up" when a verified factor may already exist.
      setLoadError(state.error);
    } else {
      setLoadError(null);
      setFactors(state.factors);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const verified = factors.find((f) => f.status === 'verified');

  const beginEnroll = async () => {
    setBusy(true);
    try {
      const result = await startMfaEnrollment();
      if (!result.ok) { Alert.alert('Authenticator', result.error); return; }
      setEnrollment(result.enrollment);
      setCode('');
    } finally { setBusy(false); }
  };

  const confirmEnroll = async () => {
    if (!enrollment) return;
    setBusy(true);
    try {
      const result = await verifyMfaCode(enrollment.factorId, code);
      if (!result.ok) {
        // Galat code wala popup band hote hi keyboard + cursor code
        // box mein wapas, taaki naya code turant dala ja sake.
        Alert.alert('Check code', result.error, [{
          text: 'OK',
          onPress: () => scheduleAutoFocus(() => enrollCodeRef.current?.focus()),
        }]);
        return;
      }
      void recordAudit('mfa.enroll', 'auth_factor', enrollment.factorId);
      setEnrollment(null);
      setCode('');
      await refresh();
      Alert.alert('Authenticator on', 'From now on, signing in will also ask for the 6-digit code.');
    } finally { setBusy(false); }
  };

  const confirmDisable = async () => {
    if (!verified) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) { Alert.alert('Authenticator', 'Please sign in again.'); return; }
      const result = await disableMfa({ email, password, factorId: verified.id, code: disableCode });
      if (!result.ok) {
        Alert.alert('Authenticator', result.error, [{
          text: 'OK',
          onPress: () => scheduleAutoFocus(() => disableCodeRef.current?.focus()),
        }]);
        return;
      }
      void recordAudit('mfa.unenroll', 'auth_factor', verified.id);
      setShowDisable(false);
      setPassword('');
      setDisableCode('');
      await refresh();
      Alert.alert('Authenticator off', 'Signing in will only ask for your password.');
    } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ color: Colors.text, fontWeight: '700', fontSize: 16, marginBottom: 6 }}>
        Authenticator app (extra security)
      </Text>
      <Text style={{ color: Colors.textSecondary, marginBottom: 12, lineHeight: 20 }}>
        Add a 6-digit code from an authenticator app (Google Authenticator, Microsoft
        Authenticator, etc.) on top of your password when you sign in.
      </Text>

      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading authenticator status" />
      ) : loadError && !verified && !enrollment ? (
        <>
          <Text style={{ color: Colors.error, marginBottom: 12, lineHeight: 20 }}>
            {loadError} Your authenticator may already be on — please try again before setting up a new one.
          </Text>
          <TouchableOpacity style={buttonStyle} disabled={busy}
            onPress={() => { setLoading(true); void refresh(); }}
            accessibilityRole="button" accessibilityLabel="Retry loading authenticator status">
            <Text style={{ color: Colors.white, fontWeight: '700' }}>Retry</Text>
          </TouchableOpacity>
        </>
      ) : verified && !enrollment ? (
        <>
          <Text style={{ color: Colors.success, fontWeight: '600', marginBottom: 12 }}>
            Authenticator is ON for this account.
          </Text>
          {loadError ? (
            <Text style={{ color: Colors.error, marginBottom: 12, lineHeight: 20 }}>{loadError}</Text>
          ) : null}
          {showDisable ? (
            <>
              <TextInput
                ref={disablePasswordRef}
                autoFocus
                showSoftInputOnFocus
                returnKeyType="next"
                onFocus={() => setDisableFocusTarget('password')}
                onSubmitEditing={() => disableCodeRef.current?.focus()}
                cursorColor={Colors.primary}
                style={{ ...inputStyle, letterSpacing: 0, textAlign: 'left', fontSize: 16 }}
                placeholder="Enter your password to turn it off"
                placeholderTextColor={Colors.textLight}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                maxLength={INPUT_LIMITS.existingPassword}
                accessibilityLabel="Password to turn off authenticator"
              />
              <TextInput
                ref={disableCodeRef}
                showSoftInputOnFocus
                selectTextOnFocus
                onFocus={() => setDisableFocusTarget('code')}
                cursorColor={Colors.primary}
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                style={inputStyle}
                placeholder="6-digit code"
                placeholderTextColor={Colors.textLight}
                value={disableCode}
                onChangeText={(t) => setDisableCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                accessibilityLabel="Authenticator code to turn off authenticator"
              />
              <TouchableOpacity style={buttonStyle} disabled={busy || !password.trim() || disableCode.length !== 6}
                onPress={() => void confirmDisable()}
                accessibilityRole="button" accessibilityLabel="Confirm turning off authenticator">
                <Text style={{ color: Colors.white, fontWeight: '700' }}>{busy ? 'Please wait...' : 'Turn off authenticator'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={ghostButtonStyle} disabled={busy}
                onPress={() => { setShowDisable(false); setPassword(''); setDisableCode(''); setDisableFocusTarget('password'); }}
                accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={{ color: Colors.primary, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity style={ghostButtonStyle} disabled={busy} onPress={() => { setDisableFocusTarget('password'); setShowDisable(true); }}
              accessibilityRole="button" accessibilityLabel="Turn off authenticator">
              <Text style={{ color: Colors.error, fontWeight: '700' }}>Turn off authenticator</Text>
            </TouchableOpacity>
          )}
        </>
      ) : enrollment ? (
        <>
          <Text style={{ color: Colors.text, marginBottom: 10, lineHeight: 20 }}>
            1. Scan this QR code with your authenticator app, or type the secret key below.
            {'\n'}2. Enter the 6-digit code it shows.
          </Text>
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <SvgXml xml={enrollment.qrCodeSvg} width={180} height={180} />
          </View>
          <TouchableOpacity
            onPress={() => { void Clipboard.setStringAsync(enrollment.secret); Alert.alert('Copied', 'Secret key copied.'); }}
            accessibilityRole="button" accessibilityLabel="Copy secret key"
            style={{ marginBottom: 12 }}>
            <Text style={{ color: Colors.textSecondary, textAlign: 'center' }}>Secret key (tap to copy)</Text>
            <Text selectable style={{ color: Colors.text, fontWeight: '700', textAlign: 'center', letterSpacing: 1 }}>
              {enrollment.secret}
            </Text>
          </TouchableOpacity>
          <TextInput
            ref={enrollCodeRef}
            autoFocus
            showSoftInputOnFocus
            selectTextOnFocus
            cursorColor={Colors.primary}
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            style={inputStyle}
            placeholder="6-digit code"
            placeholderTextColor={Colors.textLight}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            accessibilityLabel="Authenticator code"
          />
          <TouchableOpacity style={buttonStyle} disabled={busy || code.length !== 6}
            onPress={() => void confirmEnroll()}
            accessibilityRole="button" accessibilityLabel="Verify code and turn on authenticator">
            <Text style={{ color: Colors.white, fontWeight: '700' }}>{busy ? 'Please wait...' : 'Verify and turn on'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ghostButtonStyle} disabled={busy}
            onPress={() => { setEnrollment(null); setCode(''); }}
            accessibilityRole="button" accessibilityLabel="Cancel authenticator setup">
            <Text style={{ color: Colors.primary, fontWeight: '700' }}>Cancel</Text>
          </TouchableOpacity>
        </>
      ) : (
        <TouchableOpacity style={buttonStyle} disabled={busy} onPress={() => void beginEnroll()}
          accessibilityRole="button" accessibilityLabel="Set up authenticator app">
          <Text style={{ color: Colors.white, fontWeight: '700' }}>{busy ? 'Please wait...' : 'Set up authenticator app'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
