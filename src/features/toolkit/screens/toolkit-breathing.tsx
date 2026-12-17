import { logger } from '@/lib/logger';
import { starBreathingPhase } from '@/lib/toolkitLogic';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

// Box Breathing Visual Guide component (imported from home page)
function BoxBreathingGuide({ duration = 4000, isActive = true }: { duration?: number; isActive?: boolean }) {
  // Scale a fixed-size square instead of animating width/height on the JS thread.
  const scale = React.useRef(new Animated.Value(1)).current;
  const [phase, setPhase] = useState('Inhale');
  const [count, setCount] = useState(0);
  const animationRef = React.useRef<Animated.CompositeAnimation | null>(null);

  React.useEffect(() => {
    if (!isActive) return;
    // Restart from a known state on resume: the previous run may have
    // been stopped mid-phase with the square partly/fully expanded.
    scale.setValue(1);
    setPhase('Inhale');
    setCount(0);
    let isMounted = true;
    const phases = ['Inhale', 'Hold', 'Exhale', 'Hold'];
    let i = 0;
    let phaseTimeout: ReturnType<typeof setTimeout>;

    function animatePhase() {
      if (!isMounted) return;

      setPhase(phases[i % 4]);

      // Stop any existing animation
      if (animationRef.current) {
        animationRef.current.stop();
      }

      if (phases[i % 4] === 'Inhale') {
        animationRef.current = Animated.timing(scale, {
          toValue: 1.8,
          duration: duration,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease)
        });

        animationRef.current.start(({ finished }) => {
          if (finished && isMounted) {
            i++;
            setCount(i);
            animatePhase();
          }
        });
      } else if (phases[i % 4] === 'Exhale') {
        animationRef.current = Animated.timing(scale, {
          toValue: 1,
          duration: duration,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease)
        });

        animationRef.current.start(({ finished }) => {
          if (finished && isMounted) {
            i++;
            setCount(i);
            animatePhase();
          }
        });
      } else {
        // Clear any existing timeout
        if (phaseTimeout) {
          clearTimeout(phaseTimeout);
        }

        phaseTimeout = setTimeout(() => {
          if (isMounted) {
            i++;
            setCount(i);
            animatePhase();
          }
        }, duration);
      }
    }

    animatePhase();

    return () => {
      isMounted = false;

      // Stop any running animation on cleanup
      if (animationRef.current) {
        animationRef.current.stop();
      }

      // Clear any existing timeout
      if (phaseTimeout) {
        clearTimeout(phaseTimeout);
      }
    };
  }, [duration, scale, isActive]);

  return (
    <View style={{ alignItems: 'center', marginVertical: 20 }}>
      <Animated.View style={{ width: 100, height: 100, transform: [{ scale }], borderRadius: 20, borderWidth: 4, borderColor: '#7452C2', backgroundColor: '#F7F2FC', justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ color: '#35215E', fontSize: 22, fontWeight: 'bold' }} numberOfLines={1} adjustsFontSizeToFit>{phase}</Text>
      </Animated.View>
      <Text style={{ color: '#35215E', marginTop: 10, fontSize: 16 }}>Box Breathing: 4-4-4-4</Text>
    </View>
  );
}

