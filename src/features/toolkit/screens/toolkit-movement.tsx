import React, { useCallback, useEffect, useRef, useState } from 'react';
import { remainingMs, remainingSeconds } from '@/lib/toolkitLogic';
import { useFocusEffect, useRouter } from 'expo-router';
import { AppState, Modal, ScrollView, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function ToolkitMovement() {
  const router = useRouter();

  // Shake It Out State
  const [showShakeOut, setShowShakeOut] = useState(false);
  const [shakeStep, setShakeStep] = useState(0);
  const [shakeTimer, setShakeTimer] = useState(10);
  const [isShaking, setIsShaking] = useState(false);
  const [shakeStarted, setShakeStarted] = useState(false);
  // End-time based countdown: remaining time is always derived from a
  // wall-clock end timestamp, so interval jitter cannot drift the timer.
  const shakeEndTimeRef = useRef<number | null>(null);
  const shakeRemainingMsRef = useRef(10_000);
  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));

  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  // Pause the shake countdown while backgrounded.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  // Dance and Movement Art State
  const [showDanceArt, setShowDanceArt] = useState(false);

  // Videos removed per request — showing instructions instead

  // Shake it out steps
  const shakeSteps = [
    { name: 'Shake Your Hands', duration: 10, instruction: 'Shake your hands vigorously! Let all the tension go!' },
    { name: 'Shake Your Feet', duration: 10, instruction: 'Now shake your feet! Feel the energy moving!' },
    { name: 'Shake Your Whole Body', duration: 30, instruction: 'Shake everything! Jump, wiggle, be silly! Let it all out!' },
    { name: 'Deep Breath & Stillness', duration: 10, instruction: 'Stop and take three deep breaths. Notice how alive you feel!' }
  ];

  // Shake timer effect (end-time based; pauses preserve remaining time)
  useEffect(() => {
    if (!isShaking || !isScreenFocused || !isAppActive || !showShakeOut) return undefined;
    if (shakeEndTimeRef.current === null) {
      shakeEndTimeRef.current = Date.now() + shakeRemainingMsRef.current;
    }
    let finished = false;
    const tick = () => {
      if (finished || shakeEndTimeRef.current === null) return;
      const now = Date.now();
      const leftMs = remainingMs(shakeEndTimeRef.current, now);
      setShakeTimer(remainingSeconds(shakeEndTimeRef.current, now));
      if (leftMs > 0) return;
      if (shakeStep < shakeSteps.length - 1) {
        const nextDuration = shakeSteps[shakeStep + 1]?.duration || 10;
        shakeRemainingMsRef.current = nextDuration * 1000;
        shakeEndTimeRef.current = now + nextDuration * 1000;
        setShakeStep(shakeStep + 1);
        setShakeTimer(nextDuration);
      } else {
        finished = true;
        shakeEndTimeRef.current = null;
        shakeRemainingMsRef.current = 0;
        setShakeTimer(0);
        setIsShaking(false);
        setShakeStarted(false);
        Alert.alert('Complete!', 'How does your body feel now? More alive? More relaxed?');
      }
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => {
      clearInterval(interval);
      // Preserve the remaining time so Pause/background/blur resume
      // from the same point instead of restarting the step.
      if (shakeEndTimeRef.current !== null) {
        shakeRemainingMsRef.current = remainingMs(shakeEndTimeRef.current, Date.now());
        shakeEndTimeRef.current = null;
      }
    };
    // shakeSteps is a static literal defined in the component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShaking, shakeStep, isScreenFocused, isAppActive, showShakeOut]);

  const resetStates = () => {
    setShakeStep(0);
    setShakeTimer(shakeSteps[0].duration);
    setIsShaking(false);
    setShakeStarted(false);
    shakeEndTimeRef.current = null;
    shakeRemainingMsRef.current = shakeSteps[0].duration * 1000;
  };

  // Label and behaviour match: Pause keeps the step/remaining time,
  // Resume continues it, Start begins a fresh run from step one.
  const toggleShake = () => {
    if (isShaking) {
      setIsShaking(false);
    } else if (shakeStarted) {
      setIsShaking(true);
    } else {
      setShakeStep(0);
      setShakeTimer(shakeSteps[0].duration);
      shakeEndTimeRef.current = null;
      shakeRemainingMsRef.current = shakeSteps[0].duration * 1000;
      setShakeStarted(true);
      setIsShaking(true);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F7F2FC' }}>
      {/* Header */}
      <View style={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 20, backgroundColor: '#C3A6E8' }}>
        <BackButton onPress={() => router.back()} style={{ marginBottom: 15, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }} accessibilityLabel="Go back" />
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>Movement Exercise</Text>
        <Text style={{ color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 5 }}>Connect with your body through movement</Text>
      </View>

      {/* Content */}
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 32, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <View style={{ paddingVertical: 20 }}>
          {/* Dance and Movement Art */}
          <TouchableOpacity
            style={{ backgroundColor: '#A589E8', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowDanceArt(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Dance and Movement Art</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Express yourself through creative movement</Text>
          </TouchableOpacity>

          {/* Shake It Out */}
          <TouchableOpacity
            style={{ backgroundColor: '#C94F6D', borderRadius: 20, padding: 25, marginBottom: 20, elevation: 5 }}
            onPress={() => setShowShakeOut(true)}
          >
            <Text style={{ color: '#fff', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>Shake It Out!</Text>
            <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>60 seconds of energizing movement</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Shake It Out Modal */}
      <Modal visible={showShakeOut} animationType="slide" transparent={true} onRequestClose={() => { setShowShakeOut(false); setIsShaking(false); resetStates(); }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)', justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 30, width: '90%', maxWidth: 560, maxHeight: '92%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>Shake It Out!</Text>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>

            <Text style={{ fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 15, color: '#C94F6D' }}>
              {shakeSteps[shakeStep]?.name}
            </Text>

            <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 20, color: '#35215E', lineHeight: 24 }}>
              {shakeSteps[shakeStep]?.instruction}
            </Text>

            {(isShaking || shakeStarted) && (
              <View style={{ alignItems: 'center', marginBottom: 20 }}>
                <Text style={{ fontSize: 48, fontWeight: 'bold', color: '#C94F6D' }}>{shakeTimer}</Text>
                <Text style={{ fontSize: 16, color: '#35215E' }}>seconds remaining</Text>
              </View>
            )}

            </ScrollView>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  setShowShakeOut(false);
                  setIsShaking(false);
                  resetStates();
                }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={{ backgroundColor: isShaking ? '#C94F6D' : '#8A72D6', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={toggleShake}
                accessibilityRole="button"
                accessibilityLabel={isShaking ? 'Pause shaking' : shakeStarted ? 'Resume shaking' : 'Start shaking'}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>{isShaking ? 'Pause' : shakeStarted ? 'Resume' : 'Start Shaking!'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dance and Movement Art Modal */}
      <Modal visible={showDanceArt} animationType="slide" transparent={true} onRequestClose={() => setShowDanceArt(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)', justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 30, width: '90%', maxWidth: 560, maxHeight: '92%' }}>
            <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#35215E' }}>Dance and Movement Art</Text>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 4 }}>
              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#A589E8' }}>Movement Exercise 1</Text>
                <Text style={{ color: '#35215E' }}>Guided movement prompt: Stand up, shake out your arms and legs, and move to your breath for 1 minute. Follow the steps in "Shake It Out" for structure.</Text>
              </View>

              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#A589E8' }}>Movement Exercise 2</Text>
                <Text style={{ color: '#35215E' }}>Creative movement prompt: Put on your favorite song and move freely for 2–3 minutes. Focus on how your body feels as you explore different shapes and levels.</Text>
              </View>

              <View style={{ marginBottom: 20, backgroundColor: '#fff', padding: 16, borderRadius: 10 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: '#A589E8' }}>Movement Exercise 3</Text>
                <Text style={{ color: '#35215E' }}>Cool down: Slow your movements, take three deep breaths, and notice any changes in your energy or mood.</Text>
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 20 }}>
              <TouchableOpacity
                style={{ backgroundColor: '#8B7BB5', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  setShowDanceArt(false);
                }}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
