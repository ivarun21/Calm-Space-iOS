// Settings section: passkey status. Same section for student, expert
// and admin. While the platform pieces are missing (see lib/passkey.ts)
// this explains the status plainly instead of showing a broken button.
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { isPasskeyAvailable, registerPasskey } from '@/lib/passkey';
import { Alert } from '@/lib/appAlert';

const buttonStyle = {
  backgroundColor: Colors.buttonPrimary, borderRadius: 16, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const,
  marginBottom: 12, paddingHorizontal: 12,
};

export function PasskeySettingsSection() {
  const [busy, setBusy] = useState(false);
  const available = isPasskeyAvailable();

  const beginRegister = async () => {
    setBusy(true);
    try {
      const result = await registerPasskey();
      Alert.alert(
        result.ok ? 'Passkey added' : 'Passkey',
        result.ok
          ? 'Now sign in with fingerprint or face.'
          : result.error,
      );
    } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ color: Colors.text, fontWeight: '700', fontSize: 16, marginBottom: 6 }}>
        Passkey
      </Text>
      <Text style={{ color: Colors.textSecondary, marginBottom: 12, lineHeight: 20 }}>
        {available
          ? 'Sign in with fingerprint or face. No password needed.'
          : 'Coming soon. Sign in with your password as usual.'}
      </Text>
      {available ? (
        <TouchableOpacity style={buttonStyle} disabled={busy}
          onPress={() => void beginRegister()}
          accessibilityRole="button" accessibilityLabel="Add a passkey">
          <Text style={{ color: Colors.white, fontWeight: '700' }}>
            {busy ? 'Please wait...' : 'Add a passkey'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
