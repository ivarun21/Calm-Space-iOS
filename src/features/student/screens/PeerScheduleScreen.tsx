import { logger } from '@/lib/logger';
import { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Modal, Platform, TextInput, StatusBar } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { Colors } from '@/constants/Colors';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ensureAutoSlots, markAutoSlotDateCleared } from '@/lib/autoSchedule';
import {
  autoGenerateMarkerKey,
  isBookedSlot,
  validateCustomSlot,
} from '@/lib/peerScheduleSafety';
import { formatSlotTime } from '@/lib/bookingSlots';
import { validateTimeOfDay } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface TimeSlot {
  id?: string;
  peer_id?: string;
  date: string;
  start_time: string;
  end_time: string;
  is_available: boolean;
  peer_name?: string;
  peer_registration_number?: number;
}

const DEFAULT_SLOTS = [
  { start: '08:00:00', end: '08:50:00' },
  { start: '09:00:00', end: '09:50:00' },
  { start: '10:00:00', end: '10:50:00' },
  { start: '11:00:00', end: '11:50:00' },
  { start: '12:00:00', end: '12:50:00' },
  { start: '14:00:00', end: '14:50:00' },
  { start: '15:00:00', end: '15:50:00' },
];

const generateDefaultSlots = (date: Date): TimeSlot[] => {
  const dateString = formatDateToLocalString(date);
  return DEFAULT_SLOTS.map(slot => ({
    date: dateString,
    start_time: slot.start,
    end_time: slot.end,
    is_available: true,
  }));
};

