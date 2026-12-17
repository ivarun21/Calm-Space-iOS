import { logger } from '@/lib/logger';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { transientToolkitKeys } from '@/lib/localDataCleanup';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, KeyboardAvoidingView, Modal, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';

const stripControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');
import { canAddScannerAnswer, hasAnyText, remainingMs, remainingSeconds } from '@/lib/toolkitLogic';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);
const MODAL_TOP_MARGIN = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function ToolkitFocus() {
  const router = useRouter();
  // Word Builder grid ke liye focus-scroll; Scanner card sirf inset se
  // keyboard ke upar uthta hai (uska input scroll mein nahi hai).
  const wordBuilderScroll = useKeyboardSafeScroll();

  // A-Z Word Builder State
  const [showWordBuilder, setShowWordBuilder] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(0);
  const [wordAnswers, setWordAnswers] = useState<{ [key: string]: string }>({});

  // Name All Scanner State
  const [showScanner, setShowScanner] = useState(false);
  const [selectedScanType, setSelectedScanType] = useState(0);
  const [scannerAnswers, setScannerAnswers] = useState<string[]>([]);
  const [scannerInput, setScannerInput] = useState('');
  const [scannerTimer, setScannerTimer] = useState(60);
  const [scannerActive, setScannerActive] = useState(false);
  const [scannerStarted, setScannerStarted] = useState(false);
  // End-time based countdown (no 1s-decrement drift); pause preserves
  // the remaining milliseconds.
  const scannerEndTimeRef = useRef<number | null>(null);
  const scannerRemainingMsRef = useRef(60_000);
  const scannerAnswersRef = useRef<string[]>([]);
  useEffect(() => { scannerAnswersRef.current = scannerAnswers; }, [scannerAnswers]);
  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));

  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  // Pause the scanner countdown while backgrounded.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  const saveInFlight = useRef(false);

  // Cognitive Reframe State
  const [showReframe, setShowReframe] = useState(false);

  // Animation
  const timerAnim = useRef(new Animated.Value(1)).current;

  // Categories for A-Z Word Builder
  const categories = [
    { name: "Fruits & Vegetables", icon: "🍎", examples: "Apple, Banana, Carrot..." },
    { name: "Animals", icon: "🐱", examples: "Ant, Bear, Cat..." },
    { name: "Countries", icon: "🌍", examples: "Australia, Brazil, Canada..." },
    { name: "Colors & Objects", icon: "🔴", examples: "Azure, Blue, Crimson..." },
  ];

  // Scanner challenges
  const scannerTypes = [
    { challenge: "Name all the RED things around you", color: "#C94F6D", icon: "🔴" },
    { challenge: "Name all the BLUE things around you", color: "#7452C2", icon: "🔵" },
    { challenge: "Name all the GREEN things around you", color: "#8A72D6", icon: "🟢" },
    { challenge: "Name all the ROUND things around you", color: "#8A72D6", icon: "⭕" },
    { challenge: "Name all the SQUARE things around you", color: "#A589E8", icon: "⬜" },
    { challenge: "Name all the SOFT things around you", color: "#8A72D6", icon: "🧸" },
    { challenge: "Name all the SHINY things around you", color: "#E2D5F0", icon: "✨" },
    { challenge: "Name all the WOODEN things around you", color: "#8A72D6", icon: "🪵" }
  ];

  // Concrete flip the script examples (Q = negative thought, A = constructive reframe)
  const reframingExamples: { q: string; a: string }[] = [
    { q: "If I mess up one line, I’ll look like an idiot.", a: "It’s okay to stumble; the audience cares about the message, not flawless delivery." },
    { q: "This revision means I'm incompetent.", a: "This is specific feedback, offering me a clear opportunity to learn and improve a skill." },
    { q: "The project is too huge to start.", a: "I just need to break this down and focus on the very first, manageable step." },
    { q: "I missed that chance and will never get another one.", a: "I can use this time to prepare my skills so I'm ready for the next great opportunity." },
    { q: "They didn't invite me; they must not like me.", a: "They were probably busy; I can initiate a connection with them next time." },
    { q: "I'm still not good at this, I'm just bad at learning.", a: "Mastery takes time; I'm comparing my beginning to someone else's middle." },
    { q: "I forgot one email; everything will fall apart.", a: "It's a correctable mistake; I will send it now and set a system to prevent it next time." },
    { q: "I'm stuck and can't save anything right now.", a: "I can find one small cut to make in my budget; small steps lead to big change." },
    { q: "A rough morning means this whole day is ruined.", a: "Stressful things happened, but I have control over how I handle the rest of the day." },
    { q: "I must say yes to avoid disappointing people.", a: "Saying 'no' protects my well-being and lets me do a better job on my existing commitments." },
  ];

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

  // Scanner timer effect (end-time based; pause/background preserves time)
  useEffect(() => {
    if (!scannerActive || !isScreenFocused || !isAppActive || !showScanner) return undefined;
    if (scannerEndTimeRef.current === null) {
      scannerEndTimeRef.current = Date.now() + scannerRemainingMsRef.current;
    }
    let finished = false;
    const tick = () => {
      if (finished || scannerEndTimeRef.current === null) return;
      const now = Date.now();
      const leftMs = remainingMs(scannerEndTimeRef.current, now);
      setScannerTimer(remainingSeconds(scannerEndTimeRef.current, now));
      if (leftMs > 0) return;
      finished = true;
      scannerEndTimeRef.current = null;
      scannerRemainingMsRef.current = 0;
      setScannerTimer(0);
      setScannerActive(false);
      setScannerStarted(false);
      Alert.alert('Time\'s Up!', `Great job! You found ${scannerAnswersRef.current.length} items.`);
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => {
      clearInterval(interval);
      if (scannerEndTimeRef.current !== null) {
        scannerRemainingMsRef.current = remainingMs(scannerEndTimeRef.current, Date.now());
        scannerEndTimeRef.current = null;
      }
    };
  }, [scannerActive, isScreenFocused, isAppActive, showScanner]);

  // Keep the warning pulse running without restarting it on every timer tick.
  const timerWarningActive = isScreenFocused && isAppActive && showScanner && scannerActive && scannerTimer <= 10;
  useEffect(() => {
    const timerAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(timerAnim, {
          toValue: 1.2,
          duration: 500,
          useNativeDriver: true,
        }),
        Animated.timing(timerAnim, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),
      ])
    );

    if (timerWarningActive) {
      timerAnimation.start();
    } else {
      timerAnimation.stop();
    }

    return () => {
      timerAnimation.stop();
    };
  }, [timerWarningActive, timerAnim]);

  const resetStates = () => {
    setWordAnswers({});
    setScannerAnswers([]);
    setScannerInput('');
    setScannerTimer(60);
    setScannerActive(false);
    setScannerStarted(false);
    scannerEndTimeRef.current = null;
    scannerRemainingMsRef.current = 60_000;
  };

  // Switching category wipes the words typed so far — confirm first
  // when there is anything to lose.
  const selectCategory = (index: number) => {
    if (index === selectedCategory) return;
    const apply = () => {
      setSelectedCategory(index);
      setWordAnswers({});
    };
    if (hasAnyText(Object.values(wordAnswers))) {
      Alert.alert('Switch category?', 'Your current words will be cleared.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', style: 'destructive', onPress: apply },
      ]);
    } else {
      apply();
    }
  };

  const selectScanType = (index: number) => {
    if (index === selectedScanType) return;
    const apply = () => {
      setSelectedScanType(index);
      setScannerAnswers([]);
      setScannerInput('');
      setScannerTimer(60);
      setScannerActive(false);
      setScannerStarted(false);
      scannerEndTimeRef.current = null;
      scannerRemainingMsRef.current = 60_000;
    };
    if (scannerAnswers.length > 0 || scannerStarted) {
      Alert.alert('Switch challenge?', 'Your current items and timer will be cleared.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', style: 'destructive', onPress: apply },
      ]);
    } else {
      apply();
    }
  };

  // Label and behaviour match: Pause keeps items/time, Resume
  // continues, Start Challenge begins fresh (previous items cleared).
  const toggleScanner = () => {
    if (scannerActive) {
      setScannerActive(false);
    } else if (scannerStarted) {
      setScannerActive(true);
    } else {
      setScannerAnswers([]);
      setScannerInput('');
      setScannerTimer(60);
      scannerEndTimeRef.current = null;
      scannerRemainingMsRef.current = 60_000;
      setScannerStarted(true);
      setScannerActive(true);
    }
  };

  // Focus answers are never read back, so they are not persisted in
  // plaintext storage; also sweep leftovers written by older builds.
  const saveSession = async (_type: string, _data: any) => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    try {
      const keys = await AsyncStorage.getAllKeys();
      const stale = transientToolkitKeys(keys);
      if (stale.length > 0) await AsyncStorage.multiRemove(stale);
    } catch (error) {
      logger.error('Error cleaning transient session data:', error);
    } finally {
      saveInFlight.current = false;
    }
  };

  const addScannerAnswer = () => {
    // No adding before the challenge starts or after it ends/pauses.
    if (!canAddScannerAnswer(scannerActive, scannerTimer)) return;
    const check = validateText(scannerInput, { label: 'Item', maxLength: INPUT_LIMITS.toolkitLongText, required: false });
    if (check.ok && check.value) {
      setScannerAnswers(prev => [...prev, check.value]);
      setScannerInput('');
    }
  };

  const updateWordAnswer = (letter: string, word: string) => {
    setWordAnswers(prev => ({ ...prev, [letter]: stripControlChars(word).slice(0, INPUT_LIMITS.toolkitWord) }));
  };

  const getCompletionPercentage = () => {
    const completed = Object.keys(wordAnswers).filter(key => wordAnswers[key].trim()).length;
    return Math.round((completed / 26) * 100);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#FBF8FE' }}>
      {/* Header */}
      <View style={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 20, backgroundColor: '#8A72D6' }}>
        <BackButton onPress={() => router.back()} style={{ marginBottom: 15, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }} accessibilityLabel="Go back" />
  <Text style={{ color: '#fff', fontSize: 28, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>Focus Toolkit</Text>
        <Text style={{ color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 5 }}>Strengthen your attention and clarity</Text>
      </View>

      <ScrollView style={{ flex: 1, paddingHorizontal: 20 }} contentContainerStyle={{ paddingBottom: 24, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <View style={{ paddingVertical: 20 }}>
          {/* A-Z Word Builder */}
          <TouchableOpacity
            style={{ backgroundColor: '#A589E8', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowWordBuilder(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>🔤 A-Z Word Builder</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Fill the alphabet with category words</Text>
          </TouchableOpacity>

          {/* Name All Scanner */}
          <TouchableOpacity
            style={{ backgroundColor: '#A589E8', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowScanner(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>👀 Name All Things</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Visual challenges with 1-minute timer</Text>
          </TouchableOpacity>

          {/* Flip the Script */}
          <TouchableOpacity
            style={{ backgroundColor: '#7452C2', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowReframe(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>💭 Flip the script</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Shift perspective with guided prompts</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* A-Z Word Builder Modal */}
      <Modal visible={showWordBuilder} animationType="slide" transparent={true} onRequestClose={() => { setShowWordBuilder(false); resetStates(); }}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)', paddingBottom: wordBuilderScroll.keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={{ flex: 1, backgroundColor: '#fff', marginTop: MODAL_TOP_MARGIN, borderTopLeftRadius: 20, borderTopRightRadius: 20, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            <View style={{ backgroundColor: '#A589E8', padding: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
              <TouchableOpacity onPress={() => { setShowWordBuilder(false); resetStates(); }} style={{ alignSelf: 'flex-start', marginBottom: 10, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Close A-Z Word Builder">
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }}>✕ Close</Text>
              </TouchableOpacity>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>🔤 A-Z Word Builder</Text>
              <Text style={{ color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 5 }}>
                Progress: {getCompletionPercentage()}% ({Object.keys(wordAnswers).filter(key => wordAnswers[key].trim()).length}/26)
              </Text>
            </View>

            {/* Category Selection */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 100, marginVertical: 10 }} contentContainerStyle={{ paddingHorizontal: 5 }}>
              {categories.map((category, index) => (
                <TouchableOpacity
                  key={index}
                  style={{
                    backgroundColor: selectedCategory === index ? '#A589E8' : '#E2D5F0',
                    borderRadius: 15,
                    padding: 15,
                    marginHorizontal: 5,
                    minWidth: 120,
                    alignItems: 'center',
                  }}
                  onPress={() => selectCategory(index)}
                  accessibilityRole="button"
                  accessibilityLabel={category.name}
                  accessibilityState={{ selected: selectedCategory === index }}
                >
                  <Text style={{ fontSize: 24, marginBottom: 5 }}>{category.icon}</Text>
                  <Text style={{
                    color: selectedCategory === index ? '#fff' : '#35215E',
                    fontSize: 12,
                    fontWeight: 'bold',
                    textAlign: 'center'
                  }}>
                    {category.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={{ textAlign: 'center', color: '#5F4B8B', padding: 10, fontSize: 14 }}>
              Category: {categories[selectedCategory].name} (e.g., {categories[selectedCategory].examples})
            </Text>

            {/* Alphabet Grid */}
            <ScrollView ref={wordBuilderScroll.scrollRef} onScroll={wordBuilderScroll.onScroll} scrollEventThrottle={16} style={{ flex: 1, paddingHorizontal: 15 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                {alphabet.map((letter) => (
                  <View key={letter} style={{ width: '48%', marginBottom: 10 }}>
                    <View style={{
                      backgroundColor: wordAnswers[letter] ? '#A589E8' : '#FBF8FE',
                      borderRadius: 10,
                      padding: 12,
                      borderWidth: 1,
                      borderColor: '#E2D5F0'
                    }}>
                      <Text style={{
                        fontSize: 18,
                        fontWeight: 'bold',
                        color: wordAnswers[letter] ? '#fff' : '#A589E8',
                        marginBottom: 5
                      }}>
                        {letter}
                      </Text>
                      <TextInput
                        value={wordAnswers[letter] || ''}
                        onChangeText={(text) => updateWordAnswer(letter, text)}
                        placeholder={`${letter} word...`}
                        placeholderTextColor={wordAnswers[letter] ? '#E2D5F0' : '#8B7BB5'}
                        style={{
                          color: wordAnswers[letter] ? '#fff' : '#35215E',
                          fontSize: 16,
                          fontWeight: 'bold'
                        }}
                        maxLength={INPUT_LIMITS.toolkitWord}
                        onFocus={wordBuilderScroll.scrollFocusedIntoView}
                        accessibilityLabel={`Word for letter ${letter}`}
                        returnKeyType="next"
                      />
                    </View>
                  </View>
                ))}
              </View>

              <TouchableOpacity
                style={{
                  backgroundColor: '#A589E8',
                  borderRadius: 15,
                  padding: 15,
                  margin: 20,
                  minHeight: 44,
                  justifyContent: 'center',
                  alignItems: 'center'
                }}
                onPress={() => {
                  saveSession('word-builder', { category: categories[selectedCategory].name, answers: wordAnswers });
                  Alert.alert('Completed', `Great job! You completed ${getCompletionPercentage()}% of the alphabet.`);
                }}
              >
                <Text style={{ color: '#fff', fontSize: 18, fontWeight: 'bold' }} numberOfLines={1}>✓ Done</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Name All Scanner Modal */}
      <Modal visible={showScanner} animationType="slide" transparent={true} onRequestClose={() => { setShowScanner(false); resetStates(); }}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)', justifyContent: 'center', alignItems: 'center', paddingTop: 20, paddingBottom: 20 + wordBuilderScroll.keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 25, width: '90%', maxWidth: 560, maxHeight: '92%', flexShrink: 1 }}>
            <TouchableOpacity onPress={() => { setShowScanner(false); resetStates(); }} style={{ alignSelf: 'flex-end', marginBottom: 10, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Close Name All Things">
              <Text style={{ color: '#A589E8', fontSize: 18, fontWeight: 'bold' }}>✕</Text>
            </TouchableOpacity>

            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>
              👀 Name All Things
            </Text>

            {/* Challenge Selection */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 80, marginBottom: 15 }}>
              {scannerTypes.map((type, index) => (
                <TouchableOpacity
                  key={index}
                  style={{
                    backgroundColor: selectedScanType === index ? type.color : '#FBF8FE',
                    borderRadius: 12,
                    padding: 12,
                    marginHorizontal: 5,
                    minWidth: 100,
                    alignItems: 'center',
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={type.challenge}
                  accessibilityState={{ selected: selectedScanType === index }}
                  onPress={() => selectScanType(index)}
                >
                  <Text style={{ fontSize: 20, marginBottom: 3 }}>{type.icon}</Text>
                  <Text style={{
                    color: selectedScanType === index ? '#fff' : '#35215E',
                    fontSize: 12,
                    fontWeight: 'bold',
                    textAlign: 'center'
                  }}>
                    {type.challenge.split(' ')[3]}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={{
              fontSize: 18,
              fontWeight: 'bold',
              textAlign: 'center',
              marginBottom: 15,
              color: scannerTypes[selectedScanType].color
            }}>
              {scannerTypes[selectedScanType].challenge}
            </Text>

            {/* Timer */}
            <Animated.View style={{
              alignItems: 'center',
              marginBottom: 15,
              transform: [{ scale: scannerActive && scannerTimer <= 10 ? timerAnim : 1 }]
            }}>
              <Text style={{
                fontSize: 36,
                fontWeight: 'bold',
                color: scannerTimer <= 10 ? '#C94F6D' : '#35215E'
              }}>
                {scannerTimer}
              </Text>
              <Text style={{ fontSize: 14, color: '#5F4B8B' }}>seconds remaining</Text>
            </Animated.View>

            {/* Input */}
            <View style={{ flexDirection: 'row', marginBottom: 15 }}>
              <TextInput
                value={scannerInput}
                onChangeText={(text) => setScannerInput(stripControlChars(text))}
                placeholder="Type what you see..."
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: scannerTypes[selectedScanType].color,
                  borderRadius: 10,
                  padding: 12,
                  marginRight: 10,
                  fontSize: 16
                }}
                onSubmitEditing={addScannerAnswer}
                editable={canAddScannerAnswer(scannerActive, scannerTimer)}
                maxLength={INPUT_LIMITS.toolkitLongText}
                accessibilityLabel="Item you can see"
                returnKeyType="done"
              />
              <TouchableOpacity
                onPress={addScannerAnswer}
                disabled={!canAddScannerAnswer(scannerActive, scannerTimer)}
                style={{
                  opacity: canAddScannerAnswer(scannerActive, scannerTimer) ? 1 : 0.5,
                  backgroundColor: scannerTypes[selectedScanType].color,
                  borderRadius: 10,
                  paddingHorizontal: 15,
                  minHeight: 44,
                  minWidth: 44,
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
                accessibilityRole="button"
                accessibilityLabel="Add item"
                accessibilityState={{ disabled: !canAddScannerAnswer(scannerActive, scannerTimer) }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }} numberOfLines={1}>Add</Text>
              </TouchableOpacity>
            </View>

            {/* Start/Stop Button */}
            <TouchableOpacity
              onPress={toggleScanner}
              accessibilityRole="button"
              accessibilityLabel={scannerActive ? 'Pause challenge' : scannerStarted ? 'Resume challenge' : 'Start challenge'}
              style={{
                backgroundColor: scannerActive ? '#C94F6D' : '#8A72D6',
                borderRadius: 12,
                padding: 15,
                minHeight: 44,
                justifyContent: 'center',
                alignItems: 'center',
                marginBottom: 15
              }}
            >
              <Text style={{ color: '#fff', fontSize: 18, fontWeight: 'bold' }}>
                {scannerActive ? '⏸️ Pause' : scannerStarted ? '▶️ Resume' : '▶️ Start Challenge'}
              </Text>
            </TouchableOpacity>

            {/* Results */}
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 10, color: '#35215E' }}>
                Found Items ({scannerAnswers.length}):
              </Text>
              <ScrollView style={{ flex: 1, maxHeight: 150 }} keyboardShouldPersistTaps="handled">
                {scannerAnswers.length === 0 && (
                  <Text style={{ fontSize: 14, color: '#5F4B8B' }}>No items yet. Start the challenge and add what you see.</Text>
                )}
                {scannerAnswers.map((answer, index) => (
                  <View key={index} style={{
                    backgroundColor: '#FBF8FE',
                    borderRadius: 8,
                    padding: 8,
                    marginBottom: 5,
                    flexDirection: 'row',
                    justifyContent: 'space-between'
                  }}>
                    <Text style={{ fontSize: 14, color: '#35215E', flex: 1, minWidth: 0, marginRight: 8 }} numberOfLines={1}>{answer}</Text>
                    <TouchableOpacity onPress={() => setScannerAnswers(prev => prev.filter((_, i) => i !== index))} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -8 }} accessibilityRole="button" accessibilityLabel={`Remove ${answer}`}>
                      <Text style={{ color: '#C94F6D', fontWeight: 'bold' }}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            </View>

            <TouchableOpacity
              onPress={() => {
                saveSession('scanner', { challenge: scannerTypes[selectedScanType].challenge, answers: scannerAnswers });
                Alert.alert('Completed!', `Great observation skills! You found ${scannerAnswers.length} items.`);
              }}
              style={{
                backgroundColor: scannerTypes[selectedScanType].color,
                borderRadius: 12,
                padding: 12,
                minHeight: 44,
                justifyContent: 'center',
                alignItems: 'center',
                marginTop: 10
              }}
            >
              <Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }} numberOfLines={1}>Show Results</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Flip the Script Modal */}
      <Modal visible={showReframe} animationType="slide" transparent={true} onRequestClose={() => { setShowReframe(false); resetStates(); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)' }}>
          <View style={{ flex: 1, backgroundColor: '#fff', marginTop: MODAL_TOP_MARGIN, borderTopLeftRadius: 20, borderTopRightRadius: 20, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            <View style={{ backgroundColor: '#7452C2', padding: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
              <TouchableOpacity onPress={() => { setShowReframe(false); resetStates(); }} style={{ alignSelf: 'flex-start', marginBottom: 10, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Close Flip the Script">
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }}>✕ Close</Text>
              </TouchableOpacity>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center' }}>💭 Flip the Script</Text>
            </View>

            {/* Q&A Examples */}
            <ScrollView style={{ flex: 1, padding: 20 }} contentContainerStyle={{ paddingBottom: 24 }}>

              
              {reframingExamples.map((ex, i) => (
                <View key={i} style={styles.exampleCard}>
                  <View style={styles.questionContainer}>
                    <Text style={styles.questionLabel}> Instead of:</Text>
                    <Text style={styles.questionText}>"{ex.q}"</Text>
                  </View>
                  <View style={styles.answerContainer}>
                    <Text style={styles.answerLabel}> Reframe to:</Text>
                    <Text style={styles.answerText}>"{ex.a}"</Text>
                  </View>
                </View>
              ))}

              <View style={{ height: 40 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Flip the Script Examples Styles
  examplesContainer: {
    marginBottom: 15,
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 12,
  },
  examplesScrollView: {
    maxHeight: 280,
  },
  exampleCard: {
    backgroundColor: '#FBF8FE',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
    borderLeftWidth: 5,
    borderLeftColor: '#7452C2',
  },
  questionContainer: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 2,
    borderBottomColor: '#FBF8FE',
  },
  questionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C94F6D',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  questionText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#C94F6D',
    lineHeight: 24,
    fontStyle: 'italic',
  },
  answerContainer: {
    paddingTop: 4,
  },
  answerLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C3A6E8',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  answerText: {
    fontSize: 16,
    color: '#35215E',
    lineHeight: 24,
    fontWeight: '500',
    fontStyle: 'italic',
  },
});
