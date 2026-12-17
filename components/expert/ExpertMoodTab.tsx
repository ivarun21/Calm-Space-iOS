import React from 'react';
import { ScrollView } from 'react-native';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';

interface ExpertMoodTabProps {
  moodHistory: { [key: string]: string };
  dailyMoodEntries: { [key: string]: any[] };
  todayMoodProgress: { completed: number, total: number };
  onUpdateEntry?: (id: string, emoji: string, note?: string) => Promise<boolean>;
  onDeleteEntry?: (id: string) => Promise<boolean>;
}

export const ExpertMoodTab = ({
  moodHistory,
  dailyMoodEntries,
  todayMoodProgress,
  onUpdateEntry,
  onDeleteEntry
}: ExpertMoodTabProps) => {
  return (
    <ScrollView
      style={{ flex: 1, width: '100%' }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }}
      keyboardShouldPersistTaps="handled"
    >
      <MoodCalendar
        moodHistory={moodHistory}
        dailyMoodEntries={dailyMoodEntries}
        todayMoodProgress={todayMoodProgress}
        onUpdateEntry={onUpdateEntry}
        onDeleteEntry={onDeleteEntry}
      />
    </ScrollView>
  );
};
