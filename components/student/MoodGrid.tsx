// All moods in fixed rows (3 + 3 + 2) so every mood is visible at
// once — no scrolling, no half-hidden row. Used by the check-in
// modal and the calendar's change-mood picker, student and expert.
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { MOOD_EMOJIS } from '@/hooks/useMoodTracking';

export type MoodOption = (typeof MOOD_EMOJIS)[number];

const ROWS: MoodOption[][] = [
  MOOD_EMOJIS.slice(0, 3),
  MOOD_EMOJIS.slice(3, 6),
  MOOD_EMOJIS.slice(6, 8),
];

interface MoodGridProps {
  selectedEmoji?: string | null;
  disabled?: boolean;
  onSelect: (mood: MoodOption) => void;
}

export function MoodGrid({ selectedEmoji, disabled, onSelect }: MoodGridProps) {
  return (
    <View style={{ width: '100%' }}>
      {ROWS.map((row, rowIndex) => (
        <View
          key={rowIndex}
          style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: rowIndex < ROWS.length - 1 ? 10 : 0 }}
        >
          {row.map((mood) => {
            const isSelected = selectedEmoji === mood.emoji;
            return (
              <TouchableOpacity
                key={mood.emoji}
                style={{
                  flex: row.length === 2 ? 0.32 : 1,
                  minHeight: 76,
                  paddingVertical: 10,
                  paddingHorizontal: 4,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 16,
                  borderWidth: 2,
                  borderColor: isSelected ? Colors.secondary : Colors.accentLight,
                  backgroundColor: isSelected ? Colors.accentLight : Colors.white,
                  shadowColor: Colors.shadow,
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.15,
                  shadowRadius: 3,
                  elevation: 2,
                }}
                onPress={() => onSelect(mood)}
                disabled={disabled}
                accessibilityState={{ disabled: !!disabled, selected: isSelected }}
                accessibilityRole="button"
                accessibilityLabel={`Select ${mood.label} mood`}
              >
                <Text style={{ fontSize: 34 }}>{mood.emoji}</Text>
                <Text style={{ fontSize: 12, textAlign: 'center', marginTop: 4, color: Colors.primary, fontWeight: '600' }} numberOfLines={1}>
                  {mood.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}
