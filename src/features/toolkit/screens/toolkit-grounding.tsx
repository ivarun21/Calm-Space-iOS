import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StatusBar, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { INPUT_LIMITS } from '@/lib/inputSafety';

const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
import { transientToolkitKeys } from '@/lib/localDataCleanup';
import { hasAnyText } from '@/lib/toolkitLogic';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function ToolkitGrounding() {
  const router = useRouter();
  // Dono input modals ke liye alag scroll: keyboard inset se card
  // keyboard ke upar uthta hai, focus par field scroll se dikhta hai.
  const grounding54321Scroll = useKeyboardSafeScroll();
  const describeWorldScroll = useKeyboardSafeScroll();
  const reducedMotion = useReducedMotion();
  const saveInFlight = useRef(false);
  const [isSaving, setIsSaving] = useState(false);

  // 5-4-3-2-1 Technique State
  const [show54321, setShow54321] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [responses54321, setResponses54321] = useState({
    see: ['', '', '', '', ''],
    feel: ['', '', '', ''],
    hear: ['', '', ''],
    smell: ['', ''],
    taste: ['']
  });

  // Describe Your World State
  const [showDescribeWorld, setShowDescribeWorld] = useState(false);
  const [worldDescription, setWorldDescription] = useState({
    sounds: '',
    smells: '',
    textures: '',
    temperature: '',
    colors: '',
    emotions: ''
  });

  // ...existing code...

  // Progressive Muscle Relaxation State
  const [showMuscleRelax, setShowMuscleRelax] = useState(false);
  const [muscleStep, setMuscleStep] = useState(0);

  // Mindful Walking State
  const [showMindfulWalk, setShowMindfulWalk] = useState(false);
  const [walkingStep, setWalkingStep] = useState(0);

  const steps54321 = [
    { title: "5 Things You Can See", count: 5, key: 'see', placeholder: "What do you see around you?" },
    { title: "4 Things You Can Feel", count: 4, key: 'feel', placeholder: "What textures or sensations do you feel?" },
    { title: "3 Things You Can Hear", count: 3, key: 'hear', placeholder: "What sounds do you hear?" },
    { title: "2 Things You Can Smell", count: 2, key: 'smell', placeholder: "What scents are around you?" },
    { title: "1 Thing You Can Taste", count: 1, key: 'taste', placeholder: "What taste is in your mouth?" }
  ];

  const muscleGroups = [
    { name: "Feet and Toes", instruction: "Curl your toes tightly for 5 seconds, then release and feel the relaxation." },
    { name: "Calves", instruction: "Tense your calf muscles by pointing your toes upward, hold for 5 seconds, then relax." },
    { name: "Thighs", instruction: "Squeeze your thigh muscles tightly, hold for 5 seconds, then let them go completely." },
    { name: "Hands and Arms", instruction: "Make tight fists and tense your arms, hold for 5 seconds, then release." },
    { name: "Shoulders", instruction: "Lift your shoulders up to your ears, hold for 5 seconds, then drop them down." },
    { name: "Face", instruction: "Scrunch your face muscles (forehead, eyes, mouth), hold for 5 seconds, then relax." }
  ];

  const walkingSteps = [
    { title: "Start Standing", instruction: "Stand still and feel your feet on the ground. Notice your posture and breathing." },
    { title: "Lift Your Foot", instruction: "Slowly lift one foot. Notice the shift in weight and balance." },
    { title: "Move Forward", instruction: "Place your foot down mindfully. Feel the connection with the ground." },
    { title: "Continue Mindfully", instruction: "Keep walking slowly, paying attention to each step and movement." },
    { title: "Notice Surroundings", instruction: "As you walk, be aware of what you see, hear, and feel around you." }
  ];

  // ...existing code...

  const save54321Response = async () => {
    if (saveInFlight.current) return;
    if (!hasAnyText(Object.values(responses54321))) {
      Alert.alert('Nothing entered yet', 'Write at least one thing you notice before completing.');
      return;
    }
    saveInFlight.current = true;
    setIsSaving(true);
    try {
      // Responses are never read back; do not persist free text in
      // plaintext storage. Sweep leftovers from older builds instead.
      const keys = await AsyncStorage.getAllKeys();
      const stale = transientToolkitKeys(keys);
      if (stale.length > 0) await AsyncStorage.multiRemove(stale);
      Alert.alert('Completed', 'Your 5-4-3-2-1 grounding session has been completed.');
      setShow54321(false);
      resetStates();
    } catch {
      Alert.alert('Error', 'Something went wrong. Your answers are still here.');
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const saveWorldDescription = async () => {
    if (saveInFlight.current) return;
    if (!hasAnyText(Object.values(worldDescription))) {
      Alert.alert('Nothing entered yet', 'Write at least one observation before completing.');
      return;
    }
    saveInFlight.current = true;
    setIsSaving(true);
    try {
      const keys = await AsyncStorage.getAllKeys();
      const stale = transientToolkitKeys(keys);
      if (stale.length > 0) await AsyncStorage.multiRemove(stale);
      Alert.alert('Completed', 'Your world description exercise is complete.');
      setShowDescribeWorld(false);
      clearWorldDescription();
    } catch {
      Alert.alert('Error', 'Something went wrong. Your answers are still here.');
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const clearWorldDescription = () => {
    setWorldDescription({
      sounds: '', smells: '', textures: '', temperature: '', colors: '', emotions: ''
    });
  };

  const resetStates = () => {
    setCurrentStep(0);
    setResponses54321({
      see: ['', '', '', '', ''],
      feel: ['', '', '', ''],
      hear: ['', '', ''],
      smell: ['', ''],
      taste: ['']
    });
    setMuscleStep(0);
    setWalkingStep(0);
  };

  const updateResponse = (key: string, index: number, value: string) => {
    setResponses54321(prev => ({
      ...prev,
      [key]: prev[key as keyof typeof prev].map((item, i) => i === index ? stripControlChars(value).slice(0, INPUT_LIMITS.toolkitShortText) : item)
    }));
  };

  // ...existing code...

  return (
    <View style={{ flex: 1, backgroundColor: '#F7F2FC' }}>
      {/* Header */}
      <View style={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 20, backgroundColor: '#8A72D6' }}>
        <BackButton onPress={() => router.back()} style={{ marginBottom: 15, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }} accessibilityLabel="Go back" />
  <Text style={{ color: '#fff', fontSize: 28, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>Grounding Techniques</Text>
        <Text style={{ color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 5 }}>Stay present and centered</Text>
      </View>

      <ScrollView style={{ flex: 1, paddingHorizontal: 20 }} contentContainerStyle={{ paddingBottom: 24, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        {/* Activity Grid */}
        <View style={{ paddingVertical: 20 }}>
          {/* 5-4-3-2-1 Technique */}
          <TouchableOpacity
            style={{ backgroundColor: '#7452C2', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 5 }}
            onPress={() => setShow54321(true)}
          >
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>🔢 5-4-3-2-1 Technique</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Use your 5 senses to ground yourself in the present moment</Text>
          </TouchableOpacity>

          {/* Describe Your World */}
          <TouchableOpacity
            style={{ backgroundColor: '#8A72D6', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 5 }}
            onPress={() => setShowDescribeWorld(true)}
          >
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Describe Your World</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Mindfully observe and describe your environment</Text>
          </TouchableOpacity>

          {/* ...existing code... */}

          {/* Progressive Muscle Relaxation */}
          <TouchableOpacity
            style={{ backgroundColor: '#C94F6D', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 5 }}
            onPress={() => setShowMuscleRelax(true)}
          >
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Progressive Muscle Relaxation</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Tense and release muscle groups to reduce stress</Text>
          </TouchableOpacity>

          {/* Mindful Walking */}
          <TouchableOpacity
            style={{ backgroundColor: '#8A72D6', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5, shadowColor: '#C3A6E8', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 5 }}
            onPress={() => setShowMindfulWalk(true)}
          >
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Mindful Walking</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Connect with your body through conscious movement</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* 5-4-3-2-1 Modal */}
      <Modal visible={show54321} animationType={reducedMotion ? "none" : "fade"} transparent onRequestClose={() => { if (!isSaving) { setShow54321(false); resetStates(); } }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.35)', justifyContent: 'center', alignItems: 'center', paddingBottom: grounding54321Scroll.keyboardInset }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '90%', maxWidth: 560, maxHeight: '100%', flexShrink: 1 }}>
            <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 25, flexShrink: 1 }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>
                {steps54321[currentStep]?.title}
              </Text>

              <ScrollView ref={grounding54321Scroll.scrollRef} onScroll={grounding54321Scroll.onScroll} scrollEventThrottle={16} style={{ maxHeight: 300, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                {steps54321[currentStep] && [...Array(steps54321[currentStep].count)].map((_, index) => (
                  <TextInput
                    key={index}
                    style={{ borderWidth: 1, borderColor: '#7452C2', borderRadius: 10, padding: 15, marginBottom: 10, fontSize: 16 }}
                    placeholder={`${index + 1}. ${steps54321[currentStep].placeholder}`}
                    value={responses54321[steps54321[currentStep].key as keyof typeof responses54321][index]}
                    onChangeText={(text) => updateResponse(steps54321[currentStep].key, index, text)}
                    onFocus={grounding54321Scroll.scrollFocusedIntoView}
                    multiline
                    maxLength={INPUT_LIMITS.toolkitShortText}
                    accessibilityLabel={`${steps54321[currentStep].title}, item ${index + 1}`}
                  />
                ))}
              </ScrollView>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, flexWrap: 'wrap', gap: 8 }}>
                <TouchableOpacity
                  style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => { setShow54321(false); resetStates(); }}
                  disabled={isSaving}
                  accessibilityState={{ disabled: isSaving }}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Cancel</Text>
                </TouchableOpacity>

                {currentStep > 0 && (
                  <TouchableOpacity
                    style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                    onPress={() => setCurrentStep(currentStep - 1)}
                  >
                    <Text style={{ color: '#fff', fontWeight: 'bold' }}>Previous</Text>
                  </TouchableOpacity>
                )}

                {currentStep < steps54321.length - 1 ? (
                  <TouchableOpacity
                    style={{ backgroundColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                    onPress={() => setCurrentStep(currentStep + 1)}
                  >
                    <Text style={{ color: '#fff', fontWeight: 'bold' }}>Next</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                    onPress={save54321Response}
                    disabled={isSaving}
                    accessibilityState={{ disabled: isSaving, busy: isSaving }}
                  >
                    <Text style={{ color: '#fff', fontWeight: 'bold' }}>{isSaving ? 'Completing...' : 'Complete'}</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 15 }}>
                {steps54321.map((_, index) => (
                  <View
                    key={index}
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: index === currentStep ? '#7452C2' : '#D8CCEE',
                      marginHorizontal: 3
                    }}
                  />
                ))}
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Describe Your World Modal */}
      <Modal visible={showDescribeWorld} animationType={reducedMotion ? "none" : "fade"} transparent onRequestClose={() => { if (!isSaving) { setShowDescribeWorld(false); clearWorldDescription(); } }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.35)', justifyContent: 'center', alignItems: 'center', paddingBottom: describeWorldScroll.keyboardInset }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '90%', maxWidth: 560, maxHeight: '100%', flexShrink: 1 }}>
            <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 25, flexShrink: 1 }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>
                🌍 Describe Your World
              </Text>

              <ScrollView ref={describeWorldScroll.scrollRef} onScroll={describeWorldScroll.onScroll} scrollEventThrottle={16} style={{ maxHeight: 400, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>What sounds do you hear?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe the sounds around you..."
                  value={worldDescription.sounds}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, sounds: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />

                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>What scents do you smell?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe any scents or smells..."
                  value={worldDescription.smells}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, smells: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />

                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>What textures can you feel?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe textures and physical sensations..."
                  value={worldDescription.textures}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, textures: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />

                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>How does the temperature feel?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe the temperature and air..."
                  value={worldDescription.temperature}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, temperature: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />

                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>What colors do you see?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe the colors and visual details..."
                  value={worldDescription.colors}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, colors: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />

                <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 5, color: '#35215E' }}>How are you feeling right now?</Text>
                <TextInput
                  style={{ borderWidth: 1, borderColor: '#8A72D6', borderRadius: 10, padding: 15, marginBottom: 15, fontSize: 16 }}
                  placeholder="Describe your current emotions and state..."
                  value={worldDescription.emotions}
                  onChangeText={(text) => setWorldDescription(prev => ({ ...prev, emotions: stripControlChars(text).slice(0, INPUT_LIMITS.toolkitLongText) }))}
                  onFocus={describeWorldScroll.scrollFocusedIntoView}
                  multiline
                  maxLength={INPUT_LIMITS.toolkitLongText}
                />
              </ScrollView>

              <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 20, flexWrap: 'wrap', gap: 8 }}>
                <TouchableOpacity
                  style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => { setShowDescribeWorld(false); clearWorldDescription(); }}
                  disabled={isSaving}
                  accessibilityState={{ disabled: isSaving }}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={saveWorldDescription}
                  disabled={isSaving}
                  accessibilityState={{ disabled: isSaving, busy: isSaving }}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>{isSaving ? 'Completing...' : 'Complete'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* ...existing code... */}

      {/* Progressive Muscle Relaxation Modal */}
      <Modal visible={showMuscleRelax} animationType={reducedMotion ? "none" : "fade"} transparent onRequestClose={() => { setShowMuscleRelax(false); resetStates(); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.35)', justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 25, width: '90%', maxWidth: 560, maxHeight: '90%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>
              💪 Progressive Muscle Relaxation
            </Text>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>

            <Text style={{ fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 15, color: '#C94F6D' }}>
              {muscleGroups[muscleStep]?.name}
            </Text>

            <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 12, color: '#35215E', lineHeight: 24 }}>
              {muscleGroups[muscleStep]?.instruction}
            </Text>

            </ScrollView>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => { setShowMuscleRelax(false); resetStates(); }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>

              {muscleStep > 0 && (
                <TouchableOpacity
                  style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => setMuscleStep(muscleStep - 1)}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Previous</Text>
                </TouchableOpacity>
              )}

              {muscleStep < muscleGroups.length - 1 ? (
                <TouchableOpacity
                  style={{ backgroundColor: '#C94F6D', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => setMuscleStep(muscleStep + 1)}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Next</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => {
                    Alert.alert('Complete!', 'You have completed the progressive muscle relaxation session.');
                    setShowMuscleRelax(false);
                    resetStates();
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Complete</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 15 }}>
              {muscleGroups.map((_, index) => (
                <View
                  key={index}
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: index === muscleStep ? '#C94F6D' : '#D8CCEE',
                    marginHorizontal: 3
                  }}
                />
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Mindful Walking Modal */}
      <Modal visible={showMindfulWalk} animationType={reducedMotion ? "none" : "fade"} transparent onRequestClose={() => { setShowMindfulWalk(false); resetStates(); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.35)', justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 25, width: '90%', maxWidth: 560, maxHeight: '90%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>
              Mindful Walking
            </Text>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>

            <Text style={{ fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 15, color: '#8A72D6' }}>
              {walkingSteps[walkingStep]?.title}
            </Text>

            <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 12, color: '#35215E', lineHeight: 24 }}>
              {walkingSteps[walkingStep]?.instruction}
            </Text>

            </ScrollView>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => { setShowMindfulWalk(false); resetStates(); }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>

              {walkingStep > 0 && (
                <TouchableOpacity
                  style={{ backgroundColor: '#7452C2', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => setWalkingStep(walkingStep - 1)}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Previous</Text>
                </TouchableOpacity>
              )}

              {walkingStep < walkingSteps.length - 1 ? (
                <TouchableOpacity
                  style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => setWalkingStep(walkingStep + 1)}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Next</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={{ backgroundColor: '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                  onPress={() => {
                    Alert.alert('Complete!', 'You have completed the mindful walking session.');
                    setShowMindfulWalk(false);
                    resetStates();
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold' }}>Complete</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 15 }}>
              {walkingSteps.map((_, index) => (
                <View
                  key={index}
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: index === walkingStep ? '#8A72D6' : '#D8CCEE',
                    marginHorizontal: 3
                  }}
                />
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
