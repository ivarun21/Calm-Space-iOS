import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import { CRISIS_HELPLINES, crisisHelplineTelUrl } from '@/lib/crisisHelplines';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import {
  currentAppVersion,
  decideAppUpdate,
  fetchAppVersionConfig,
  isUpdateSnoozed,
  openPlayStore,
  readUpdateSnooze,
  snoozeUpdate,
  type AppUpdateDecision,
} from '@/lib/appUpdate';

// App khulte hi (aur wapas foreground aane par) Play Store update
// check. Naya version ho to upar sundar banner, Update button seedha
// Play Store le jata hai, Later se ek din chup. Version bahut purana
// ho to poori screen force update ki, lekin SOS helpline number
// wahan bhi dikhte hain taaki emergency mein koi fase nahi. Check
// fail ho to kuch nahi dikhta, app normal chalta hai.
export default function AppUpdateGate() {
  const insets = useSafeAreaInsets();
  const [decision, setDecision] = useState<AppUpdateDecision>({ kind: 'none' });
  const [dismissed, setDismissed] = useState(false);
  const checkingRef = useRef(false);

  const check = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    try {
      const config = await fetchAppVersionConfig();
      const next = decideAppUpdate(currentAppVersion().code, config);
      if (next.kind === 'optional') {
        const snooze = await readUpdateSnooze();
        if (isUpdateSnoozed(snooze, next.config.latestVersionCode, Date.now())) {
          setDecision({ kind: 'none' });
          return;
        }
      }
      setDismissed(false);
      setDecision(next);
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  if (decision.kind === 'none' || dismissed) return null;
  const { config } = decision;
  const message = config.updateMessage
    || (decision.kind === 'force'
      ? 'Ye version ab nahi chalega. Aage badhne ke liye Calm Space ko Play Store se update karo.'
      : 'Calm Space ka naya version aa gaya hai. Behtar experience ke liye update kar lo.');

  if (decision.kind === 'optional') {
    return (
      <View
        style={[styles.bannerWrap, { top: insets.top + 10 }]}
        accessibilityRole="alert"
        accessibilityLabel="Update available"
      >
        <LinearGradient
          colors={[Colors.sunGlowSoft, Colors.accentLight]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.banner}
        >
          <View style={styles.bannerIcon}>
            <Ionicons name="cloud-download-outline" size={22} color={Colors.primaryDeep} />
          </View>
          <View style={styles.bannerTextWrap}>
            <Text style={styles.bannerTitle}>Update available</Text>
            <Text style={styles.bannerText} numberOfLines={3}>{message}</Text>
            <View style={styles.bannerButtons}>
              <TouchableOpacity
                onPress={() => { void openPlayStore(); }}
                accessibilityRole="button"
                accessibilityLabel="Update Calm Space on Play Store"
                style={styles.updateButtonSmall}
              >
                <Text style={styles.updateButtonSmallText}>Update</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setDismissed(true);
                  void snoozeUpdate(config.latestVersionCode);
                }}
                accessibilityRole="button"
                accessibilityLabel="Update later"
                style={styles.laterButton}
              >
                <Text style={styles.laterButtonText}>Later</Text>
              </TouchableOpacity>
            </View>
          </View>
        </LinearGradient>
      </View>
    );
  }

  // Force update: app aage nahi badhega, sirf Update button aur
  // emergency helpline. Koi Later nahi.
  return (
    <View style={styles.forceWrap} accessibilityRole="alert" accessibilityLabel="Please update Calm Space">
      <ScrollView
        contentContainerStyle={[
          styles.forceContent,
          { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={[Colors.sunGlowSoft, Colors.accentLight, Colors.secondaryLight]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.forceCard}
        >
          <View style={styles.forceIcon}>
            <Ionicons name="cloud-download-outline" size={40} color={Colors.primaryDeep} />
          </View>
          <Text style={styles.forceTitle}>Please update Calm Space</Text>
          <Text style={styles.forceText}>{message}</Text>
          <TouchableOpacity
            onPress={() => { void openPlayStore(); }}
            accessibilityRole="button"
            accessibilityLabel="Update Calm Space on Play Store"
            style={styles.updateButton}
          >
            <Ionicons name="logo-google-playstore" size={20} color="#FFFFFF" />
            <Text style={styles.updateButtonText}>Update on Play Store</Text>
          </TouchableOpacity>
        </LinearGradient>

        <Text style={styles.helplineHeading}>Emergency mein madad</Text>
        {CRISIS_HELPLINES.map((helpline) => (
          <TouchableOpacity
            key={helpline.id}
            onPress={() => { void openExternalUrl(crisisHelplineTelUrl(helpline)); }}
            accessibilityRole="button"
            accessibilityLabel={`Call ${helpline.name} on ${helpline.displayNumber}`}
            style={styles.helplineRow}
          >
            <View style={styles.helplineIcon}>
              <Ionicons name="call" size={18} color={Colors.primaryDeep} />
            </View>
            <View style={styles.helplineTextWrap}>
              <Text style={styles.helplineName}>{helpline.name}</Text>
              <Text style={styles.helplineDesc}>{helpline.description}</Text>
            </View>
            <Text style={styles.helplineNumber}>{helpline.displayNumber}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bannerWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 10000,
    elevation: 14,
  },
  banner: {
    flexDirection: 'row',
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
    padding: 14,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  bannerIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextWrap: { flex: 1 },
  bannerTitle: { color: Colors.text, fontSize: 16, fontWeight: 'bold' },
  bannerText: { color: Colors.textSecondary, fontSize: 13, marginTop: 2, lineHeight: 18 },
  bannerButtons: { flexDirection: 'row', gap: 10, marginTop: 10 },
  updateButtonSmall: {
    backgroundColor: Colors.primary,
    borderRadius: 25,
    paddingVertical: 9,
    paddingHorizontal: 22,
    minHeight: 40,
    justifyContent: 'center',
  },
  updateButtonSmallText: { color: '#FFFFFF', fontSize: 14, fontWeight: 'bold' },
  laterButton: {
    borderRadius: 25,
    paddingVertical: 9,
    paddingHorizontal: 18,
    minHeight: 40,
    justifyContent: 'center',
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
  },
  laterButtonText: { color: Colors.primaryDeep, fontSize: 14, fontWeight: 'bold' },
  forceWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10001,
    elevation: 16,
    backgroundColor: Colors.backgroundLight,
  },
  forceContent: { paddingHorizontal: 20, flexGrow: 1, justifyContent: 'center' },
  forceCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
    padding: 24,
    alignItems: 'center',
  },
  forceIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  forceTitle: { color: Colors.text, fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
  forceText: {
    color: Colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  updateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 25,
    paddingVertical: 14,
    paddingHorizontal: 28,
    minHeight: 52,
    justifyContent: 'center',
  },
  updateButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  helplineHeading: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 24,
    marginBottom: 10,
  },
  helplineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    minHeight: 56,
  },
  helplineIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.sunGlowSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helplineTextWrap: { flex: 1 },
  helplineName: { color: Colors.text, fontSize: 15, fontWeight: 'bold' },
  helplineDesc: { color: Colors.textSecondary, fontSize: 12, marginTop: 1 },
  helplineNumber: { color: Colors.primaryDeep, fontSize: 16, fontWeight: 'bold' },
});
