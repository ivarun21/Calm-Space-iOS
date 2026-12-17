import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Share, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/providers/AuthProvider';
import { journalEntriesKey, journalStorageKey, journalStorageKeys, toolkitGratitudeKey, unifiedGratitudeKey, LEGACY_JOURNAL_KEYS } from '@/lib/journalStorage';
import {
  journalExportText, mergeGratitudeEntries, migrateLegacyJournalText,
  parseGratitudeEntries, parseJournalEntries, searchJournalEntries, upsertJournalEntry,
  type JournalEntry,
} from '@/lib/journalEntries';
import { scheduleClipboardClear } from '@/lib/clipboardSafety';
import {
  fetchRemoteJournal, mergeJournalEntries, pushJournalEntries,
  syncGratitudeDay, syncJournalDay,
} from '@/lib/journalSync';
import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';

// Pasted control characters never belong in stored text (newlines/tabs ok
// in long text; single-line search drops every control character).
const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');
import { getLocalDateKey } from '@/lib/moodSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(45, (StatusBar.currentHeight ?? 0) + 20);

type GratitudeEntry = { id: string; date: string; items: string[]; timestamp: string };

export default function Journal() {
  useScreenCaptureProtection('journal');
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const activeUserRef = useRef(userId);
  activeUserRef.current = userId;
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const journalWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const journalSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gratitudeSaveInFlight = useRef(false);
  const [journalText, setJournalText] = useState('');
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState(getLocalDateKey());
  const [searchQuery, setSearchQuery] = useState('');
  const [gratitudeModal, setGratitudeModal] = useState(false);
  const [gratitudeInputs, setGratitudeInputs] = useState(['', '', '']);
  const [gratitudeEntries, setGratitudeEntries] = useState<GratitudeEntry[]>([]);
  const [gratitudeSaved, setGratitudeSaved] = useState(false);
  const viewRef = useRef<View>(null);

  // Background customization state
  const [backgroundModal, setBackgroundModal] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [backgroundImage, setBackgroundImage] = useState<string | null>(null);

  // Keep old account content out of memory while a new account's data loads.
  // Legacy unscoped notes have no trustworthy owner. Never auto-import them.
  useEffect(() => {
    let active = true;
    setLoadedUserId(null);
    setLoadFailed(false);
    setJournalText('');
    setJournalEntries([]);
    setSelectedDate(getLocalDateKey());
    setSearchQuery('');
    setGratitudeEntries([]);
    setGratitudeInputs(['', '', '']);
    setGratitudeModal(false);
    setGratitudeSaved(false);
    setIsDarkMode(false);
    setBackgroundImage(null);
    if (!userId) return () => { active = false; };

    const applySaved = (rows: readonly (readonly [string, string | null])[]) => {
      const saved = new Map(rows);
      setJournalText(saved.get(journalStorageKey(userId, 'journal_text')) ?? '');
      setGratitudeEntries(parseGratitudeEntries(saved.get(journalStorageKey(userId, 'gratitude_entries'))));
      setIsDarkMode(saved.get(journalStorageKey(userId, 'journal_dark_mode')) === 'true');
      setBackgroundImage(saved.get(journalStorageKey(userId, 'journal_background')) || null);
    };

    const load = async () => {
      try {
        const keys = journalStorageKeys(userId);
        const scoped = await AsyncStorage.multiGet(keys);
        if (!active || activeUserRef.current !== userId) return;
        applySaved(scoped);
        // Dated entries + one gratitude store: merge old shapes, lose nothing.
        const [entriesRaw, toolkitGratitudeRaw] = await AsyncStorage.multiGet([
          journalEntriesKey(userId), toolkitGratitudeKey(userId),
        ]).then((rows) => rows.map(([, v]) => v));
        if (!active || activeUserRef.current !== userId) return;
        const legacyText = new Map(scoped).get(journalStorageKey(userId, 'journal_text'));
        const localEntries = migrateLegacyJournalText(parseJournalEntries(entriesRaw), legacyText, getLocalDateKey());
        const localGratitude = mergeGratitudeEntries(
          parseGratitudeEntries(new Map(scoped).get(unifiedGratitudeKey(userId))),
          parseGratitudeEntries(toolkitGratitudeRaw),
        );
        // Server copy joins the device copy: newer day wins for the
        // journal, gratitude items union. Then push the merged set
        // up so device-only entries reach the database too.
        // If the fetch fails we do NOT know the server state: show
        // the local copy only, and skip the merge/push entirely so
        // stale local entries cannot overwrite newer server ones.
        let remote: Awaited<ReturnType<typeof fetchRemoteJournal>> | null = null;
        try {
          remote = await fetchRemoteJournal(userId);
        } catch {
          remote = null;
        }
        if (!active || activeUserRef.current !== userId) return;
        const entries = remote
          ? mergeJournalEntries(localEntries, remote.journal) : localEntries;
        const mergedGratitude = remote
          ? mergeGratitudeEntries(localGratitude, remote.gratitude) : localGratitude;
        setJournalEntries(entries);
        const todayEntry = entries.find((e) => e.date === getLocalDateKey());
        if (todayEntry) setJournalText(todayEntry.text);
        setGratitudeEntries(mergedGratitude);
        if (remote) {
          void pushJournalEntries(userId, entries, mergedGratitude);
          await AsyncStorage.multiSet([
            [journalEntriesKey(userId), JSON.stringify(entries)],
            [unifiedGratitudeKey(userId), JSON.stringify(mergedGratitude)],
          ]);
          await AsyncStorage.removeItem(toolkitGratitudeKey(userId));
        }
        setLoadedUserId(userId);

        if (scoped.some(([, value]) => value !== null)) return;
        const legacy = await AsyncStorage.multiGet([...LEGACY_JOURNAL_KEYS]);
        if (!active || activeUserRef.current !== userId ||
            !legacy.some(([, value]) => value !== null && value !== '')) return;

        Alert.alert(
          'Older journal notes found',
          'This device has notes from an older app version without an account ID. Import only if they are yours; otherwise leave them untouched.',
          [
            { text: 'Not mine', style: 'cancel' },
            {
              text: 'Import my notes',
              onPress: () => {
                void (async () => {
                  try {
                    if (!active || activeUserRef.current !== userId) return;
                    const current = await AsyncStorage.multiGet(keys);
                    if (current.some(([, value]) => value !== null)) {
                      Alert.alert('Import skipped', 'Your account already has journal data.');
                      return;
                    }
                    const oldRows = await AsyncStorage.multiGet([...LEGACY_JOURNAL_KEYS]);
                    const toImport = oldRows
                      .filter((row): row is [string, string] => row[1] !== null)
                      .map(([field, value]) =>
                        [journalStorageKey(userId, field as typeof LEGACY_JOURNAL_KEYS[number]), value] as [string, string]);
                    if (!toImport.length || !active || activeUserRef.current !== userId) return;
                    await AsyncStorage.multiSet(toImport);
                    await AsyncStorage.multiRemove([...LEGACY_JOURNAL_KEYS]);
                    if (active && activeUserRef.current === userId) {
                      applySaved(await AsyncStorage.multiGet(keys));
                    }
                  } catch {
                    Alert.alert('Import failed', 'Your older journal data was not intentionally discarded. Please try again.');
                  }
                })();
              },
            },
          ]
        );
      } catch {
        if (active && activeUserRef.current === userId) {
          setLoadedUserId(null);
          setLoadFailed(true);
        }
      }
    };

    void load();
    return () => { active = false; };
  }, [userId, loadRetryNonce]);

  // Serialize rapid typing writes to prevent late writes replacing newer text.
  const saveJournalText = (rawText: string) => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) return;
    const text = stripControlChars(rawText).slice(0, INPUT_LIMITS.journalEntry);
    setJournalText(text);
    const next = upsertJournalEntry(journalEntries, selectedDate, text);
    setJournalEntries(next);
    const entriesKey = journalEntriesKey(userId);
    const mirrorKey = journalStorageKey(userId, 'journal_text');
    const isToday = selectedDate === getLocalDateKey();
    journalWriteQueue.current = journalWriteQueue.current
      .catch(() => {})
      .then(async () => {
        await AsyncStorage.setItem(entriesKey, JSON.stringify(next));
        if (isToday) await AsyncStorage.setItem(mirrorKey, text);
      })
      .then(() => {
        // Server sync after a short typing pause, latest text only.
        if (journalSyncTimer.current) clearTimeout(journalSyncTimer.current);
        const syncUser = userId;
        const syncDate = selectedDate;
        journalSyncTimer.current = setTimeout(() => {
          if (activeUserRef.current === syncUser) {
            void syncJournalDay(syncUser, syncDate, text);
          }
        }, 800);
      })
      .catch(() => Alert.alert('Save failed', 'Your journal change could not be saved on this device.'));
  };

  const openEntry = (entry: JournalEntry) => {
    setSelectedDate(entry.date);
    setJournalText(entry.text);
  };

  const openGratitudeModal = () => {
    // Prefill today's saved entry so reopening shows (and edits) what is
    // already there instead of silently replacing it with blanks.
    const today = getLocalDateKey();
    const todaysEntry = gratitudeEntries.find((entry) => entry.date === today);
    setGratitudeInputs(
      todaysEntry
        ? [todaysEntry.items[0] ?? '', todaysEntry.items[1] ?? '', todaysEntry.items[2] ?? '']
        : ['', '', ''],
    );
    setGratitudeSaved(false);
    setGratitudeModal(true);
  };

  const saveGratitudeEntry = async () => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId ||
        gratitudeSaveInFlight.current) return;

    const today = getLocalDateKey();
    const existing = gratitudeEntries.find((entry) => entry.date === today);
    // The modal edits only the first 3 items; keep any beyond that.
    const nextItems = [
      ...gratitudeInputs.map(item => item.trim()).filter(Boolean),
      ...(existing?.items.slice(3) ?? []),
    ];
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    for (const item of gratitudeInputs) {
      const check = validateText(item, { label: 'Gratitude item', maxLength: INPUT_LIMITS.gratitudeItem, required: false });
      if (!check.ok) { Alert.alert('Unable to save', check.error); return; }
    }
    const isUnchanged = !!existing &&
      existing.items.length === nextItems.length &&
      existing.items.every((item, index) => item === nextItems[index]);
    if (existing && !isUnchanged) {
      Alert.alert(
        "Replace today's entry?",
        'You already saved a gratitude entry today. Saving will replace it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: () => { void writeGratitudeEntry(today); } },
        ],
      );
      return;
    }
    await writeGratitudeEntry(today);
  };

  const writeGratitudeEntry = async (today: string) => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId ||
        gratitudeSaveInFlight.current) return;
    const existing = gratitudeEntries.find((entry) => entry.date === today);
    const items = [
      ...gratitudeInputs.map(item => item.trim()).filter(Boolean),
      ...(existing?.items.slice(3) ?? []),
    ];
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    gratitudeSaveInFlight.current = true;
    try {
      const newEntry: GratitudeEntry = { id: `gratitude-${today}`, date: today, items, timestamp: new Date().toISOString() };
      const updated = [newEntry, ...gratitudeEntries.filter(e => e.date !== today)];
      await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(updated));
      await syncGratitudeDay(userId, newEntry);
      if (activeUserRef.current !== userId) return;
      setGratitudeEntries(updated);
      setGratitudeSaved(true);
      // Stay open: the saved entry appears in the history list below
      // (and on the journal screen) instead of vanishing on a timer.
    } catch {
      Alert.alert('Save failed', 'Your gratitude entry could not be saved. Please try again.');
    } finally {
      gratitudeSaveInFlight.current = false;
    }
  };

  // Export journal as text file
  const exportJournal = async () => {
    try {
      const content = journalExportText(journalEntries, gratitudeEntries);
      Alert.alert('Journal Export', 'Choose an option:', [
        {
          text: 'Share',
          onPress: async () => { await Share.share({ title: 'My Journal', message: content }); },
        },
        {
          text: 'Copy to Clipboard',
          onPress: async () => {
            await Clipboard.setStringAsync(content);
            scheduleClipboardClear(Clipboard, content);
            Alert.alert('Copied', 'Journal copied. For your privacy it will be cleared from the clipboard in 60 seconds.');
          }
        },
        { text: 'Cancel', style: 'cancel' }
      ]);
    } catch {
      Alert.alert('Error', 'Failed to export journal');
    }
  };

  // Background customization functions
  const setDarkMode = async (newDarkMode: boolean) => {
    setIsDarkMode(newDarkMode);
    if (!userId || loadedUserId !== userId) return;
    try {
      await AsyncStorage.setItem(journalStorageKey(userId, 'journal_dark_mode'), JSON.stringify(newDarkMode));
    } catch {
      Alert.alert('Save failed', 'Theme preference could not be saved.');
    }
  };

  const selectBackgroundImage = () => {
    Alert.alert(
      'Background Options',
      'Choose a background option:',
      [
        { text: 'Nature 🌿', onPress: () => setCustomBackground('nature') },
        { text: 'Ocean 🌊', onPress: () => setCustomBackground('ocean') },
        { text: 'Sunset 🌅', onPress: () => setCustomBackground('sunset') },
        { text: 'Space 🌌', onPress: () => setCustomBackground('space') },
        { text: 'Default', onPress: () => setCustomBackground(null) },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const setCustomBackground = async (backgroundType: string | null) => {
    setBackgroundImage(backgroundType);
    if (!userId || loadedUserId !== userId) return;
    try {
      await AsyncStorage.setItem(journalStorageKey(userId, 'journal_background'), backgroundType || '');
    } catch {
      Alert.alert('Save failed', 'Background preference could not be saved.');
    }
  };

  // Get dynamic background colors based on settings
  const getBackgroundColors = () => {
    if (isDarkMode) {
      // Bright-only app: the deeper option is still pastel lavender
      // with deep violet text, never a dark theme.
      return {
        primary: '#EFE6FA',
        secondary: '#E2D5F0',
        text: '#35215E',
        border: '#C3A6E8',
        input: '#FFFFFF',
      };
    } else {
      return {
        primary: '#FBF8FE',
        secondary: '#FBF8FE',
        text: '#35215E',
        border: '#E2D5F0',
        input: '#FBF8FE',
      };
    }
  };

  const baseColors = getBackgroundColors();
  // The space background is dark in both modes; keep text readable on it.
  const colors = baseColors;

  // Get background style based on selected image
  const getBackgroundStyle = () => {
    const baseStyle = {
      backgroundColor: colors.primary,
    };

    if (backgroundImage) {
      switch (backgroundImage) {
        case 'nature':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#C3A6E8' : '#E2D5F0' };
        case 'ocean':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#C3A6E8' : '#F3ECFB' };
        case 'sunset':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#E2D5F0' : '#FBEFC4' };
        case 'space':
          return { ...baseStyle, backgroundColor: '#C3A6E8' };
        default:
          return baseStyle;
      }
    }

    return baseStyle;
  };

  if (loadFailed && userId && !authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ textAlign: 'center', marginBottom: 16 }}>
          Unable to load your journal safely. Please try again.
        </Text>
        <TouchableOpacity
          onPress={() => setLoadRetryNonce((nonce) => nonce + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading journal"
          style={{ backgroundColor: '#E2D5F0', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 20, borderWidth: 1, borderColor: '#C3A6E8', minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: '#7452C2', fontWeight: '600', fontSize: 16 }}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (authLoading || !userId || loadedUserId !== userId) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text>{authLoading || userId ? 'Loading journal...' : 'Sign in to view your journal.'}</Text>
      </View>
    );
  }

  return (
    <View ref={viewRef} style={{ flex: 1, backgroundColor: '#F7F2FC' }}>
      {/* Dynamic background */}
      <View style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        ...getBackgroundStyle(),
      }} />

      {/* Header with back button, upload button, and export */}
      <View style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: HEADER_TOP_PADDING,
        paddingHorizontal: 15,
        paddingBottom: 10,
        backgroundColor: colors.secondary,
        borderBottomWidth: 2,
        borderBottomColor: colors.border,
      }}>
        {/* Back Button */}
        <BackButton onPress={() => router.replace('/student/student-home')} style={{
            backgroundColor: colors.input,
            paddingVertical: 8,
            minHeight: 44,
            minWidth: 44,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 16,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: colors.border,
          }} accessibilityLabel="Go back" />

        {/* Title */}
        <Text style={{
          color: colors.text,
          fontSize: 20,
          fontWeight: '700',
          flex: 1,
          textAlign: 'center',
        }} numberOfLines={1} adjustsFontSizeToFit>
          My Journal
        </Text>

        {/* Background/Upload Button */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Customize journal background"
          onPress={() => setBackgroundModal(true)}
          style={{
            backgroundColor: '#E2D5F0',
            paddingVertical: 8,
            minHeight: 44,
            minWidth: 44,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 12,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: '#C3A6E8',
            marginRight: 8,
          }}
        >
          <Text style={{ fontSize: 18 }}>📁</Text>
        </TouchableOpacity>

        {/* Export Button */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Export journal"
          onPress={exportJournal}
          style={{
            backgroundColor: '#E2D5F0',
            paddingVertical: 8,
            minHeight: 44,
            minWidth: 44,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 12,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: '#C3A6E8',
          }}
        >
          <Text style={{ fontSize: 18 }}>📤</Text>
        </TouchableOpacity>
      </View>

      {/* Main Notebook Text Area */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled">
        <TextInput
          value={searchQuery}
          onChangeText={(text) => setSearchQuery(stripSearchControlChars(text))}
          placeholder="Search past entries…"
          placeholderTextColor="#8B7BB5"
          accessibilityLabel="Search journal entries"
          maxLength={INPUT_LIMITS.search}
          style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, minHeight: 44, color: colors.text, backgroundColor: colors.input, marginBottom: 10 }}
        />
        {searchJournalEntries(journalEntries, searchQuery).slice(0, 30).map((entry) => (
          <TouchableOpacity
            key={entry.date}
            onPress={() => openEntry(entry)}
            accessibilityRole="button"
            accessibilityLabel={`Open journal entry ${entry.date}`}
            accessibilityState={{ selected: selectedDate === entry.date }}
            style={{ borderWidth: 1, borderColor: selectedDate === entry.date ? '#7452C2' : colors.border, borderRadius: 14, padding: 12, marginBottom: 8, backgroundColor: colors.input, minHeight: 44 }}
          >
            <Text style={{ color: colors.text, fontWeight: '700' }}>{entry.date}{entry.date === getLocalDateKey() ? ' • Today' : ''}</Text>
            <Text style={{ color: colors.text }} numberOfLines={2}>{entry.text}</Text>
          </TouchableOpacity>
        ))}
        {selectedDate !== getLocalDateKey() && (
          <TouchableOpacity
            onPress={() => { setSelectedDate(getLocalDateKey()); setJournalText(journalEntries.find((e) => e.date === getLocalDateKey())?.text ?? ''); }}
            accessibilityRole="button"
            accessibilityLabel="Write today's entry"
            style={{ minHeight: 44, justifyContent: 'center', marginBottom: 4 }}
          >
            <Text style={{ color: '#7452C2', fontWeight: '700' }}>✏️ Write today&apos;s entry ({getLocalDateKey()})</Text>
          </TouchableOpacity>
        )}
        <Text style={{ color: colors.text, fontWeight: '700', marginLeft: 20, marginTop: 6 }}>{selectedDate}</Text>
        <TextInput
          style={{
            flex: 1,
            fontSize: 16,
            lineHeight: 28,
            color: colors.text,
            textAlignVertical: 'top',
            marginLeft: 20,
            marginTop: 10,
            minHeight: 320,
            fontFamily: 'monospace',
          }}
          multiline
          placeholder="Start writing your thoughts here...

Today I feel...

What happened today...

My thoughts and reflections...

Goals for tomorrow..."
          placeholderTextColor="#8B7BB5"
          value={journalText}
          onChangeText={saveJournalText}
          textBreakStrategy="balanced"
          maxLength={INPUT_LIMITS.journalEntry}
        />
        {gratitudeEntries.length > 0 && (
          <View style={{ marginTop: 24, marginBottom: 8, backgroundColor: colors.secondary, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 18, marginBottom: 12, textAlign: 'center' }}>
              💛 Saved Gratitude Entries
            </Text>
            {[...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)).map((entry) => (
              <View key={entry.id || entry.date} style={{ marginBottom: 14, backgroundColor: isDarkMode ? '#EFE6FA' : '#FBF8FE', borderRadius: 15, padding: 15, borderLeftWidth: 5, borderLeftColor: '#7452C2', elevation: 2 }}>
                <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15, marginBottom: 6 }}>
                  📅 {entry.date}{entry.date === getLocalDateKey() ? ' • Today' : ''}
                </Text>
                {entry.items.map((item, i) => (
                  <Text key={i} style={{ color: colors.text, fontSize: 14, marginBottom: 3, lineHeight: 20, opacity: 0.9 }}>
                    • {item}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Bottom Action Bar */}
      <View style={{
        flexDirection: 'row',
        justifyContent: 'space-around',
        alignItems: 'center',
        paddingVertical: 15,
        paddingHorizontal: 20,
        backgroundColor: colors.secondary,
        borderTopWidth: 2,
        borderTopColor: colors.border,
        elevation: 5,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
      }}>
        {/* Digital Doodle Button */}
        <TouchableOpacity
          onPress={() => router.push('/student/doodle')}
          style={{
            backgroundColor: '#F7F2FC',
            padding: 15,
            borderRadius: 25,
            borderWidth: 2,
            borderColor: '#E2D5F0',
            elevation: 3,
            shadowColor: '#E2D5F0',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.3,
            shadowRadius: 4,
          }}
        >
          <Text style={{ fontSize: 15, color: '#35215E' }}>Doodle</Text>
        </TouchableOpacity>

        {/* 3 Minute Gratitude Button */}
        <TouchableOpacity
          onPress={openGratitudeModal}
          style={{
            backgroundColor: '#FBEFC4',
            padding: 15,
            borderRadius: 25,
            borderWidth: 2,
            borderColor: '#FBEFC4',
            elevation: 3,
            shadowColor: '#E2D5F0',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.3,
            shadowRadius: 4,
          }}
        >
          <Text style={{ fontSize: 15, color: '#35215E' }}>Gratitude</Text>
        </TouchableOpacity>
      </View>
      </KeyboardAvoidingView>

      {/* Background Customization Modal */}
      <Modal visible={backgroundModal} transparent animationType="slide" onRequestClose={() => setBackgroundModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
          <View style={{
            backgroundColor: colors.primary,
            borderRadius: 25,
            padding: 24,
            width: '100%',
            maxWidth: 400,
            maxHeight: '88%',
            borderWidth: 2,
            borderColor: colors.border,
          }}>
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700', marginBottom: 20, textAlign: 'center' }}>
              Customize Background
            </Text>

            {/* Pastel depth toggle (bright only) */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 }}>
                Theme Mode
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => { void setDarkMode(false); }}
                  accessibilityRole="button"
                  accessibilityLabel="Soft lavender theme"
                  accessibilityState={{ selected: !isDarkMode }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: !isDarkMode ? '#FBEFC4' : colors.secondary,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    borderRadius: 15,
                    borderWidth: 2,
                    borderColor: !isDarkMode ? '#FBEFC4' : colors.border,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}>☀️ Soft Lavender</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => { void setDarkMode(true); }}
                  accessibilityRole="button"
                  accessibilityLabel="Deep lavender theme"
                  accessibilityState={{ selected: isDarkMode }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isDarkMode ? '#C3A6E8' : colors.secondary,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    borderRadius: 15,
                    borderWidth: 2,
                    borderColor: isDarkMode ? '#7452C2' : colors.border,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}>💜 Deep Lavender</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Background Options */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 }}>
                Background Theme
              </Text>
              <TouchableOpacity
                onPress={selectBackgroundImage}
                style={{
                  backgroundColor: colors.secondary,
                  paddingVertical: 15,
                  paddingHorizontal: 20,
                  borderRadius: 15,
                  borderWidth: 2,
                  borderColor: colors.border,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}>
                  📁 Choose Background ({backgroundImage || 'Default'})
                </Text>
              </TouchableOpacity>
            </View>

            {/* Close Button */}
            <TouchableOpacity
              onPress={() => setBackgroundModal(false)}
              style={{
                backgroundColor: '#E2D5F0',
                paddingVertical: 15,
                paddingHorizontal: 30,
                borderRadius: 15,
                alignItems: 'center',
                borderWidth: 2,
                borderColor: '#C3A6E8',
              }}
            >
              <Text style={{ color: '#7452C2', fontWeight: '600', fontSize: 16 }}>Done</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Gratitude Modal */}
      <Modal visible={gratitudeModal} transparent animationType="fade" onRequestClose={() => setGratitudeModal(false)}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(106, 76, 147, 0.3)' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: colors.primary,
            borderRadius: 25,
            padding: 32,
            width: '95%',
            maxWidth: 450,
            alignItems: 'center',
            marginHorizontal: 10,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 8,
          }}>
            <Text style={{ color: colors.text, fontSize: 26, fontWeight: '700', marginBottom: 15, textAlign: 'center' }}>
              3 Things You're Grateful For
            </Text>
            <Text style={{ color: colors.text, fontSize: 17, marginBottom: 25, textAlign: 'center', lineHeight: 24, opacity: 0.8 }}>
              Write 3 things you're grateful for today. Your daily entries are saved to track your gratitude journey.
            </Text>

            {/* Gratitude inputs */}
            {gratitudeInputs.map((val, idx) => (
              <TextInput
                key={idx}
                value={val}
                onChangeText={t => { setGratitudeSaved(false); setGratitudeInputs(inputs => inputs.map((v, i) => i === idx ? stripControlChars(t) : v)); }}
                placeholder={`I'm grateful for #${idx + 1}...`}
                placeholderTextColor={isDarkMode ? '#8B7BB5' : '#8B7BB5'}
                multiline
                numberOfLines={3}
                style={{
                  width: '100%',
                  borderColor: colors.border,
                  borderWidth: 2,
                  borderRadius: 18,
                  padding: 18,
                  marginBottom: 16,
                  color: colors.text,
                  fontSize: 16,
                  backgroundColor: colors.input,
                  minHeight: 85,
                  textAlignVertical: 'top',
                }}
                maxLength={INPUT_LIMITS.gratitudeItem}
              />
            ))}

            <TouchableOpacity
              onPress={saveGratitudeEntry}
              style={{
                backgroundColor: '#E2D5F0',
                borderRadius: 20,
                paddingVertical: 16,
                paddingHorizontal: 42,
                marginTop: 18,
                elevation: 4,
                borderWidth: 2,
                borderColor: '#C3A6E8',
                opacity: gratitudeInputs.some(i => !i.trim()) && !gratitudeSaved ? 0.5 : 1,
              }}
              disabled={gratitudeInputs.some(i => !i.trim()) || gratitudeSaved}
              accessibilityState={{ disabled: gratitudeInputs.some(i => !i.trim()) || gratitudeSaved }}
            >
              <Text style={{ color: '#7452C2', fontWeight: '600', fontSize: 18 }}>
                {gratitudeSaved ? '✅ Saved!' : '💾 Save Entry'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setGratitudeModal(false)}
              style={{ marginTop: 10, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }}
              accessibilityRole="button"
              accessibilityLabel="Close gratitude entry"
            >
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '500', opacity: 0.7 }}>Close</Text>
            </TouchableOpacity>

            {/* Previous entries */}
            {gratitudeEntries.length > 0 && (
              <ScrollView style={{
                marginTop: 28,
                maxHeight: 220,
                width: '100%',
                backgroundColor: colors.secondary,
                borderRadius: 18,
                padding: 18,
                borderWidth: 1,
                borderColor: colors.border,
              }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 18, marginBottom: 12, textAlign: 'center' }}>
                  Saved Entries
                </Text>
                {[...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)).map((entry, idx) => (
                  <View key={idx} style={{
                    marginBottom: 14,
                    backgroundColor: isDarkMode ? '#EFE6FA' : '#FBF8FE',
                    borderRadius: 15,
                    padding: 15,
                    borderLeftWidth: 5,
                    borderLeftColor: '#7452C2',
                    elevation: 2,
                  }}>
                    <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15, marginBottom: 6 }}>
                      📅 {entry.date}
                    </Text>
                    {entry.items.map((item, i) => (
                      <Text key={i} style={{ color: colors.text, fontSize: 14, marginBottom: 3, lineHeight: 20, opacity: 0.9 }}>
                        • {item}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
