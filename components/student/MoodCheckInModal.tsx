import React, { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TextInput, View, KeyboardAvoidingView, Platform, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Colors } from '@/constants/Colors';
import { MoodGrid } from '@/components/student/MoodGrid';
import { FIELD_LIMITS } from '@/lib/validation';

// Pasted control characters never belong in a stored note (newlines/tabs ok).
const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
import { Alert } from '@/lib/appAlert';

interface MoodCheckInModalProps {
  visible: boolean;
  onClose: () => void;
  // Closing without choosing skips this slot for good (not re-asked).
  onSkip?: () => void;
  onSelectMood: (mood: string, note?: string) => void | Promise<string | boolean | void>;
  // Kept in the props contract for existing callers; the one-tap flow
  // below no longer needs a note-update / undo / support second step.
  onUpdateMoodNote?: (id: string, mood: string, note: string) => Promise<boolean>;
  onUndoMood?: (id: string) => Promise<boolean>;
  onOpenSupport?: () => void;
  onOpenToolkit?: () => void;
  studentName: string;
  currentPromptInfo: { timeLabel: string, scheduleKey: string } | null;
  todayMoodProgress: { completed: number, total: number };
  missedPromptsQueue: any[];
}

export const MoodCheckInModal = ({
  visible,
  onClose,
  onSkip,
  onSelectMood,
  studentName,
  currentPromptInfo,
  todayMoodProgress,
  missedPromptsQueue,
}: MoodCheckInModalProps) => {
  const reducedMotion = useReducedMotion();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selected, setSelected] = useState<{ emoji: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const submissionInFlight = useRef(false);

  const resetAndClose = () => {
    setSelected(null);
    setNote('');
    onClose();
  };

  const skipAndClose = () => {
    onSkip?.();
    resetAndClose();
  };

  // One tap is the whole flow: tapping a mood saves it and the popup
  // closes by itself — no Done button, no second step. A note typed
  // before tapping goes with the entry. Only a failed save keeps the
  // popup open so the user can tap again.
  const submitMood = async (mood: { emoji: string; label: string }) => {
    if (submissionInFlight.current) return;
    setSelected(mood);
    submissionInFlight.current = true;
    setIsSubmitting(true);
    try {
      const result = await onSelectMood(mood.emoji, note.trim());
      if (result === false) { setSelected(null); return; }
      resetAndClose();
    } catch {
      setSelected(null);
      Alert.alert('Save failed', 'Unable to save your mood. Please try again.');
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={() => { if (!isSubmitting) skipAndClose(); }}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay }}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={() => { if (!isSubmitting) skipAndClose(); }}
          accessibilityRole="button"
          accessibilityLabel="Close mood check-in"
        />
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{
              backgroundColor: Colors.white,
              borderRadius: 25,
              padding: 16,
              alignItems: 'center',
              width: '90%',
              maxWidth: 360,
              maxHeight: '85%',
              shadowColor: Colors.shadow,
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.3,
              shadowRadius: 8,
              elevation: 10,
              borderWidth: 2,
              borderColor: Colors.accent
            }}
          >
            <ScrollView
              style={{ width: '100%', flexShrink: 1 }}
              contentContainerStyle={{ alignItems: 'center', paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
            <Text style={{ fontSize: 24, marginBottom: 6, color: Colors.text, fontWeight: 'bold', textAlign: 'center', maxWidth: '100%' }} numberOfLines={2}>
              🌟 Mood Check-In
            </Text>

            {currentPromptInfo && (
              <View style={{ width: '100%', marginBottom: 10 }}>
                <Text style={{ fontSize: 14, color: Colors.primary, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                  {currentPromptInfo.timeLabel}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginBottom: 5 }}>
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <View
                      key={num}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 15,
                        backgroundColor: todayMoodProgress.completed >= num ? Colors.primary : Colors.backgroundLight,
                        marginHorizontal: 3,
                        justifyContent: 'center',
                        alignItems: 'center',
                        borderWidth: 2,
                        borderColor: currentPromptInfo.scheduleKey === `slot_${num}` ? Colors.accent : 'transparent'
                      }}
                    >
                      <Text style={{ color: todayMoodProgress.completed >= num ? Colors.white : Colors.textSecondary, fontSize: 12, fontWeight: 'bold' }}>
                        {num}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={{ fontSize: 12, color: Colors.textSecondary, textAlign: 'center' }}>
                  Check-in {todayMoodProgress.completed + 1} of 6 today
                </Text>
                {missedPromptsQueue.length > 1 && (
                  <Text style={{ fontSize: 11, color: '#C98E36', textAlign: 'center', marginTop: 5 }}>
                    ⏰ {missedPromptsQueue.length} pending check-ins
                  </Text>
                )}
              </View>
            )}

            <Text style={{ fontSize: 16, color: Colors.textSecondary, textAlign: 'center', marginBottom: 10 }} numberOfLines={3}>
              Hi {studentName}! How are you feeling right now?
            </Text>

            <View style={{ width: '100%', marginBottom: 14 }}>
              <MoodGrid
                selectedEmoji={selected?.emoji}
                disabled={isSubmitting}
                onSelect={(mood) => { void submitMood(mood); }}
              />
            </View>
            <View style={{ width: '100%' }}>
              <TextInput
                value={note}
                onChangeText={(text) => { setNote(stripControlChars(text)); }}
                placeholder="Add a note first (optional)"
                placeholderTextColor={Colors.textLight}
                maxLength={FIELD_LIMITS.moodNote}
                multiline
                accessibilityLabel="Mood note"
                style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 12, minHeight: 48, color: Colors.text, marginBottom: 12 }}
              />
              <Text style={{ color: Colors.textSecondary, textAlign: 'center', marginBottom: 8 }}>
                Tap a mood — it saves and closes by itself.
              </Text>
            </View>
            {isSubmitting && <ActivityIndicator size="small" color={Colors.primary} accessibilityLabel="Saving mood" />}
            </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};