// Breath Pacers with Audio (imported from home page)
function BreathPacerWithAudio() {
  const [audioFiles, setAudioFiles] = useState<{ uri: string, name: string }[]>([]);
  const [currentTrack, setCurrentTrack] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showList, setShowList] = useState(false);
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const audioLoadingRef = React.useRef(false);
  const pickingRef = React.useRef(false);

  // Pause the selected soundtrack on route blur and app background.
  const pausePlayback = useCallback(() => {
    try {
      player.pause();
    } catch (error) {
      logger.warn('Unable to pause breathing audio:', error);
    }
    setIsPlaying(false);
    setCurrentTrack(null);
  }, [player]);

  useFocusEffect(
    useCallback(() => () => {
      pausePlayback();
    }, [pausePlayback])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') pausePlayback();
    });
    return () => subscription.remove();
  }, [pausePlayback]);

  const pickAudio = async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*' });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setAudioFiles(prev => [...prev, {
          uri: result.assets[0].uri,
          name: result.assets[0].name || `Track ${audioFiles.length + 1}`
        }]);
      }
    } catch (error) {
      logger.warn('Error picking audio:', error);
    } finally {
      pickingRef.current = false;
    }
  };

  const startAudio = (idx: number) => {
    if (audioLoadingRef.current || !audioFiles[idx]) return;
    audioLoadingRef.current = true;
    try {
      // SDK 55 player methods are synchronous; do not schedule playback after blur.
      player.pause();
      player.replace(audioFiles[idx].uri);
      player.play();
      setCurrentTrack(idx);
      setIsPlaying(true);
    } catch (error) {
      logger.warn('Error playing audio:', error);
      pausePlayback();
    } finally {
      audioLoadingRef.current = false;
    }
  };

  const stopAudio = () => {
    pausePlayback();
  };

  React.useEffect(() => {
    if (status.didJustFinish) {
      setIsPlaying(false);
      setCurrentTrack(null);
    }
  }, [status.didJustFinish]);

  return (
    <View style={{ alignItems: 'center', marginVertical: 20 }}>
      <Text style={{ color: '#7452C2', fontSize: 16, marginTop: 8 }}>Upload and play your own soundtracks</Text>
      <View style={{ flexDirection: 'row', marginTop: 16 }}>
        <TouchableOpacity onPress={pickAudio} style={{ marginHorizontal: 10, backgroundColor: '#7452C2', borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="Add a soundtrack">
          <Text style={{ color: '#FBF8FE', fontSize: 18 }}>+</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setShowList(!showList)} style={{ marginHorizontal: 10, backgroundColor: '#F7F2FC', borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={showList ? 'Hide soundtracks' : 'Show soundtracks'} accessibilityState={{ expanded: showList }}>
          <Text style={{ color: '#35215E', fontSize: 18 }}>▼</Text>
        </TouchableOpacity>
      </View>
      {showList && (
        <View style={{ marginTop: 10, width: '100%', maxWidth: 320, backgroundColor: '#FBF8FE', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#7452C2' }}>
          {audioFiles.length === 0 ? (
            <Text style={{ color: '#7452C2', textAlign: 'center' }}>No sounds added</Text>
          ) : (
            audioFiles.map((file, idx) => (
              <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ color: '#35215E', flex: 1, minWidth: 0, marginRight: 8 }} numberOfLines={1}>{file.name}</Text>
                {isPlaying && currentTrack === idx ? (
                  <TouchableOpacity onPress={stopAudio} style={{ backgroundColor: '#C94F6D', borderRadius: 10, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Stop ${file.name}`}>
                    <Text style={{ color: '#fff' }}>Stop</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity onPress={() => startAudio(idx)} style={{ backgroundColor: '#8A72D6', borderRadius: 10, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Play ${file.name}`}>
                    <Text style={{ color: '#fff' }}>Play</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}// Customizable Breath Timer (imported from home page)
export default function ToolkitBreathing() {
  const router = useRouter();
  const [activeExercise, setActiveExercise] = useState<string | null>(null);
  const [phase, setPhase] = useState('Inhale');
  const [isRunning, setIsRunning] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));

  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  // Pause breathing animations while backgrounded so phases do not desync.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  const isActive = isScreenFocused && isAppActive;

  const size = useRef(new Animated.Value(100)).current;
  const ballX = useRef(new Animated.Value(0)).current;
  const ballY = useRef(new Animated.Value(0)).current;

  const breathingExercises = [
    {
      id: 'box',
      title: ' Box Breathing',
      description: 'Inhale for 4, hold for 4, exhale for 4, hold for 4 (perfect for focus)',
      pattern: [
        { label: 'Inhale', duration: 4000 },
        { label: 'Hold', duration: 4000 },
        { label: 'Exhale', duration: 4000 },
        { label: 'Hold', duration: 4000 },
      ]
    },
    {
      id: '478',
      title: ' 4-7-8 Breathing',
      description: 'Inhale for 4, hold for 7, exhale for 8 (great for sleep and relaxation)',
      pattern: [
        { label: 'Inhale', duration: 4000 },
        { label: 'Hold', duration: 7000 },
        { label: 'Exhale', duration: 8000 },
      ]
    },
    {
      id: 'equal',
      title: ' Star Breathing',
      description: 'Inhale for 6, exhale for 6 (calming and balancing)',
      pattern: [
        { label: 'Inhale', duration: 6000 },
        { label: 'Exhale', duration: 6000 },
      ]
    }
  ];

  useEffect(() => {
    let isMounted = true;
    let currentPhaseIndex = 0;
    let starStepCount = 0;
    let animationTimeout: ReturnType<typeof setTimeout> | undefined;
    let currentAnimation: Animated.CompositeAnimation | null = null;

    if (isRunning && activeExercise && isActive) {
      const exercise = breathingExercises.find(ex => ex.id === activeExercise);
      if (!exercise) return;

      const animateBreathing = () => {
        if (!isMounted || !isRunning) return;

        // 4-7-8 breathing ball animation on perfect triangle
        if (activeExercise === '478') {
          const currentPhase = exercise.pattern[currentPhaseIndex];
          setPhase(currentPhase.label);
          let targetX = 0;
          let targetY = 0;

          // Set ball position based on phase for perfect triangle movement
          if (currentPhase.label === 'Inhale') {
            // Move from bottom left to top center (inhale up the left side)
            targetX = 0; // Top center of triangle
            targetY = -60; // Top of triangle
          } else if (currentPhase.label === 'Hold') {
            // Move from top to bottom right (hold down the right side)
            targetX = 60; // Bottom right corner
            targetY = 50; // Bottom level
          } else if (currentPhase.label === 'Exhale') {
            // Move from bottom right to bottom left (exhale across the bottom)
            targetX = -60; // Bottom left corner
            targetY = 50; // Bottom level
          }

          // Start ball at bottom left if this is the first animation
          if (currentPhaseIndex === 0 && currentPhase.label === 'Inhale') {
            ballX.setValue(-60);
            ballY.setValue(50);
          }

          // Stop any ongoing animation before starting a new one
          if (currentAnimation) {
            currentAnimation.stop();
          }

          // Animate both X and Y together for smooth triangle movement
          currentAnimation = Animated.parallel([
            Animated.timing(ballX, {
              toValue: targetX,
              duration: currentPhase.duration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            }),
            Animated.timing(ballY, {
              toValue: targetY,
              duration: currentPhase.duration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            })
          ]);

          currentAnimation.start(({ finished }) => {
            if (!isMounted || !isRunning) return;
            if (finished) {
              currentPhaseIndex = (currentPhaseIndex + 1) % exercise.pattern.length;
              // Clear any existing timeout
              if (animationTimeout) {
                clearTimeout(animationTimeout);
              }
              animateBreathing();
            }
          });

          return;
        }

        // Star breathing - ball moves around 5-pointed star
        if (activeExercise === 'equal') {
          // 5-pointed star coordinates (5 peaks)
          // Starting from top, going clockwise
          const starPoints = [
            { x: 0, y: -80 },       // Top peak (Point 1)
            { x: 76, y: -25 },      // Right upper peak (Point 2)
            { x: 47, y: 65 },       // Right lower peak (Point 3)
            { x: -47, y: 65 },      // Left lower peak (Point 4)
            { x: -76, y: -25 },     // Left upper peak (Point 5)
          ];

          const nextPointIndex = (currentPhaseIndex + 1) % starPoints.length;
          const targetPoint = starPoints[nextPointIndex];

          // Phase alternates strictly by step: with 5 points, labelling
          // points gave Inhale at both point 5 and point 1, i.e. two
          // inhales in a row on the wrap.
          setPhase(starBreathingPhase(starStepCount));

          // Start ball at first position if this is the first animation
          if (starStepCount === 0) {
            ballX.setValue(starPoints[0].x);
            ballY.setValue(starPoints[0].y);
          }

          // Stop any ongoing animation before starting a new one
          if (currentAnimation) {
            currentAnimation.stop();
          }

          // Use 6 seconds for each movement (matching the pattern duration)
          const movementDuration = 6000;

          // Animate ball to next peak point
          currentAnimation = Animated.parallel([
            Animated.timing(ballX, {
              toValue: targetPoint.x,
              duration: movementDuration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            }),
            Animated.timing(ballY, {
              toValue: targetPoint.y,
              duration: movementDuration,
              useNativeDriver: true,
              easing: Easing.inOut(Easing.ease)
            })
          ]);

          currentAnimation.start(({ finished }) => {
            if (!isMounted || !isRunning) return;
            if (finished) {
              currentPhaseIndex = nextPointIndex;
              starStepCount += 1;
              // Clear any existing timeout
              if (animationTimeout) {
                clearTimeout(animationTimeout);
              }
              animateBreathing();
            }
          });

          return;
        } else {
          // Box breathing: BoxBreathingGuide owns the phase and scale.
          // A second parent timer here only desynced from the guide.
          return;
        }
      };

      animateBreathing();
    }

    return () => {
      isMounted = false;
      // Stop any running animations on cleanup
      if (currentAnimation) {
        currentAnimation.stop();
      }
      // Clear any existing timeout
      if (animationTimeout) {
        clearTimeout(animationTimeout);
      }
    };
  }, [isRunning, activeExercise, isActive, size, ballX, ballY]);

  const startExercise = (exerciseId: string) => {
    if (isRunning) return;
    // No delayed writes that could reactivate this screen after navigating away.
    size.setValue(100);
    ballX.setValue(-60);
    ballY.setValue(40);
    setActiveExercise(exerciseId);
    setIsRunning(true);
  };

  const stopExercise = () => {
    setIsRunning(false);
    setActiveExercise(null);
    setPhase('Ready');
    size.setValue(100);
    ballX.setValue(-60);
    ballY.setValue(40);
  };

  return (
    <View style={styles.container}>
      <View style={styles.gradientBackground} />

      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
  <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Breathing Exercises</Text>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        <Text style={styles.description}>
          Deep breathing exercises help reduce stress, anxiety, and promote relaxation. Choose an exercise below to begin.
        </Text>

        {/* Breathing Animation */}
        {activeExercise && (
          <View style={styles.animationContainer}>
            {/* Enhanced Box Breathing Components when Box Breathing is active */}
            {activeExercise === 'box' && (
              <View style={styles.enhancedBoxBreathingContainer}>
                <Text style={styles.activeExerciseTitle}>Box Breathing</Text>

                {/* Box Breathing Guide */}
                <View style={styles.breathingComponentCard}>
                  <Text style={styles.componentTitle}>Box Breathing Guide</Text>
                  <BoxBreathingGuide isActive={isActive} />
                </View>

                {/* Breath Pacer with Audio */}
                <View style={styles.breathingComponentCard}>
                  <Text style={styles.componentTitle}>Audio-Enhanced Breathing</Text>
                  <BreathPacerWithAudio />
                </View>
              </View>
            )}

            {/* Perfect Triangle visualization for 4-7-8 Breathing */}
            {activeExercise === '478' && (
              <View style={styles.triangleContainer}>
                <View style={styles.perfectTriangle}>
                  {/* Perfect triangle using border styles */}
                  <View style={styles.triangleShape} />

                  {/* Animated ball moving around the triangle */}
                  <Animated.View style={[
                    styles.animatedBall,
                    {
                      transform: [
                        { translateX: ballX },
                        { translateY: ballY }
                      ]
                    }
                  ]} />

                  {/* Phase labels at triangle vertices */}
                  <Text style={[styles.phaseLabel, styles.topLabel]}>Inhale (4s)</Text>
                  <Text style={[styles.phaseLabel, styles.rightLabel]}>Hold (7s)</Text>
                  <Text style={[styles.phaseLabel, styles.leftLabel]}>Exhale (8s)</Text>
                </View>

                {/* Current phase display */}
                <View style={styles.phaseDisplayContainer}>
                  <Text style={styles.currentPhaseText}>{phase}</Text>
                  <Text style={styles.triangleInstructions}>Follow the breathing pattern around the triangle</Text>
                </View>
              </View>
            )}

            {/* Star shape with moving ball for Star Breathing */}
            {activeExercise === 'equal' && (
              <View style={styles.starContainer}>
                {/* Static star background */}
                <View style={styles.starWrapper}>
                  <Text style={styles.staticStar}>⭐</Text>

                  {/* Animated ball moving around star peaks */}
                  <Animated.View style={[
                    styles.starBall,
                    {
                      transform: [
                        { translateX: ballX },
                        { translateY: ballY }
                      ]
                    }
                  ]} />
                </View>

                {/* Phase display */}
                <View style={styles.starPhaseContainer}>
                  <Text style={styles.starPhaseText}>{phase}</Text>
                  <Text style={styles.starSubText}>Follow the ball around the star</Text>
                </View>
              </View>
            )}

            <TouchableOpacity onPress={stopExercise} style={styles.stopButton} accessibilityRole="button" accessibilityLabel="Stop exercise">
              <Text style={styles.stopButtonText}>Stop</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Exercise Cards */}
        {breathingExercises.map((exercise) => (
          <View key={exercise.id} style={styles.exerciseCard}>
            <Text style={styles.exerciseTitle} numberOfLines={1} adjustsFontSizeToFit>{exercise.title}</Text>
            <Text style={styles.exerciseDescription}>{exercise.description}</Text>

            <TouchableOpacity
              onPress={() => startExercise(exercise.id)}
              style={[
                styles.startButton,
                activeExercise === exercise.id && styles.activeButton
              ]}
              disabled={isRunning}
              accessibilityRole="button"
              accessibilityLabel={activeExercise === exercise.id ? `${exercise.title.trim()} active` : `Start ${exercise.title.trim()}`}
              accessibilityState={{ disabled: isRunning }}
            >
              <Text style={[
                styles.startButtonText,
                activeExercise === exercise.id && styles.activeButtonText
              ]}>
                {activeExercise === exercise.id ? 'Active' : 'Start'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}

        {/* Tips */}
        <View style={styles.tipsCard}>
          <Text style={styles.tipsTitle}>Breathing Tips</Text>
          <Text style={styles.tipText}>• Find a comfortable, quiet place</Text>
          <Text style={styles.tipText}>• Breathe through your nose when possible</Text>
          <Text style={styles.tipText}>• Focus on your breath, not distractions</Text>
          <Text style={styles.tipText}>• Practice regularly for best results</Text>
          <Text style={styles.tipText}>• Stop if you feel dizzy or uncomfortable</Text>
        </View>
      </ScrollView>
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
    backgroundColor: '#7452C2',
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
  description: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 25,
    fontStyle: 'italic',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    padding: 15,
    borderRadius: 10,
  },
  animationContainer: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
    paddingVertical: 30,
  },
  breathingCircle: {
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  phaseText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#7452C2',
  },
  stopButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#C94F6D',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 20,
  },
  stopButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  exerciseCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 15,
    padding: 20,
    marginBottom: 15,
    elevation: 5,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  exerciseTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 8,
  },
  exerciseDescription: {
    fontSize: 16,
    color: '#7452C2',
    marginBottom: 15,
    lineHeight: 22,
  },
  startButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#7452C2',
    paddingVertical: 12,
    paddingHorizontal: 25,
    borderRadius: 25,
    alignItems: 'center',
  },
  activeButton: {
    backgroundColor: '#C3A6E8',
  },
  startButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  activeButtonText: {
    color: 'white',
  },
  tipsCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 15,
    padding: 20,
    marginTop: 10,
  },
  tipsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 15,
    textAlign: 'center',
  },
  tipText: {
    fontSize: 14,
    color: '#7452C2',
    marginBottom: 8,
    lineHeight: 20,
  },
  lineContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  animatedBall: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E2D5F0',
    borderWidth: 2,
    borderColor: '#8A72D6',
    elevation: 8,
    shadowColor: '#E2D5F0',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.6,
    shadowRadius: 6,
    zIndex: 10,
  },
  breathingLine: {
    width: 200,
    height: 160,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  verticalLine: {
    position: 'absolute',
    width: 4,
    height: 120,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    borderRadius: 2,
  },
  phaseLabel: {
    position: 'absolute',
    fontSize: 12,
    fontWeight: 'bold',
    color: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: 'rgba(53,33,94,0.25)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    textAlign: 'center',
  },
  topPhaseLabel: {
    top: -10,
    left: 20,
  },
  middlePhaseLabel: {
    top: 50,
    left: 20,
  },
  bottomPhaseLabel: {
    bottom: -10,
    left: 20,
  },
  phaseDisplayContainer: {
    marginTop: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 15,
  },
  currentPhaseText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
  },
  enhancedBreathingSection: {
    marginVertical: 20,
    padding: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    marginBottom: 20,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  breathingComponentCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    elevation: 5,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  componentTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    textAlign: 'center',
    marginBottom: 10,
  },
  enhancedBoxBreathingContainer: {
    width: '100%',
    paddingHorizontal: 10,
  },
  activeExerciseTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    marginBottom: 20,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  // Perfect Triangle styles for 4-7-8 breathing
  triangleContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  perfectTriangle: {
    width: 220,
    height: 200,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  triangleShape: {
    position: 'absolute',
    width: 0,
    height: 0,
    borderLeftWidth: 80,
    borderRightWidth: 80,
    borderBottomWidth: 140,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: 'rgba(255, 255, 255, 0.9)',
    borderStyle: 'solid',
    top: 10,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  topLabel: {
    position: 'absolute',
    top: -10,
    left: '50%',
    transform: [{ translateX: -50 }],
    fontSize: 14,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    textShadowColor: 'rgba(53,33,94,0.35)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  rightLabel: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    fontSize: 14,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    textShadowColor: 'rgba(53,33,94,0.35)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  leftLabel: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    fontSize: 14,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    textShadowColor: 'rgba(53,33,94,0.35)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  triangleInstructions: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
    marginTop: 5,
    fontStyle: 'italic',
  },
  starContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  starWrapper: {
    width: 200,
    height: 200,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  staticStar: {
    fontSize: 160,
    textAlign: 'center',
    color: '#E2D5F0',
    textShadowColor: 'rgba(255, 215, 0, 0.5)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 15,
  },
  starBall: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#A589E8',
    borderWidth: 2,
    borderColor: '#FFF',
    elevation: 8,
    shadowColor: '#A589E8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.8,
    shadowRadius: 6,
    zIndex: 10,
  },
  breathingStar: {
    textAlign: 'center',
    textShadowColor: 'rgba(255, 215, 0, 0.8)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 20,
  },
  starPhaseContainer: {
    marginTop: 20,
    alignItems: 'center',
  },
  starPhaseText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    textShadowColor: 'rgba(53,33,94,0.35)',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
  },
  starSubText: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 5,
    fontStyle: 'italic',
  },
});
