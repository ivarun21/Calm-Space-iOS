// Deletion gate: export first, then password re-auth + typed DELETE.
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { deletionGateReady } from '@/lib/accountSettings';
import { reauthFailureMessage } from '@/lib/accountDeletion';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';

interface Props {
  visible: boolean;
  email: string | null | undefined;
  onClose: () => void;
  onExport: () => Promise<void>;
  onConfirmed: () => void;
}

export function DeleteAccountGate({ visible, email, onClose, onExport, onConfirmed }: Props) {
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  // No email means the password cannot be re-verified: the button must
  // stay disabled (with the message below), not look ready and do nothing.
  const ready = deletionGateReady(typed, password) && password.trim().length > 0 && !!email && !busy && !exporting;

  const clearAndClose = () => {
    setTyped(''); setPassword('');
    onClose();
  };

  // Also clear if the parent closes the gate some other way, so a typed
  // DELETE/password never survives into the next time it opens.
  useEffect(() => {
    if (!visible) { setTyped(''); setPassword(''); }
  }, [visible]);

  const exportFirst = async () => {
    if (exporting || busy) return;
    setExporting(true);
    try {
      await onExport();
    } catch {
      Alert.alert('Export failed', 'Your data could not be exported. Please try again before deleting.');
    } finally { setExporting(false); }
  };

  const confirm = async () => {
    if (!ready || !email) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { Alert.alert('Password not verified', reauthFailureMessage(error.code)); return; }
      setTyped(''); setPassword('');
      onClose();
      onConfirmed();
    } catch {
      Alert.alert('Password not verified', 'Your password could not be verified. Please check your connection and try again.');
    } finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={clearAndClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay, padding: 16 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={{ backgroundColor: Colors.white, borderRadius: 20, padding: 20, width: '100%', maxWidth: 420, maxHeight: '90%' }}>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={{ fontSize: 18, fontWeight: 'bold', color: Colors.error, marginBottom: 8 }}>Delete account & data?</Text>
          <Text style={{ color: Colors.textSecondary, marginBottom: 14 }}>
            This permanently deletes your account and associated data. Export your data first if you want a copy.
          </Text>
          <TouchableOpacity onPress={() => { void exportFirst(); }} disabled={exporting || busy}
            accessibilityRole="button" accessibilityLabel="Export my data before deleting"
            accessibilityState={{ disabled: exporting || busy, busy: exporting }}
            style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 14, opacity: exporting || busy ? 0.6 : 1 }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>{exporting ? 'Exporting...' : 'Export my data first'}</Text>
          </TouchableOpacity>
          {!email && (
            <Text style={{ color: Colors.error, marginBottom: 14 }}>
              We could not find the email for this account, so your password cannot be verified here. Sign out and back in, then try deleting again.
            </Text>
          )}
          <TextInput value={password} onChangeText={setPassword} secureTextEntry maxLength={INPUT_LIMITS.existingPassword}
            placeholder="Your password" placeholderTextColor={Colors.textLight} accessibilityLabel="Account password"
            style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: Colors.text, marginBottom: 10 }} />
          <TextInput value={typed} onChangeText={(t) => setTyped(t.toUpperCase().replace(/\s/g, ''))} autoCapitalize="characters" autoCorrect={false} maxLength={10}
            placeholder="Type DELETE to confirm" placeholderTextColor={Colors.textLight} accessibilityLabel="Type DELETE to confirm"
            style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: Colors.text, marginBottom: 14 }} />
          <TouchableOpacity onPress={() => { void confirm(); }} disabled={!ready}
            accessibilityRole="button" accessibilityLabel="Delete everything" accessibilityState={{ disabled: !ready, busy }}
            style={{ backgroundColor: ready ? Colors.error : Colors.buttonDisabled, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
            <Text style={{ color: ready ? Colors.white : Colors.textSecondary, fontWeight: 'bold' }}>Delete everything</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={clearAndClose} accessibilityRole="button" accessibilityLabel="Cancel deletion"
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Cancel</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
