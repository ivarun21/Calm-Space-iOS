import { logger } from '@/lib/logger';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { toolkitGratitudeKey, unifiedGratitudeKey, legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { mergeGratitudeEntries, parseGratitudeEntries } from '@/lib/journalEntries';
import { fetchRemoteJournal, syncGratitudeDay } from '@/lib/journalSync';
import { getLocalDateKey } from '@/lib/moodSafety';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';

const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface GratitudeEntry {
  id: string;
  date: string;
  items: string[];
  timestamp: string;
}

// Treat local files as untrusted: old/corrupt data must not crash the screen.
function parseEntries(raw: string): GratitudeEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is GratitudeEntry =>
      typeof entry === 'object' && entry !== null &&
      typeof entry.id === 'string' && typeof entry.date === 'string' &&
      typeof entry.timestamp === 'string' &&
      Array.isArray(entry.items) && entry.items.every((item: unknown) => typeof item === 'string'));
  } catch {
    return [];
  }
}

export default function ThreeMinuteGratitude() {
  const router = useRouter();
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const { data: profile } = useProfile(userId);
  const activeUserRef = useRef(userId);
  activeUserRef.current = userId;
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const legacyImportOfferedForRef = useRef<string | null>(null);
  const [gratitudeInputs, setGratitudeInputs] = useState(['', '', '']);
  const [gratitudeEntries, setGratitudeEntries] = useState<GratitudeEntry[]>([]);
  const [gratitudeSaved, setGratitudeSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const saveInFlight = useRef(false);
  // True when the server copy could not be fetched: saving then
  // could overwrite an unseen server entry, so re-check first.
  const remoteUnknownRef = useRef(false);
  const navigationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [timeRemaining, setTimeRemaining] = useState(180); // 3 minutes in seconds
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');

  // Pause the countdown while the app is backgrounded so it does not
  // silently run down (or jump) behind the user's back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => {
      setIsScreenFocused(false);
      if (navigationTimeoutRef.current) {
        clearTimeout(navigationTimeoutRef.current);
        navigationTimeoutRef.current = null;
      }
    };
  }, []));

  // Prefill today's saved entry (only into untouched inputs) so saving
  // again edits it instead of silently replacing it with blanks.
  const prefillTodaysEntry = useCallback((entries: GratitudeEntry[]) => {
    const todaysEntry = entries.find((entry) => entry.date === getLocalDateKey());
    if (!todaysEntry) return;
    setGratitudeInputs((current) =>
      current.every((item) => item.trim() === '')
        ? [todaysEntry.items[0] ?? '', todaysEntry.items[1] ?? '', todaysEntry.items[2] ?? '']
        : current);
  }, []);

  // Never read a stale shared registration number as an account identity.
  // Data is loaded only for the authenticated account; account switching
  // immediately hides the previous user's entries. This effect depends
  // only on the account, so a late profile fetch cannot wipe typed text
  // or reset a running timer.
  useEffect(() => {
    let mounted = true;
    setLoadedUserId(null);
    setLoadFailed(false);
    setGratitudeEntries([]);
    setGratitudeInputs(['', '', '']);
    setGratitudeSaved(false);
    setIsSaving(false);
    setIsTimerRunning(false);
    setTimeRemaining(180);
    legacyImportOfferedForRef.current = null;
    remoteUnknownRef.current = false;
    if (navigationTimeoutRef.current) {
      clearTimeout(navigationTimeoutRef.current);
      navigationTimeoutRef.current = null;
    }
    if (!userId) return () => { mounted = false; };

    const load = async () => {
      try {
        const [unifiedRaw, toolkitRaw] = await AsyncStorage.multiGet([
          unifiedGratitudeKey(userId), toolkitGratitudeKey(userId),
        ]).then((rows) => rows.map(([, v]) => v));
        if (!mounted || activeUserRef.current !== userId) return;
        // One gratitude store: merge journal + old toolkit entries, lose none.
        const localEntries = mergeGratitudeEntries(
          parseGratitudeEntries(unifiedRaw), parseGratitudeEntries(toolkitRaw),
        );
        // The server copy must join before any save, or a save here
        // would overwrite a newer entry from another device unseen.
        let entries = localEntries;
        try {
          const remote = await fetchRemoteJournal(userId);
          if (!mounted || activeUserRef.current !== userId) return;
          entries = mergeGratitudeEntries(localEntries, remote.gratitude);
          remoteUnknownRef.current = false;
        } catch {
          if (!mounted || activeUserRef.current !== userId) return;
          remoteUnknownRef.current = true;
        }
        await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(entries));
        await AsyncStorage.removeItem(toolkitGratitudeKey(userId));
        setGratitudeEntries(entries);
        prefillTodaysEntry(entries);
        setLoadedUserId(userId);
      } catch {
        if (mounted && activeUserRef.current === userId) {
          setLoadedUserId(null);
          setLoadFailed(true);
        }
      }
    };
    void load();
    return () => { mounted = false; };
  }, [userId, loadRetryNonce, prefillTodaysEntry]);

  // Legacy notes are never imported silently. Only offer import for the
  // registration number belonging to this user's fetched profile, and
  // only once per account. This never resets inputs or the timer.
  useEffect(() => {
    let mounted = true;
    if (!userId || loadedUserId !== userId || gratitudeEntries.length > 0) {
      return () => { mounted = false; };
    }
    if (!profile || profile.id !== userId ||
        !Number.isSafeInteger(Number(profile.registration_number))) {
      return () => { mounted = false; };
    }
    if (legacyImportOfferedForRef.current === userId) {
      return () => { mounted = false; };
    }
    legacyImportOfferedForRef.current = userId;

    const scopedKey = unifiedGratitudeKey(userId);
    const legacyKey = legacyToolkitGratitudeKey(String(profile.registration_number));
    const offer = async () => {
      try {
        if (parseGratitudeEntries(await AsyncStorage.getItem(scopedKey)).length > 0) return;
        const legacyValue = await AsyncStorage.getItem(legacyKey);
        if (!legacyValue || !mounted || activeUserRef.current !== userId) return;
        const legacyEntries = parseEntries(legacyValue);
        if (!legacyEntries.length) return;

        Alert.alert(
          'Older gratitude entries found',
          'This account has older locally saved gratitude entries. Import them only if they belong to you.',
          [
            { text: 'Not mine', style: 'cancel' },
            { text: 'Import my entries', onPress: () => {
              void (async () => {
                try {
                  if (!mounted || activeUserRef.current !== userId) return;
                  if (parseGratitudeEntries(await AsyncStorage.getItem(scopedKey)).length > 0) return;
                  const existing = await AsyncStorage.getItem(legacyKey);
                  if (!existing) return;
                  const validated = parseEntries(existing);
                  if (!validated.length || !mounted || activeUserRef.current !== userId) return;
                  await AsyncStorage.setItem(scopedKey, JSON.stringify(validated));
                  // Only delete legacy copy after successful scoped write.
                  await AsyncStorage.removeItem(legacyKey);
                  if (mounted && activeUserRef.current === userId) {
                    setGratitudeEntries(validated);
                    prefillTodaysEntry(validated);
                  }
                } catch {
                  Alert.alert('Import failed', 'Older entries were not intentionally discarded. Please try again.');
                }
              })();
            } },
          ]
        );
      } catch {
        // Legacy import is optional; failing to offer it must not break
        // the screen or disturb anything the user has typed.
      }
    };
    void offer();
    return () => { mounted = false; };
  }, [userId, loadedUserId, gratitudeEntries.length, profile?.id, profile?.registration_number, prefillTodaysEntry]);

  useEffect(() => {
    if (!isScreenFocused || !isAppActive) return;
    if (isTimerRunning && timeRemaining > 0) {
      const timer = setTimeout(() => {
        setTimeRemaining(prev => Math.max(0, prev - 1));
      }, 1000);
      return () => clearTimeout(timer);
    }
    if (isTimerRunning && timeRemaining === 0) {
      setIsTimerRunning(false);
    }
  }, [isTimerRunning, timeRemaining, isScreenFocused, isAppActive]);



  const saveGratitudeEntry = async () => {
    if (saveInFlight.current || gratitudeSaved) return;
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) {
      Alert.alert('Unable to save', 'Your account data is still loading. Please try again.');
      return;
    }

    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    for (const item of gratitudeInputs) {
      const check = validateText(item, { label: 'Gratitude item', maxLength: INPUT_LIMITS.gratitudeItem, required: false });
      if (!check.ok) { Alert.alert('Unable to save', check.error); return; }
    }

    // If the server copy was never fetched, check it now; saving
    // blind could overwrite a newer entry from another device.
    let baseEntries = gratitudeEntries;
    if (remoteUnknownRef.current) {
      try {
        const remote = await fetchRemoteJournal(userId);
        if (activeUserRef.current !== userId) return;
        baseEntries = mergeGratitudeEntries(gratitudeEntries, remote.gratitude);
        setGratitudeEntries(baseEntries);
        remoteUnknownRef.current = false;
      } catch {
        Alert.alert('Unable to save', 'We could not check your saved entries, so nothing was overwritten. Please try again when you are back online.');
        return;
      }
    }

    const today = getLocalDateKey();
    const existing = baseEntries.find((entry) => entry.date === today);
    // The screen edits only the first 3 items; keep any beyond that.
    const nextItems = [
      ...gratitudeInputs.map(item => item.trim()).filter(item => item !== ''),
      ...(existing?.items.slice(3) ?? []),
    ];
    const isUnchanged = !!existing &&
      existing.items.length === nextItems.length &&
      existing.items.every((item, index) => item === nextItems[index]);
    if (existing && !isUnchanged) {
      Alert.alert(
        "Replace today's entry?",
        'You already saved a gratitude entry today. Saving will replace it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: () => { void writeGratitudeEntry(today, baseEntries); } },
        ],
      );
      return;
    }
    await writeGratitudeEntry(today, baseEntries);
  };

  const writeGratitudeEntry = async (today: string, baseEntries: GratitudeEntry[] = gratitudeEntries) => {
    if (saveInFlight.current || gratitudeSaved) return;
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) return;
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    saveInFlight.current = true;
    setIsSaving(true);

    const existing = baseEntries.find((entry) => entry.date === today);
    const newEntry: GratitudeEntry = {
      id: Date.now().toString(),
      date: today,
      items: [
        ...gratitudeInputs.map(item => item.trim()).filter(item => item !== ''),
        ...(existing?.items.slice(3) ?? []),
      ],
      timestamp: new Date().toISOString()
    };

    const updated = [newEntry, ...baseEntries.filter(e => e.date !== today)];

    try {
      await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(updated));
      await syncGratitudeDay(userId, newEntry);
      if (activeUserRef.current !== userId) return;
      setGratitudeEntries(updated);
      setGratitudeSaved(true);
      setIsTimerRunning(false);
      navigationTimeoutRef.current = setTimeout(() => {
        navigationTimeoutRef.current = null;
        if (activeUserRef.current === userId) router.back();
      }, 1500);
    } catch (error) {
      logger.error('Error saving gratitude entry:', error);
      Alert.alert('Save failed', 'Could not save your entry. Your text is still here; please try again.');
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const startTimer = () => {
    setIsTimerRunning(true);
    setTimeRemaining(180);
  };

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds < 10 ? '0' : ''}${remainingSeconds}`;
  };

  const canSave = userId !== null && loadedUserId === userId &&
    gratitudeInputs.some(item => item.trim() !== '') && !gratitudeSaved && !isSaving;

  if (loadFailed && userId && !authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ textAlign: 'center', marginBottom: 16 }}>
          Unable to load your gratitude entries safely. Please try again.
        </Text>
        <TouchableOpacity
          onPress={() => setLoadRetryNonce((nonce) => nonce + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading gratitude entries"
          style={{ backgroundColor: '#C3A6E8', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 25, minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16 }}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (authLoading || !userId || loadedUserId !== userId) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text>{authLoading || userId ? 'Loading gratitude...' : 'Sign in to view your gratitude entries.'}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.gradientBackground} />

      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
  <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>3-Minute Gratitude</Text>
      </View>

      {/* Edge-to-edge Android: window resize nahi hoti, isliye chat wala
          manual keyboard inset — poora scroll area keyboard ke upar. */}
      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.content} contentContainerStyle={[styles.contentContainer, { paddingBottom: scrollPaddingAboveKeyboard(32, keyboardInset) }]} keyboardShouldPersistTaps="handled">
        {/* Timer */}
        <View style={styles.timerCard}>
          <Text style={styles.timerText} numberOfLines={1} adjustsFontSizeToFit>{formatTime(timeRemaining)}</Text>
          <Text style={styles.timerLabel}>Take 3 minutes to reflect</Text>
          {!isTimerRunning && timeRemaining === 180 && (
            <TouchableOpacity onPress={startTimer} style={styles.startTimerButton} accessibilityRole="button" accessibilityLabel="Start 3 minute timer">
              <Text style={styles.startTimerText}>Start Timer</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Gratitude Input */}
        <View style={styles.inputCard}>
          <Text style={styles.inputTitle}>What are you grateful for today?</Text>
          <Text style={styles.inputSubtitle}>Write down 3 things that bring you joy or peace</Text>

          {gratitudeInputs.map((value, index) => (
            <View key={index} style={styles.inputContainer}>
              <Text style={styles.inputNumber}>{index + 1}.</Text>
              <TextInput
                value={value}
                onChangeText={(text) => {
                  const newInputs = [...gratitudeInputs];
                  newInputs[index] = stripControlChars(text);
                  setGratitudeInputs(newInputs);
                }}
                placeholder={`Something you're grateful for...`}
                placeholderTextColor="#EFE6FA"
                style={styles.textInput}
                onFocus={scrollFocusedIntoView}
                multiline
                maxLength={INPUT_LIMITS.gratitudeItem}
                accessibilityLabel={`Gratitude item ${index + 1}`}
              />
            </View>
          ))}

          <TouchableOpacity
            onPress={saveGratitudeEntry}
            style={[styles.saveButton, !canSave && styles.disabledButton]}
            disabled={!canSave}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave, busy: isSaving }}
          >
            <Text style={[styles.saveButtonText, !canSave && styles.disabledButtonText]}>
              {gratitudeSaved ? '✅ Saved!' : isSaving ? 'Saving...' : 'Save Entry'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Previous Entries */}
        {gratitudeEntries.length > 0 && (
          <View style={styles.historyCard}>
            <Text style={styles.historyTitle}>📖 Your Gratitude Journey</Text>
            {[...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)).map((entry, index) => (
              <View key={entry.id} style={styles.historyEntry}>
                <Text style={styles.historyDate}>
                  {(() => {
                    const [y, m, d] = entry.date.split('-').map(Number);
                    const localDate = y && m && d ? new Date(y, m - 1, d) : new Date(entry.date);
                    return localDate.toLocaleDateString('en-US', {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric'
                    });
                  })()}
                </Text>
                {entry.items.map((item, i) => (
                  <Text key={i} style={styles.historyItem}>• {item}</Text>
                ))}
              </View>
            ))}
          </View>
        )}

        {/* Tips */}
        <View style={styles.tipsCard}>
          <Text style={styles.tipsTitle}>💡 Gratitude Tips</Text>
          <Text style={styles.tipText}>• Be specific about what you're grateful for</Text>
          <Text style={styles.tipText}>• Focus on people, experiences, or small moments</Text>
          <Text style={styles.tipText}>• Try to feel the emotion, not just list items</Text>
          <Text style={styles.tipText}>• Practice daily for maximum benefit</Text>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradientBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#C3A6E8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: HEADER_TOP_PADDING,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 15,
  },
  backButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  timerCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 25,
    marginBottom: 20,
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
  },
  timerText: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#C3A6E8',
    marginBottom: 10,
  },
  timerLabel: {
    fontSize: 16,
    color: '#7452C2',
    marginBottom: 15,
  },
  startTimerButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#C3A6E8',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 20,
  },
  startTimerText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  inputCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 25,
    marginBottom: 20,
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
  },
  inputTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#35215E',
    textAlign: 'center',
    marginBottom: 8,
  },
  inputSubtitle: {
    fontSize: 16,
    color: '#7452C2',
    textAlign: 'center',
    marginBottom: 25,
    fontStyle: 'italic',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  inputNumber: {
    minWidth: 24,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#C3A6E8',
    marginRight: 10,
    marginTop: 10,
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#F7F2FC',
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    color: '#35215E',
    backgroundColor: '#FBF8FE',
    minHeight: 50,
    textAlignVertical: 'top',
  },
  saveButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#C3A6E8',
    paddingVertical: 15,
    paddingHorizontal: 25,
    borderRadius: 25,
    alignItems: 'center',
    marginTop: 10,
  },
  disabledButton: {
    backgroundColor: '#EFE6FA',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  disabledButtonText: {
    color: '#7452C2',
  },
  historyCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 25,
    marginBottom: 20,
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
  },
  historyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#35215E',
    textAlign: 'center',
    marginBottom: 20,
  },
  historyEntry: {
    backgroundColor: '#FBF8FE',
    borderRadius: 10,
    padding: 15,
    marginBottom: 15,
    borderLeftWidth: 4,
    borderLeftColor: '#C3A6E8',
  },
  historyDate: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#C3A6E8',
    marginBottom: 8,
  },
  historyItem: {
    fontSize: 14,
    color: '#35215E',
    marginBottom: 4,
    lineHeight: 20,
  },
  tipsCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 25,
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
  },
  tipsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    textAlign: 'center',
    marginBottom: 15,
  },
  tipText: {
    fontSize: 14,
    color: '#7452C2',
    marginBottom: 8,
    lineHeight: 20,
  },
});
