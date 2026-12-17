import React, { useState, useCallback } from 'react';

import { supabase } from '@/lib/supabase';
import { sendLocalNotification } from '@/lib/notificationService';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import {
  completedMoodScheduleKeys,
  countCompletedMoodSlots,
  createMoodSaveGate,
  currentMoodSlot,
  getLocalDateKey,
  isCurrentMoodAccount,
  isValidLocalDateKey,
  MOOD_TIME_SLOTS,
  moodEntryDateKey,
  moodSlotForEntryTime,
  promptableMoodSlot,
} from '@/lib/moodSafety';
import {
  handledMoodScheduleKeys,
  recordMoodSlotHandled,
} from '@/lib/moodPromptState';
import { Alert } from '@/lib/appAlert';

export const MOOD_EMOJIS = [
  { emoji: '😄', label: 'Happy' },
  { emoji: '🙂', label: 'Good' },
  { emoji: '😐', label: 'Neutral' },
  { emoji: '😔', label: 'Sad' },
  { emoji: '😡', label: 'Angry' },
  { emoji: '😰', label: 'Anxious' },
  { emoji: '😖', label: 'Stressed' },
  { emoji: '🥱', label: 'Tired' },
];

export function getTodayKey() {
  // Mood calendar and reminder slots are based on the user's local day.
  return getLocalDateKey();
}

