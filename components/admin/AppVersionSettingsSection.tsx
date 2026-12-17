import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Colors } from '@/constants/Colors';
import { Alert } from '@/lib/appAlert';
import {
  currentAppVersion,
  fetchAppVersionConfig,
  saveAppVersionConfig,
  validateAppVersionInput,
} from '@/lib/appUpdate';

// Admin panel se Play Store update setting: latest version code
// badhane par purane app ko update banner milega, minimum version
// badhane par usse purane app force update screen par ruk jayenge.
// Database wala kaam (app_version table) chalne se pehle ye section
// saaf bata deta hai ki setting abhi save nahi hogi.
export function AppVersionSettingsSection() {
  const current = currentAppVersion();
  const [latest, setLatest] = useState(String(current.code));
  const [minimum, setMinimum] = useState('16');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tableReady, setTableReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const config = await fetchAppVersionConfig();
      if (cancelled) return;
      if (config) {
        setLatest(String(config.latestVersionCode));
        setMinimum(String(config.minSupportedVersionCode));
        setMessage(config.updateMessage ?? '');
        setTableReady(true);
      } else {
        setTableReady(false);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    const validated = validateAppVersionInput({
      latestVersionCode: latest,
      minSupportedVersionCode: minimum,
      updateMessage: message,
      currentVersionCode: current.code,
    });
    if (!validated.ok) {
      Alert.alert('App Update Setting', validated.message);
      return;
    }
    setSaving(true);
    try {
      const result = await saveAppVersionConfig(validated.config);
      if (result.ok) {
        setTableReady(true);
        setLatest(String(result.config.latestVersionCode));
        setMinimum(String(result.config.minSupportedVersionCode));
        setMessage(result.config.updateMessage ?? '');
        Alert.alert('App Update Setting', 'Setting save ho gayi. Purane app ko ab update ka sandesh milega.');
      } else {
        Alert.alert('App Update Setting', result.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>App Update Setting</Text>
      <Text style={styles.help}>
        Is phone ka version {current.name} (code {current.code}) hai. Naya version Play Store par
        jaane ke baad yahan latest code badha do, purane app ko update banner milega. Minimum
        code se purana app band hokar sirf update maangega, isliye minimum 2-3 update ke baad
        hi badhana.
      </Text>
      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading app update setting" />
      ) : (
        <>
          {tableReady === false ? (
            <Text style={styles.note}>
              Database wala kaam abhi nahi chala hai, isliye ye setting abhi save nahi hogi.
              Wo chal jaane ke baad yahi se set ho jayegi.
            </Text>
          ) : null}
          <Text style={styles.label}>Latest version code</Text>
          <TextInput
            value={latest}
            onChangeText={(text) => setLatest(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="20"
            accessibilityLabel="Latest version code"
            style={styles.input}
          />
          <Text style={styles.label}>Minimum version code</Text>
          <TextInput
            value={minimum}
            onChangeText={(text) => setMinimum(text.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="16"
            accessibilityLabel="Minimum version code"
            style={styles.input}
          />
          <Text style={styles.label}>Update message (optional)</Text>
          <TextInput
            value={message}
            onChangeText={(text) => setMessage(text.slice(0, 300))}
            placeholder="Naya version aa gaya hai, update kar lo."
            accessibilityLabel="Update message"
            multiline
            style={[styles.input, styles.messageInput]}
          />
          <TouchableOpacity
            onPress={() => { void save(); }}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Save app update setting"
            style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          >
            <Text style={styles.saveButtonText}>{saving ? 'Saving...' : 'Save Setting'}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 20,
    padding: 16,
  },
  title: { color: Colors.text, fontSize: 17, fontWeight: 'bold', marginBottom: 6 },
  help: { color: Colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  note: {
    color: Colors.primaryDeep,
    backgroundColor: Colors.sunGlowSoft,
    borderRadius: 12,
    padding: 10,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
    overflow: 'hidden',
  },
  label: { color: Colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
    borderRadius: 14,
    backgroundColor: Colors.backgroundLight,
    color: Colors.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 14,
    minHeight: 48,
  },
  messageInput: { minHeight: 72, textAlignVertical: 'top' },
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: 25,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: 'bold' },
});
