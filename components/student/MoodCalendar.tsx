import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { Colors } from '@/constants/Colors';
import { countCompletedMoodSlots } from '@/lib/moodSafety';
import { getTodayKey } from '@/hooks/useMoodTracking';
import { MoodGrid } from '@/components/student/MoodGrid';
import { Alert } from '@/lib/appAlert';
import { moodRecommendation } from '@/lib/moodRecommendation';

interface MoodCalendarProps {
  moodHistory: { [key: string]: string };
  dailyMoodEntries: { [key: string]: any[] };
  todayMoodProgress: { completed: number, total: number };
  onUpdateEntry?: (id: string, emoji: string, note?: string) => Promise<boolean>;
  onDeleteEntry?: (id: string) => Promise<boolean>;
}

export const MoodCalendar = ({
  moodHistory,
  dailyMoodEntries,
  todayMoodProgress, onUpdateEntry, onDeleteEntry
}: MoodCalendarProps) => {
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
  const [changeTarget, setChangeTarget] = useState<{ id: string; notes?: string } | null>(null);
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());

  const generateCalendar = () => {
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const calendar: (number | null)[] = [];

    for (let i = 0; i < firstDay; i++) calendar.push(null);
    for (let day = 1; day <= daysInMonth; day++) calendar.push(day);

    return calendar;
  };

  const getMoodForDate = (day: number | null): string => {
    if (day === null) return '';
    const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return moodHistory[dateKey] || '';
  };

  const handleCalendarPress = (day: number) => {
    const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayEntries = dailyMoodEntries[dateKey];

    if (dayEntries && dayEntries.length > 0) {
      // Time order, and progress counts distinct slots, not raw rows.
      const sortedEntries = [...dayEntries].sort((a: any, b: any) =>
        String(a.time ?? '').localeCompare(String(b.time ?? '')));
      let entriesText = `📊 Mood check-ins for this day (${countCompletedMoodSlots(sortedEntries)}/6):\n\n`;
      sortedEntries.forEach((entry: any, index: number) => {
        entriesText += `${index + 1}. ${entry.emoji} ${entry.label} at ${entry.time}${entry.notes ? ` — ${entry.notes}` : ''}\n`;
      });

      const last = sortedEntries[sortedEntries.length - 1];
      const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [{ text: 'Close', style: 'cancel' }];
      if (last?.id && onUpdateEntry) {
        // Change-mood opens a picker with every mood visible at once
        // (3 + 3 + 2), instead of a button list hiding half of them.
        buttons.push({ text: 'Edit last', onPress: () => setChangeTarget({ id: last.id, notes: last.notes ?? '' }) });
      }
      if (last?.id && onDeleteEntry) {
        buttons.push({ text: 'Delete last', style: 'destructive', onPress: () => { void onDeleteEntry(last.id); } });
      }
      Alert.alert(`📅 ${dateKey}`, entriesText, buttons);
    } else {
      Alert.alert(`📅 ${dateKey}`, "No mood entries found for this date.");
    }
  };

  const calendar = generateCalendar();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Month navigation must roll the year over (Dec -> Jan is next year).
  // Aaj ke sabse taaza mood par sujhaav, calendar ke upar.
  const todayEntries = [...(dailyMoodEntries[getTodayKey()] ?? [])]
    .sort((a: any, b: any) => String(a.time ?? '').localeCompare(String(b.time ?? '')));
  const latestToday = todayEntries[todayEntries.length - 1];
  const recommendation = moodRecommendation(latestToday?.label || latestToday?.emoji || moodHistory[getTodayKey()]);

  const goToPreviousMonth = () => {
    if (currentMonth === 0) { setCurrentMonth(11); setCurrentYear(prev => prev - 1); }
    else setCurrentMonth(prev => prev - 1);
  };
  const goToNextMonth = () => {
    if (currentMonth === 11) { setCurrentMonth(0); setCurrentYear(prev => prev + 1); }
    else setCurrentMonth(prev => prev + 1);
  };

  return (
    <View style={{ alignItems: 'center', backgroundColor: Colors.backgroundLight, borderRadius: 20, paddingVertical: 20, paddingHorizontal: 8, borderWidth: 1, borderColor: Colors.border, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <Text style={{ color: Colors.text, fontSize: 32, fontWeight: 'bold', marginBottom: 10, maxWidth: '100%' }} numberOfLines={1} adjustsFontSizeToFit>Mood Calendar</Text>

      <View
        accessible
        accessibilityLabel={`${recommendation.title}. ${recommendation.thought} ${recommendation.suggestion}`}
        style={{ width: '100%', backgroundColor: Colors.white, borderRadius: 16, borderWidth: 1, borderColor: Colors.accentLight, paddingVertical: 14, paddingHorizontal: 16, marginBottom: 16 }}
      >
        <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: 'bold', textAlign: 'center' }}>{recommendation.title}</Text>
        <Text style={{ color: Colors.text, fontSize: 14, textAlign: 'center', marginTop: 6, lineHeight: 20 }}>{recommendation.thought}</Text>
        <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 }}>{recommendation.suggestion}</Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15, width: '100%', justifyContent: 'center' }}>
        <TouchableOpacity
          onPress={goToPreviousMonth}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
        >
          <Text style={{ fontSize: 24 }}>‹</Text>
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '600', flex: 1, maxWidth: 220, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
          {monthNames[currentMonth]} {currentYear}
        </Text>
        <TouchableOpacity
          onPress={goToNextMonth}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Next month"
        >
          <Text style={{ fontSize: 24 }}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
        {calendar.map((day, index) => {
          const isToday = day && `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` === getTodayKey();
          return (
            <TouchableOpacity
              key={index}
              style={{
                // 7 columns that shrink on narrow screens instead of overflowing.
                width: '12.2%', minHeight: 55, alignItems: 'center', justifyContent: 'center', margin: '0.55%',
                backgroundColor: isToday ? Colors.accent + '30' : Colors.white,
                borderRadius: 12, borderWidth: 1, borderColor: isToday ? Colors.primary : Colors.border
              }}
              onPress={() => day && handleCalendarPress(day)}
              disabled={!day}
              accessible={!!day}
              accessibilityRole={day ? 'button' : undefined}
              accessibilityLabel={day ? `${day} ${monthNames[currentMonth]} ${currentYear}${getMoodForDate(day) ? `, mood ${getMoodForDate(day)}` : ', no mood recorded'}${isToday ? ', today' : ''}` : undefined}
              accessibilityState={{ selected: !!isToday }}
            >
              {day && (
                <>
                  <Text style={{ fontSize: 18 }}>{getMoodForDate(day)}</Text>
                  <Text style={{ fontSize: 11 }}>{day}</Text>
                </>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      <Modal visible={!!changeTarget} transparent animationType="fade" onRequestClose={() => setChangeTarget(null)}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay, padding: 20 }}>
          <Pressable style={StyleSheet.absoluteFillObject} onPress={() => setChangeTarget(null)} accessibilityRole="button" accessibilityLabel="Close change mood" />
          <View style={{ backgroundColor: Colors.white, borderRadius: 25, padding: 18, width: '100%', maxWidth: 360, maxHeight: '88%', borderWidth: 2, borderColor: Colors.accent }}>
            <Text style={{ fontSize: 20, fontWeight: 'bold', color: Colors.text, textAlign: 'center', marginBottom: 4 }}>Change mood</Text>
            <Text style={{ fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginBottom: 14 }}>Pick the corrected mood.</Text>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            <MoodGrid onSelect={(mood) => {
              const target = changeTarget;
              setChangeTarget(null);
              if (target && onUpdateEntry) void onUpdateEntry(target.id, mood.emoji, target.notes ?? '');
            }} />
            </ScrollView>
            <TouchableOpacity onPress={() => setChangeTarget(null)} accessibilityRole="button" accessibilityLabel="Cancel" style={{ minHeight: 44, justifyContent: 'center', marginTop: 8 }}>
              <Text style={{ color: Colors.primary, fontWeight: 'bold', textAlign: 'center' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};
