import React, { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, View, Text, TextInput, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { Profile } from '@/types/Profile';
import { formatSlotTime, normalizeSessionTime } from '@/lib/bookingSlots';
import { isInternalErrorText } from '@/lib/userError';
import { validateEnum, validateText, validateTimeOfDay } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import { BackButton } from '@/components/BackButton';

interface BookingModalProps {
  visible: boolean;
  type: 'EXPERT' | 'PEER';
  experts: Profile[];
  loadingExperts: boolean;
  onClose: () => void;
  onBook: (params: any) => Promise<boolean>;
  loadSlots: (expertId: string, reg: string, date: string, type: 'EXPERT' | 'PEER') => Promise<void>;
  availableSlots: any[];
  loadingSlots: boolean;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  visible,
  type,
  experts,
  loadingExperts,
  onClose,
  onBook,
  loadSlots,
  availableSlots,
  loadingSlots
}) => {
  const [selectedExpert, setSelectedExpert] = useState<Profile | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [bookingMode, setBookingMode] = useState<'online' | 'offline' | null>(null);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const bookingInFlight = useRef(false);
  const insets = useSafeAreaInsets();

  // Computed per render (30 items) so dates never go stale across midnight.
  const dates = (() => {
    const result: { value: string; label: string }[] = [];
    const today = new Date();

    for (let offset = 0; offset < 30; offset += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
      const value = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((part) => part.toString().padStart(2, '0'))
        .join('-');
      const label = offset === 0
        ? 'Today'
        : offset === 1
          ? 'Tomorrow'
          : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      result.push({ value, label });
    }

    return result;
  })();

  useEffect(() => {
    if (!visible) {
      setSelectedExpert(null);
      setSelectedDate(null);
      setSelectedTime(null);
      setBookingMode(null);
      setReason('');
      setBooking(false);
      setSlotsError(null);
    }
  }, [visible]);

  // Two screens: pick a person first, then date + time together on the
  // next screen (back returns to the list).
  const handleExpertSelect = (expert: Profile) => {
    setSelectedExpert(expert);
    setSelectedDate(null);
    setSelectedTime(null);
    setBookingMode(null);
  };

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
    setSelectedTime(null);
    setSlotsError(null);
    if (selectedExpert) {
      // Inline error, never Alert: an Alert over an open Modal can leave
      // a black overlay on Android.
      void loadSlots(selectedExpert.id, String(selectedExpert.registration_number ?? ''), date, type).catch(() => {
        setSlotsError('Available times could not be loaded. Please try again.');
      });
    }
  };

  const handleBook = async () => {
    if (bookingInFlight.current) return;
    if (!selectedExpert || !selectedDate || !selectedTime || (type === 'EXPERT' && !bookingMode)) return;

    // Date/time/mode come from pickers, but re-check before booking so a
    // stale or malformed value never reaches the booking write.
    const normalizedTime = normalizeSessionTime(selectedTime);
    const [timeHour, timeMinute] = (normalizedTime ?? '').split(':');
    if (!dates.some((d) => d.value === selectedDate) || !normalizedTime ||
        !validateTimeOfDay(timeHour, timeMinute).ok ||
        (type === 'EXPERT' && !validateEnum(bookingMode, ['online', 'offline'] as const, 'Session mode').ok)) {
      Alert.alert('Unable to book', 'Please choose a valid date and time again.');
      return;
    }
    const now = new Date();
    const todayValue = dates[0]?.value;
    const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((part) => String(part).padStart(2, '0')).join(':');
    if (selectedDate === todayValue && normalizedTime <= nowTime) {
      Alert.alert('Unable to book', 'That time has already passed. Please choose another time.');
      return;
    }
    const reasonCheck = validateText(reason, { label: 'Reason', maxLength: 500, required: false });
    if (!reasonCheck.ok) {
      Alert.alert('Unable to book', reasonCheck.error);
      return;
    }

    bookingInFlight.current = true;
    setBooking(true);
    try {
      const success = await onBook({
        expertId: selectedExpert.id,
        expertName: selectedExpert.name ?? '',
        expertReg: String(selectedExpert.registration_number ?? ''),
        date: selectedDate,
        time: normalizedTime,
        mode: bookingMode,
        reason: reasonCheck.value,
        type
      });

      if (success) {
        onClose();
        Alert.alert('Success', 'Session booked successfully!');
      }
      // A false result means a booking is already in flight; failures
      // throw below so exactly one alert is shown.
    } catch (error) {
      Alert.alert(
        'Unable to book',
        error instanceof Error && error.message && !isInternalErrorText(error.message)
          ? error.message
          : 'The session could not be booked. Please try again.',
      );
    } finally {
      bookingInFlight.current = false;
      setBooking(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => {
      if (booking) return;
      if (selectedExpert) { setSelectedExpert(null); setSelectedDate(null); setSelectedTime(null); setSlotsError(null); }
      else onClose();
    }}>
      <View style={styles.overlay}>
        <AppErrorBoundary onRecover={onClose} recoverLabel="Close">
        <View style={styles.content}>
          <View style={styles.header}>
            {selectedExpert && (
              <BackButton
                onPress={() => { setSelectedExpert(null); setSelectedDate(null); setSelectedTime(null); setSlotsError(null); }}
                disabled={booking}
                accessibilityLabel="Back to list"
              />
            )}
            <Text style={styles.title} numberOfLines={2}>
              {selectedExpert ? (selectedExpert.name || 'Select date and time') : `Book ${type === 'EXPERT' ? 'Psychologist' : 'Peer'}`}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              disabled={booking}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close booking"
              accessibilityState={{ disabled: booking }}
            >
              <Text style={styles.closeX}>✕</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.body}
            contentContainerStyle={{ padding: 20, paddingBottom: 28 + insets.bottom }}
            keyboardShouldPersistTaps="handled"
          >
            {!selectedExpert && (<>
            <Text style={styles.sectionTitle}>Select {type === 'EXPERT' ? 'Expert' : 'Peer'}</Text>
            {loadingExperts ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading available people" />
                <Text style={styles.infoText}>Loading...</Text>
              </View>
            ) : experts.length === 0 ? (
              <Text style={styles.infoText}>No {type === 'EXPERT' ? 'psychologists' : 'peer listeners'} are available right now.</Text>
            ) : experts.map(e => (
              <TouchableOpacity
                key={e.id}
                onPress={() => handleExpertSelect(e)}
                style={styles.expertCard}
                accessibilityRole="button"
                accessibilityLabel={e.name || 'Expert'}
              >
                <Text style={styles.expertName} numberOfLines={2}>{e.name || 'Expert'}</Text>
                {!!e.bio && (
                  <Text style={styles.infoText} numberOfLines={2}>{e.bio}</Text>
                )}
              </TouchableOpacity>
            ))}
            </>)}

            {selectedExpert && (
              <>
                <Text style={styles.sectionTitle}>Select Date</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {dates.map(date => (
                    <TouchableOpacity
                      key={date.value}
                      onPress={() => handleDateSelect(date.value)}
                      style={[styles.option, selectedDate === date.value && styles.selectedOption]}
                      accessibilityRole="button"
                      accessibilityLabel={`Date ${date.label}`}
                      accessibilityState={{ selected: selectedDate === date.value }}
                    >
                      <Text style={[styles.optionText, selectedDate === date.value && styles.selectedOptionText]}>
                        {date.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}

            {selectedExpert && (
              <>
                <Text style={styles.sectionTitle}>Select Time</Text>
                {!selectedDate ? (
                  <Text style={styles.infoText}>Select a date to see available times.</Text>
                ) : loadingSlots ? (
                  <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading available times" />
                ) : slotsError ? (
                  <Text style={styles.infoText}>{slotsError}</Text>
                ) : availableSlots.length === 0 ? (
                  <Text style={styles.infoText}>No available times for this date.</Text>
                ) : (
                  <View style={styles.optionsWrap}>
                    {availableSlots.map(slot => {
                      const time = normalizeSessionTime(slot?.start_time);
                      if (!time) return null;
                      const label = slot.end_time ? `${formatSlotTime(time)} - ${formatSlotTime(slot.end_time)}` : formatSlotTime(time);
                      return (
                        <TouchableOpacity
                          key={slot.id || `${slot.start_time}-${slot.end_time}`}
                          onPress={() => setSelectedTime(time)}
                          style={[styles.option, selectedTime === time && styles.selectedOption]}
                          accessibilityRole="button"
                          accessibilityLabel={`Time ${label}`}
                          accessibilityState={{ selected: selectedTime === time }}
                        >
                          <Text style={[styles.optionText, selectedTime === time && styles.selectedOptionText]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            {type === 'EXPERT' && selectedTime && (
              <>
                <Text style={styles.sectionTitle}>Session Mode</Text>
                <View style={styles.optionsWrap}>
                  {(['online', 'offline'] as const).map(mode => (
                    <TouchableOpacity
                      key={mode}
                      onPress={() => setBookingMode(mode)}
                      style={[styles.option, bookingMode === mode && styles.selectedOption]}
                      accessibilityRole="button"
                      accessibilityLabel={mode === 'online' ? 'Online session' : 'In person session'}
                      accessibilityState={{ selected: bookingMode === mode }}
                    >
                      <Text style={[styles.optionText, bookingMode === mode && styles.selectedOptionText]}>
                        {mode === 'online' ? 'Online' : 'In person'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            {selectedExpert && selectedTime && (
              <>
                <Text style={styles.sectionTitle}>Reason (optional)</Text>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  placeholder="Anything you want them to know before the session"
                  placeholderTextColor={Colors.textSecondary}
                  style={styles.reasonInput}
                  multiline
                  maxLength={500}
                  accessibilityLabel="Reason for session, optional"
                />
              </>
            )}

            {selectedExpert && (
              <TouchableOpacity
                style={[styles.bookBtn, (!selectedTime || (type === 'EXPERT' && !bookingMode) || booking) && styles.disabledBtn]}
                onPress={() => { void handleBook(); }}
                disabled={!selectedTime || (type === 'EXPERT' && !bookingMode) || booking}
                accessibilityRole="button"
                accessibilityLabel="Book now"
                accessibilityState={{ disabled: !selectedTime || (type === 'EXPERT' && !bookingMode) || booking, busy: booking }}
              >
                {booking ? <ActivityIndicator color={Colors.white} accessibilityLabel="Booking session" /> : <Text style={styles.bookBtnText}>Book Now</Text>}
              </TouchableOpacity>
            )}
            <MedicalDisclaimer />
          </ScrollView>
        </View>
        </AppErrorBoundary>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  content: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '85%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderColor: '#eee' },
  title: { fontSize: 18, fontWeight: 'bold', flex: 1, minWidth: 0, marginRight: 10 },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  closeX: { fontSize: 20, color: '#666' },
  body: { flex: 1 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', marginVertical: 10 },
  expertCard: { padding: 15, minHeight: 52, justifyContent: 'center', backgroundColor: '#FBF8FE', borderRadius: 10, marginBottom: 10 },
  selectedCard: { borderColor: Colors.primary, borderWidth: 2 },
  expertName: { fontSize: 16 },
  option: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#ddd', marginRight: 8, marginBottom: 8 },
  selectedOption: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  optionText: { color: Colors.text, fontSize: 14 },
  selectedOptionText: { color: Colors.white, fontWeight: 'bold' },
  optionsWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  infoText: { color: Colors.textSecondary, marginBottom: 8 },
  bookBtn: { backgroundColor: Colors.primary, padding: 15, minHeight: 52, justifyContent: 'center', borderRadius: 10, alignItems: 'center', marginTop: 20 },
  disabledBtn: { opacity: 0.5 },
  bookBtnText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  reasonInput: { borderWidth: 1, borderColor: '#E2D5F0', borderRadius: 10, padding: 12, minHeight: 52, color: Colors.text, backgroundColor: '#FBF8FE' },
});