const formatDateToLocalString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function PeerSchedule() {
  const router = useRouter();

  const {session } = useAuth();
  const {data: profile} = useProfile(session?.user.id);

  const [loading, setLoading] = useState(false);
  // A ref locks writes synchronously, before React can commit loading state.
  const slotMutationInFlight = useRef(false);
  // Only the latest month/date load may publish: a slow response for
  // a previously viewed month/date must not overwrite the current one.
  const scheduleLoadSeq = useRef(0);
  const slotLoadSeq = useRef(0);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [customSlotModalVisible, setCustomSlotModalVisible] = useState(false);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [allSchedules, setAllSchedules] = useState<Map<string, TimeSlot[]>>(new Map());
  const [customSlot, setCustomSlot] = useState({
    startHour: '',
    startMinute: '',
    endHour: '',
    endMinute: '',
  });


  useEffect(() => {
    // Null registration number: no slots can be matched or watched.
    if (profile?.registration_number) {
      // Default slots for the next 30 days, then show them.
      void ensureAutoSlots(profile).then(() => loadAllSchedules());
      loadAllSchedules();

      // Set up real-time subscription for schedule changes
      const channel = supabase
        .channel(uniqueChannelName(`peer_schedule_${profile.registration_number}`))
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'student_schedule',
            filter: `peer_registration_number=eq.${profile.registration_number}`,
          },
          (payload) => {
            logger.debug('Schedule changed:', payload);
            loadAllSchedules();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [currentMonth, profile]);

  const loadAllSchedules = async () => {
    if (!profile) return;
    const requestSeq = ++scheduleLoadSeq.current;
    
    try {
      const startOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
      const endOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);

      const { data, error } = await supabase
        .from('student_schedule')
        .select('*')
        .eq('peer_registration_number', profile.registration_number)
        .gte('date', formatDateToLocalString(startOfMonth))
        .lte('date', formatDateToLocalString(endOfMonth))
        .order('start_time', { ascending: true });

      if (error) throw error;
      if (scheduleLoadSeq.current !== requestSeq) return;

      const scheduleMap = new Map<string, TimeSlot[]>();
      data?.forEach(slot => {
        const dateKey = slot.date;
        if (!scheduleMap.has(dateKey)) {
          scheduleMap.set(dateKey, []);
        }
        scheduleMap.get(dateKey)?.push(slot);
      });

      setAllSchedules(scheduleMap);
    } catch (error) {
      logger.error('Error loading schedules:', error);
    }
  };

  const loadSlotsForDate = async (date: Date) => {
    if (!profile) return;
    const requestSeq = ++slotLoadSeq.current;

    setLoading(true);
    try {
      const dateString = formatDateToLocalString(date);
      const { data, error } = await supabase
        .from('student_schedule')
        .select('*')
        .eq('peer_registration_number', profile.registration_number)
        .eq('date', dateString)
        .order('start_time', { ascending: true });

      if (error) throw error;
      if (slotLoadSeq.current !== requestSeq) return;
      setSlots(data || []);
    } catch (error) {
      if (slotLoadSeq.current !== requestSeq) return;
      logger.error('Error loading slots:', error);
      Alert.alert('Error', 'Failed to load time slots.');
    } finally {
      if (slotLoadSeq.current === requestSeq) setLoading(false);
    }
  };

  const handleDatePress = async (date: Date) => {
    setSelectedDate(date);
    await loadSlotsForDate(date);
  };

  // Deleting slots opts the month out of auto-generation for good.
  const markAutoGenerateOptOut = async (date: Date) => {
    if (profile?.id) await markAutoSlotDateCleared(profile.id, formatDateToLocalString(date));
    if (!profile?.registration_number) return;
    try {
      await AsyncStorage.setItem(
        autoGenerateMarkerKey(
          profile.registration_number, date.getFullYear(), date.getMonth()),
        'opted-out',
      );
    } catch {
      // Best effort; the generated/seen marker normally already exists.
    }
  };

  const handleAddCustomSlot = async () => {
    if (!selectedDate || !profile) return;

    const { startHour, startMinute, endHour, endMinute } = customSlot;

    if (!startHour || !startMinute || !endHour || !endMinute) {
      Alert.alert('Error', 'Please fill in all time fields.');
      return;
    }

    // Empty/text/out-of-range hour or minute stops here with a
    // clear message before the overlap/past check below.
    const startCheck = validateTimeOfDay(startHour, startMinute);
    const endCheck = validateTimeOfDay(endHour, endMinute);
    if (!startCheck.ok) { Alert.alert('Invalid Input', startCheck.error); return; }
    if (!endCheck.ok) { Alert.alert('Invalid Input', endCheck.error); return; }
    const pad = (part: number) => String(part).padStart(2, '0');
    const startTime = `${pad(startCheck.hour)}:${pad(startCheck.minute)}:00`;
    const endTime = `${pad(endCheck.hour)}:${pad(endCheck.minute)}:00`;

    // Overlap + past-time check against this date's existing slots.
    const dateString = formatDateToLocalString(selectedDate);
    const validationError = validateCustomSlot({
      date: dateString,
      start_time: startTime,
      end_time: endTime,
      existingSlots: slots.filter(slot => slot.date === dateString),
    });
    if (validationError) {
      Alert.alert('Invalid Slot', validationError);
      return;
    }

    Alert.alert(
      'Add Custom Slot',
      `Add slot from ${startTime} to ${endTime}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);
              const { error } = await supabase
                .from('student_schedule')
                .insert({
                  peer_id: profile.id,
                  peer_name: profile.name,
                  peer_registration_number: profile.registration_number,
                  date: dateString,
                  start_time: startTime,
                  end_time: endTime,
                  is_available: true,
                });

              if (error) throw error;

              Alert.alert('Success', 'Custom slot added successfully!');
              setCustomSlotModalVisible(false);
              setCustomSlot({ startHour: '', startMinute: '', endHour: '', endMinute: '' });
              await loadSlotsForDate(selectedDate);
              await loadAllSchedules();
            } catch (error) {
              logger.error('Error adding custom slot:', error);
              Alert.alert('Error', 'Failed to add custom slot.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleAddDefaultSlots = async () => {
    if (!selectedDate || !profile) return;

    Alert.alert(
      'Add Default Slots',
      'Add default time slots (8AM-3:50PM)?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);
              
              // Filter out slots that already exist (including date in the check)
              const existingSlotKeys = new Set(
                slots
                  .filter(slot => slot.date === dateString)
                  .map(slot => `${slot.start_time}_${slot.end_time}`)
              );
              
              const slotsToAdd = generateDefaultSlots(selectedDate)
                .filter(slot => !existingSlotKeys.has(`${slot.start_time}_${slot.end_time}`))
                .map(slot => ({
                  ...slot,
                  peer_registration_number: profile.registration_number,
                  peer_name: profile.name,
                  peer_id: profile.id,
                }));

              if (slotsToAdd.length === 0) {
                Alert.alert('Info', 'All default slots already exist for this date.');
                setLoading(false);
                return;
              }

              const { error } = await supabase
                .from('student_schedule')
                .insert(slotsToAdd);

              if (error) throw error;

              Alert.alert('Success', `${slotsToAdd.length} default slot(s) added successfully!`);
              await loadSlotsForDate(selectedDate);
              await loadAllSchedules();
            } catch (error) {
              logger.error('Error adding default slots:', error);
              Alert.alert('Error', 'Failed to add default slots.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleDeleteSlot = async (slot: TimeSlot) => {
    if (!slot.id) return;
    if (isBookedSlot(slot)) {
      Alert.alert(
        'Slot Booked',
        'This slot is booked by a student and cannot be deleted. Reject or complete the session first.',
      );
      return;
    }
    const slotId = slot.id;
    Alert.alert(
      'Delete Slot',
      'Are you sure you want to delete this time slot?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              // Conditional delete: a slot booked in the meantime (race)
              // must not be removed from under the student.
              const { data: deleted, error } = await supabase
                .from('student_schedule')
                .delete()
                .eq('id', slotId)
                .eq('peer_registration_number', profile?.registration_number)
                .eq('is_available', true)
                .select('id')
                .maybeSingle();

              if (error || !deleted) {
                logger.error('Error deleting slot:', error);
                Alert.alert(
                  'Slot Not Deleted',
                  'This slot may have just been booked. Refresh and try again.',
                );
                if (selectedDate) await loadSlotsForDate(selectedDate);
              } else {
                if (selectedDate) await markAutoGenerateOptOut(selectedDate);
                Alert.alert('Success', 'Slot deleted successfully!');
                if (selectedDate) {
                  await loadSlotsForDate(selectedDate);
                  await loadAllSchedules();
                }
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while deleting slot.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleDeleteAllSlots = async () => {
    if (!selectedDate) return;
    const bookedCount = slots.filter(isBookedSlot).length;
    if (bookedCount > 0 && bookedCount === slots.length) {
      Alert.alert(
        'Slots Booked',
        'All slots on this date are booked and cannot be deleted.',
      );
      return;
    }

    Alert.alert(
      'Delete All Slots',
      bookedCount > 0
        ? `Delete the available time slots for ${selectedDate.toLocaleDateString()}? ${bookedCount} booked slot(s) will be kept.`
        : `Delete all time slots for ${selectedDate.toLocaleDateString()}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);
              // Booked slots are never deleted, even in delete-all.
              const { error } = await supabase
                .from('student_schedule')
                .delete()
                .eq('peer_registration_number', profile?.registration_number)
                .eq('date', dateString)
                .eq('is_available', true);

              if (error) {
                logger.error('Error deleting slots:', error);
                Alert.alert('Error', 'Failed to delete slots.');
              } else {
                await markAutoGenerateOptOut(selectedDate);
                Alert.alert('Success', bookedCount > 0
                  ? 'Available slots deleted. Booked slots were kept.'
                  : 'All slots deleted successfully!');
                await loadSlotsForDate(selectedDate);
                await loadAllSchedules();
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while deleting slots.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  // Safe on legacy rows with null/garbage times (a throw here used to
  // unmount the whole screen to black on date select).
  const formatTime = formatSlotTime;

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    const days: (Date | null)[] = [];

    // Add empty slots for days before the first day of the month
    for (let i = 0; i < startingDayOfWeek; i++) {
      days.push(null);
    }

    // Add all days of the month
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  };

  const isToday = (date: Date) => {
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  const hasSchedule = (date: Date) => {
    const dateString = formatDateToLocalString(date);
    return allSchedules.has(dateString) && (allSchedules.get(dateString)?.length || 0) > 0;
  };

  const renderCalendar = () => {
    const days = getDaysInMonth(currentMonth);
    const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    return (
      <View style={styles.calendar}>
        {/* Month Header */}
        <View style={styles.monthHeader}>
          <TouchableOpacity
            onPress={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))}
            style={styles.monthButton}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Ionicons name="chevron-back" size={24} color={Colors.primary} />
          </TouchableOpacity>
          <Text style={[styles.monthText, { flexShrink: 1, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit>
            {currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </Text>
          <TouchableOpacity
            onPress={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))}
            style={styles.monthButton}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Ionicons name="chevron-forward" size={24} color={Colors.primary} />
          </TouchableOpacity>
        </View>

        {/* Week Days */}
        <View style={styles.weekDays}>
          {weekDays.map(day => (
            <View key={day} style={styles.weekDayCell}>
              <Text style={styles.weekDayText}>{day}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Days */}
        <View style={styles.daysGrid}>
          {days.map((day, index) => (
            <TouchableOpacity
              key={index}
              style={[
                styles.dayCell,
                !day && styles.emptyCell,
                day && isToday(day) && styles.todayCell,
                day && hasSchedule(day) && styles.scheduledCell
              ]}
              onPress={() => day && handleDatePress(day)}
              disabled={!day}
              accessibilityRole="button"
              accessibilityLabel={day ? day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : undefined}
              accessibilityState={{ disabled: !day, selected: Boolean(day && selectedDate && day.toDateString() === selectedDate.toDateString()) }}
            >
              {day && (
                <>
                  <Text style={[
                    styles.dayText,
                    isToday(day) && styles.todayText,
                    hasSchedule(day) && styles.scheduledText
                  ]}>
                    {day.getDate()}
                  </Text>
                  {hasSchedule(day) && <View style={styles.scheduleDot} />}
                </>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  const renderCustomSlotModal = () => (
    <Modal
      visible={customSlotModalVisible}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setCustomSlotModalVisible(false)}
    >
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.customSlotModal}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add Custom Time Slot</Text>
            <TouchableOpacity onPress={() => setCustomSlotModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close custom slot form">
              <Ionicons name="close" size={28} color={Colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.customSlotForm} keyboardShouldPersistTaps="handled">
            {/* Start Time */}
            <Text style={styles.formLabel}>Start Time</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startHour}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, startHour: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 23) {
                    setCustomSlot({ ...customSlot, startHour: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="HH"
                accessibilityLabel="Start hour"
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startMinute}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, startMinute: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 59) {
                    setCustomSlot({ ...customSlot, startMinute: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="MM"
                accessibilityLabel="Start minute"
              />
            </View>

            {/* End Time */}
            <Text style={styles.formLabel}>End Time</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endHour}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, endHour: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 23) {
                    setCustomSlot({ ...customSlot, endHour: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="HH"
                accessibilityLabel="End hour"
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endMinute}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, endMinute: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 59) {
                    setCustomSlot({ ...customSlot, endMinute: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="MM"
                accessibilityLabel="End minute"
              />
            </View>

            <Text style={styles.timePreview}>
              Slot: {customSlot.startHour.padStart(2, '0')}:{customSlot.startMinute.padStart(2, '0')} - {customSlot.endHour.padStart(2, '0')}:{customSlot.endMinute.padStart(2, '0')}
            </Text>

            <TouchableOpacity
              style={[styles.addCustomSlotButton, loading && { opacity: 0.6 }]}
              onPress={handleAddCustomSlot}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={styles.actionBtnText}>Add Slot</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerContent}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>My Schedule</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>{profile?.name}</Text>
        </View>
      </View>

      {/* Content */}
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Info Card */}
        <View style={styles.infoCard}>
          <Ionicons name="information-circle" size={24} color={Colors.primary} />
          <View style={styles.infoTextContainer}>
            <Text style={styles.infoTitle}>Schedule Management</Text>
            <Text style={styles.infoText}>
              Tap a date to manage its slots. Default slots are added for the next 30 days; deleted slots stay deleted.
            </Text>
          </View>
        </View>

        {/* Calendar */}
        {renderCalendar()}

        {/* Legend */}
        <View style={styles.legend}>
          <View style={styles.legendItems}>
            <View style={styles.legendItem}>
              <View style={[styles.legendBox, { backgroundColor: Colors.primary + '20' }]} />
              <Text style={styles.legendText}>Today</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendBox, { backgroundColor: '#D4ECD5' }]} />
              <Text style={styles.legendText}>Has Schedule</Text>
            </View>
          </View>
        </View>

        {/* Selected Date Schedule */}
        {selectedDate && (
          <View style={styles.scheduleSection}>
            <View style={styles.scheduleSectionHeader}>
              <View>
                <Text style={styles.scheduleSectionTitle}>
                  {selectedDate.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                  })}
                </Text>
                <Text style={styles.scheduleSectionSubtitle}>
                  {slots.length} slot{slots.length !== 1 ? 's' : ''} scheduled
                </Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.addDefaultBtn, loading && { opacity: 0.6 }]}
                onPress={handleAddDefaultSlots}
                disabled={loading}
              >
                <Ionicons name="calendar" size={18} color="#fff" />
                <Text style={styles.actionBtnText}>Add Default</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.addCustomBtn, loading && { opacity: 0.6 }]}
                onPress={() => setCustomSlotModalVisible(true)}
                disabled={loading}
              >
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={styles.actionBtnText}>Custom Slot</Text>
              </TouchableOpacity>

              {slots.length > 0 && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.deleteAllBtn, loading && { opacity: 0.6 }]}
                  onPress={handleDeleteAllSlots}
                  disabled={loading}
                >
                  <Ionicons name="trash" size={18} color="#fff" />
                  <Text style={styles.actionBtnText}>Delete All</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Slots List */}
            {loading ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={Colors.primary} />
                <Text style={styles.loadingText}>Loading slots...</Text>
              </View>
            ) : slots.length === 0 ? (
              <View style={styles.emptySlots}>
                <Ionicons name="calendar-outline" size={50} color={Colors.textLight} />
                <Text style={styles.emptySlotsText}>No time slots scheduled</Text>
                <Text style={styles.emptySlotsHint}>Add default slots or create a custom time slot</Text>
              </View>
            ) : (
              <View style={styles.slotsList}>
                {slots.map((slot, index) => (
                  <View key={slot.id || index} style={styles.slotCard}>
                    <View style={styles.slotInfo}>
                      <View style={styles.slotTimeContainer}>
                        <Ionicons name="time-outline" size={20} color={Colors.primary} />
                        <Text style={styles.slotTime}>
                          {formatTime(slot.start_time)} - {formatTime(slot.end_time)}
                        </Text>
                      </View>
                      <View style={[
                        styles.slotStatus,
                        { backgroundColor: slot.is_available ? '#D4ECD5' : '#F7F2FC' }
                      ]}>
                        <Text style={[
                          styles.slotStatusText,
                          { color: slot.is_available ? '#7FB894' : '#8A72D6' }
                        ]}>
                          {slot.is_available ? '✓ Available' : '✗ Booked'}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      style={[styles.deleteSlotBtn, (loading || !slot.id || isBookedSlot(slot)) && { opacity: 0.4 }]}
                      onPress={() => handleDeleteSlot(slot)}
                      disabled={loading || !slot.id}
                      accessibilityRole="button"
                      accessibilityLabel={isBookedSlot(slot)
                        ? `Booked slot ${formatTime(slot.start_time)} to ${formatTime(slot.end_time)} cannot be deleted`
                        : `Delete slot ${formatTime(slot.start_time)} to ${formatTime(slot.end_time)}`}
                      accessibilityState={{ disabled: loading || !slot.id }}
                    >
                      <Ionicons name="trash-outline" size={22} color="#8A72D6" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Custom Slot Modal */}
      {renderCustomSlotModal()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBF8FE',
  },
  header: {
    backgroundColor: Colors.primary,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  backButton: {
    marginRight: 15,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerContent: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 2,
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
  },
  content: {
    flex: 1,
    padding: 15,
  },
  infoCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'flex-start',
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  infoTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#35215E',
    marginBottom: 4,
  },
  infoText: {
    fontSize: 14,
    color: '#5F4B8B',
    lineHeight: 20,
  },
  calendar: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 20,
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  monthButton: {
    padding: 5,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
  },
  weekDays: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  weekDayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
  },
  weekDayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#5F4B8B',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 5,
    position: 'relative',
  },
  emptyCell: {
    opacity: 0,
  },
  todayCell: {
    backgroundColor: Colors.primary + '20',
    borderRadius: 8,
  },
  scheduledCell: {
    backgroundColor: '#D4ECD5',
    borderRadius: 8,
  },
  dayText: {
    fontSize: 16,
    color: '#35215E',
  },
  todayText: {
    color: Colors.primary,
    fontWeight: 'bold',
  },
  scheduledText: {
    color: '#7FB894',
    fontWeight: '600',
  },
  scheduleDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#7FB894',
    position: 'absolute',
    bottom: 5,
  },
  legend: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 20,
  },
  legendItems: {
    flexDirection: 'row',
    gap: 20,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  legendText: {
    fontSize: 13,
    color: '#5F4B8B',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    flex: 1,
  },
  actionBtn: {
    flex: 1,
    minHeight: 44,
    minWidth: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 10,
    gap: 8,
  },
  deleteAllBtn: {
    backgroundColor: '#8A72D6',
  },
  actionBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptySlots: {
    alignItems: 'center',
    padding: 40,
  },
  emptySlotsText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#8B7BB5',
    marginTop: 15,
  },
  emptySlotsHint: {
    fontSize: 14,
    color: '#8B7BB5',
    marginTop: 5,
    textAlign: 'center',
  },
  slotCard: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 15,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  slotInfo: {
    flex: 1,
    gap: 8,
  },
  slotTimeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slotTime: {
    fontSize: 16,
    fontWeight: '600',
    color: '#35215E',
  },
  slotStatus: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  slotStatusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deleteSlotBtn: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleSection: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginTop: 20,
  },
  scheduleSectionHeader: {
    marginBottom: 15,
  },
  scheduleSectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 4,
  },
  scheduleSectionSubtitle: {
    fontSize: 14,
    color: '#5F4B8B',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 15,
  },
  addDefaultBtn: {
    backgroundColor: Colors.primary,
  },
  addCustomBtn: {
    backgroundColor: '#A589E8',
  },
  loadingText: {
    textAlign: 'center',
    color: '#5F4B8B',
    fontSize: 14,
    padding: 20,
  },
  customSlotModal: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    width: '100%',
  },
  customSlotForm: {
    padding: 20,
  },
  formLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#35215E',
    marginBottom: 10,
    marginTop: 15,
  },
  timeInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  timeInput: {
    backgroundColor: '#FBF8FE',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 20,
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    minWidth: 70,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  timeSeparator: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#35215E',
  },
  timePreview: {
    textAlign: 'center',
    fontSize: 16,
    color: Colors.primary,
    fontWeight: '600',
    marginTop: 20,
    marginBottom: 10,
  },
  addCustomSlotButton: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
  },
  slotsList: {
    gap: 10,
  },
});