export const useMoodTracking = (userId: string | undefined, userType: string = 'STUDENT') => {
  const queryClient = useQueryClient();
  const saveGate = React.useRef(createMoodSaveGate());
  const [currentPromptInfo, setCurrentPromptInfo] = useState<{ timeLabel: string, scheduleKey: string } | null>(null);
  const [missedPromptsQueue, setMissedPromptsQueue] = useState<{ label: string, scheduleKey: string }[]>([]);
  const [sentNotificationsToday, setSentNotificationsToday] = useState<Set<string>>(new Set());
  const [lastNotificationDate, setLastNotificationDate] = useState<string>('');

  const { data: moodData = [], isLoading: isLoadingMoods, isError: isMoodQueryError, refetch: loadMoodData } = useQuery({
    queryKey: ['mood_entries', userId],
    queryFn: async () => {
      if (!userId) return [];
      // Bounded history: last 366 days, explicit cap (calendar window).
      const since = new Date();
      since.setDate(since.getDate() - 366);
      const { data, error } = await supabase
        .from('mood_entries')
        .select('*')
        .eq('user_id', userId)
        .gte('entry_date', getLocalDateKey(since))
        .order('entry_date', { ascending: false })
        .order('entry_time', { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data || []).slice().reverse();
    },
    enabled: !!userId,
    // Always re-read on mount/focus: yesterday's entry must show in
    // the calendar even if the app stayed open overnight.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  // Derived state from cached moodData
  const moodHistory = React.useMemo(() => {
    const history: { [key: string]: string } = {};
    moodData.forEach((entry: any) => {
      const key = moodEntryDateKey(entry.entry_date);
      if (key) history[key] = entry.mood_emoji;
    });
    return history;
  }, [moodData]);

  const dailyMoodEntries = React.useMemo(() => {
    const daily: { [key: string]: any[] } = {};
    moodData.forEach((entry: any) => {
      const date = moodEntryDateKey(entry.entry_date);
      if (!date) return;
      if (!daily[date]) daily[date] = [];
      daily[date].push({
        id: entry.id,
        notes: entry.notes,
        emoji: entry.mood_emoji,
        label: entry.mood_label,
        time: entry.entry_time,
        scheduled: entry.scheduled_label,
        scheduleKey: entry.schedule_key
      });
    });
    // Secondary sort by entry_time so a day's check-ins always list in
    // time order, whatever order rows arrived in.
    Object.values(daily).forEach((entries) =>
      entries.sort((a, b) => String(a.time ?? '').localeCompare(String(b.time ?? ''))));
    return daily;
  }, [moodData]);

  const todayMoodProgress = React.useMemo(() => {
    const today = getTodayKey();
    return {
      completed: countCompletedMoodSlots(dailyMoodEntries[today] ?? []),
      total: MOOD_TIME_SLOTS.length,
    };
  }, [dailyMoodEntries]);

  const detailedMoodEntries = React.useMemo(() => {
    return moodData.map((entry: any) => ({
      date: moodEntryDateKey(entry.entry_date),
      emoji: entry.mood_emoji,
      label: entry.mood_label,
      time: entry.entry_time,
      scheduled: entry.scheduled_label,
      scheduleKey: entry.schedule_key,
      notes: entry.notes
    }));
  }, [moodData]);

  const checkForMoodPrompt = useCallback(async () => {
    if (!userId) return false;
    const now = new Date();
    const today = getTodayKey();

    if (lastNotificationDate !== today) {
      setSentNotificationsToday(new Set());
      setLastNotificationDate(today);
    }

    // Only the current window can prompt; expired windows are gone.
    if (!currentMoodSlot(now)) {
      setCurrentPromptInfo(null);
      setMissedPromptsQueue([]);
      return false;
    }

    try {
      const { data: todayMoods, error } = await supabase
        .from('mood_entries')
        .select('schedule_key, entry_time')
        .eq('user_id', userId)
        .eq('entry_date', today);

      // If today's entries cannot be read, do not prompt: we cannot know
      // whether this slot is already done, and a duplicate prompt/save
      // is worse than a missed one.
      if (error) {
        logger.warn('Mood prompt check skipped: today entries unavailable');
        setCurrentPromptInfo(null);
        setMissedPromptsQueue([]);
        return false;
      }

      // A slot counts as handled when an entry exists for it OR it was
      // saved/skipped/deleted before (server + device marks). The marks
      // are what stop a re-ask after delete and after logout/login.
      const handledSlots = await handledMoodScheduleKeys(userId, today);
      const completedSlots = new Set([
        ...completedMoodScheduleKeys(todayMoods ?? []),
        ...handledSlots,
      ]);
      const slot = promptableMoodSlot(now, completedSlots);
      if (!slot) {
        setCurrentPromptInfo(null);
        setMissedPromptsQueue([]);
        return false;
      }

      if (!sentNotificationsToday.has(slot.scheduleKey)) {
        await sendLocalNotification('😊 Time for Mood Check-in', `${slot.label} - How are you feeling right now?`, { type: 'mood_reminder' });
        setSentNotificationsToday(prev => new Set(prev).add(slot.scheduleKey));
      }
      setCurrentPromptInfo({ timeLabel: slot.label, scheduleKey: slot.scheduleKey });
      setMissedPromptsQueue([{ label: slot.label, scheduleKey: slot.scheduleKey }]);
      return true;
    } catch (err) {
      logger.error('Error in checkForMoodPrompt:', err);
      setCurrentPromptInfo(null);
      setMissedPromptsQueue([]);
    }
    return false;
  }, [userId, lastNotificationDate, sentNotificationsToday]);

  const saveMood = async (mood: string, notes: string = '') => {
    if (!userId) {
      logger.warn('Cannot save mood without an account');
      return false;
    }

    // Two fast taps must not send simultaneous inserts for the same check-in.
    if (!saveGate.current.enter()) return false;

    try {
      // A mounted screen can outlive a sign-out or account switch. Do not
      // write personal wellness notes under a stale account identity.
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isCurrentMoodAccount(userId, identity.user?.id)) {
        Alert.alert('Sign in required', 'Please sign in again before saving your mood.');
        return false;
      }

      const moodDataInfo = MOOD_EMOJIS.find(m => m.emoji === mood);
      if (!moodDataInfo) {
        Alert.alert('Choose a mood', 'Please select a mood before saving.');
        return false;
      }

      const now = new Date();
      const entryDate = getLocalDateKey(now);
      if (!isValidLocalDateKey(entryDate)) {
        Alert.alert('Save Failed', 'Unable to save your mood. Please try again.');
        return false;
      }
      // A prompt left open past its window saves as unscheduled rather
      // than back-filling an expired slot. With no prompt state (race
      // on open / notification tap) a save inside a slot window still
      // belongs to that slot — saving it unscheduled used to make the
      // app ask again and pile a second entry into the same slot.
      const activeSlot = currentMoodSlot(now);
      const promptStillCurrent =
        !!currentPromptInfo && activeSlot?.scheduleKey === currentPromptInfo.scheduleKey;
      const finalSlot = promptStillCurrent
        ? activeSlot
        : !currentPromptInfo
          ? activeSlot
          : null;
      const finalScheduleKey = finalSlot?.scheduleKey ?? '';
      const finalScheduledLabel = finalSlot
        ? (promptStillCurrent ? currentPromptInfo.timeLabel : finalSlot.label)
        : 'Unscheduled';
      const moodEntry = {
        user_id: userId,
        user_type: userType || 'STUDENT',
        mood_emoji: mood,
        mood_label: moodDataInfo.label,
        entry_date: entryDate,
        entry_time: now.toLocaleTimeString('en-GB', { hour12: false }),
        scheduled_label: finalScheduledLabel,
        schedule_key: finalScheduleKey,
        notes: notes.trim() || null,
      };

      // One slot, one entry: saving again in the same slot updates the
      // existing row instead of inserting a duplicate.
      let savedId: string | null = null;
      let saveError: unknown = null;
      const updateExistingSlotEntry = async (): Promise<boolean> => {
        const { data: existing } = await supabase
          .from('mood_entries')
          .select('id')
          .eq('user_id', userId)
          .eq('entry_date', entryDate)
          .eq('schedule_key', finalScheduleKey)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!existing?.id) return false;
        const { error } = await supabase
          .from('mood_entries')
          .update({
            mood_emoji: moodEntry.mood_emoji,
            mood_label: moodEntry.mood_label,
            entry_time: moodEntry.entry_time,
            scheduled_label: moodEntry.scheduled_label,
            notes: moodEntry.notes,
          })
          .eq('id', existing.id)
          .eq('user_id', userId);
        if (error) { saveError = error; return false; }
        savedId = existing.id;
        return true;
      };

      if (!finalScheduleKey || !(await updateExistingSlotEntry())) {
        if (!saveError) {
          const { data: inserted, error } = await supabase
            .from('mood_entries')
            .insert([moodEntry])
            .select('id')
            .maybeSingle();
          if (error) {
            // Unique slot index (20261217 migration) caught a race:
            // the row exists now, so update it instead of failing.
            const code = (error as { code?: string }).code;
            if (!(finalScheduleKey && code === '23505' && await updateExistingSlotEntry())) {
              saveError = error;
            }
          } else {
            savedId = inserted?.id ?? null;
          }
        }
      }

      if (saveError) {
        logger.warn('Mood entry could not be saved');
        Alert.alert('Save Failed', 'Unable to save your mood. Please try again.');
        return false;
      }
      const inserted = savedId ? { id: savedId } : null;
      if (finalScheduleKey) {
        await recordMoodSlotHandled(userId, entryDate, finalScheduleKey, 'done');
      }

      // A successful database insert must not be reported as failed just
      // because refreshing the read cache encounters a transient error.
      try {
        await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
      } catch {
        logger.warn('Mood entry saved; refreshing history failed');
      }
      setCurrentPromptInfo(null);
      return inserted?.id ?? true;
    } catch {
      logger.warn('Unexpected failure while saving mood');
      Alert.alert('Error', 'Unable to save your mood. Please try again.');
      return false;
    } finally {
      saveGate.current.leave();
    }
  };

  const updateMoodEntry = async (id: string, mood: string, notes: string = '') => {
    if (!userId || !id) return false;
    const info = MOOD_EMOJIS.find(m => m.emoji === mood);
    if (!info) return false;
    const { error } = await supabase.from('mood_entries')
      .update({ mood_emoji: mood, mood_label: info.label, notes: notes.trim() || null })
      .eq('id', id).eq('user_id', userId);
    if (error) { Alert.alert('Save Failed', 'Unable to update your mood. Please try again.'); return false; }
    await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
    return true;
  };

  const deleteMoodEntry = async (id: string) => {
    if (!userId || !id) return false;
    // Read the slot before deleting: after the row is gone the slot
    // must stay handled, or the app asks for the same slot again
    // (the exact delete -> logout/login -> re-ask Varun hit).
    const { data: existing } = await supabase
      .from('mood_entries')
      .select('entry_date, schedule_key, entry_time')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    const { error } = await supabase.from('mood_entries').delete().eq('id', id).eq('user_id', userId);
    if (error) { Alert.alert('Delete Failed', 'Unable to remove this mood entry. Please try again.'); return false; }
    const entryDate = moodEntryDateKey(existing?.entry_date);
    const scheduleKey =
      existing?.schedule_key || moodSlotForEntryTime(existing?.entry_time)?.scheduleKey;
    if (entryDate && scheduleKey) {
      await recordMoodSlotHandled(userId, entryDate, scheduleKey, 'deleted');
    }
    await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
    return true;
  };

  // Closing the popup without choosing is a skip for this slot: mark it
  // handled so it is not asked again on the next open/login.
  const dismissMoodPrompt = useCallback(async () => {
    if (!userId || !currentPromptInfo) return;
    const { scheduleKey } = currentPromptInfo;
    setCurrentPromptInfo(null);
    setMissedPromptsQueue([]);
    await recordMoodSlotHandled(userId, getTodayKey(), scheduleKey, 'skipped');
  }, [userId, currentPromptInfo]);

  return {
    updateMoodEntry, deleteMoodEntry, dismissMoodPrompt,
    moodHistory, dailyMoodEntries, detailedMoodEntries, todayMoodProgress,
    currentPromptInfo, missedPromptsQueue, loadMoodData, checkForMoodPrompt, saveMood, isLoadingMoods, isMoodQueryError
  };
};
