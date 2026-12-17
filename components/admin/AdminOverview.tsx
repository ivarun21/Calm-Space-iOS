import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import {
  AdminBooking, BOOKING_STATUS_FILTERS, bookingStatusCounts,
  filterAdminBookings, isCancellableBooking, normalizeAdminBooking, todayIsoDate,
} from '@/lib/adminOverview';

interface Props {
  onOpenSos: () => void;
  onOpenReports: () => void;
  onOpenLearning?: () => void;
  // Send Announcement yahin Overview mein, Recent Bookings ke upar.
  announcementSender?: React.ReactNode;
}

type Count = number | null;

async function headCount(
  table: string,
  apply?: (q: any) => any,
): Promise<Count> {
  try {
    let query: any = supabase.from(table).select('id', { count: 'exact', head: true });
    if (apply) query = apply(query);
    const { count, error } = await query;
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

/** Admin overview: kul ginti, booking dekhna/sambhalna, jaldi wale kaam. */
export function AdminOverview({ onOpenSos, onOpenReports, onOpenLearning, announcementSender }: Props) {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [counts, setCounts] = useState<Record<string, Count>>({});
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [bookingsExpanded, setBookingsExpanded] = useState(false);

  const load = useCallback(async () => {
    // Aakhri copy turant dikhao, taaza peeche se aayegi.
    if (accountId) {
      const cached = peekScreenCache<{ counts: Record<string, Count>; bookings: AdminBooking[] }>(
        accountId, 'admin-overview');
      if (cached) {
        setCounts(cached.counts);
        setBookings(cached.bookings);
        setLoading(false);
      }
    }
    const today = todayIsoDate();
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // Ginti aur booking list ek saath — pehle ginti khatm hone ka
    // wait karke phir booking aati thi, dugna time lagta tha.
    const [pending, todays, sos, help, reports, bookingResult] =
      await Promise.all([
        headCount('book_request', (q) => q.eq('status', 'pending')),
        headCount('book_request', (q) => q.eq('session_date', today).in('status', ['pending', 'approved'])),
        headCount('student_locations', (q) => q.gte('created_at', dayAgo)),
        headCount('help'),
        headCount('content_reports', (q) => q.eq('status', 'pending')),
        supabase
          .from('book_request')
          .select('id, student_id, expert_id, student_name, expert_name, user_name, session_date, session_time, status, session_type, notes, reason, created_at')
          .order('created_at', { ascending: false })
          .limit(50)
          .then((r) => r, () => ({ data: null, error: new Error('unavailable') })),
      ]);
    const nextCounts = { pending, todays, sos, help, reports };
    setCounts(nextCounts);
    let nextBookings: AdminBooking[] = [];
    if (bookingResult.error) {
      setBookingsUnavailable(true);
    } else {
      nextBookings = (bookingResult.data ?? []).map((row: any) => normalizeAdminBooking(row));
      setBookings(nextBookings);
      setBookingsUnavailable(false);
      if (accountId) {
        saveScreenCache(accountId, 'admin-overview',
          { counts: nextCounts, bookings: nextBookings });
      }
    }
    setLoading(false);
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(
    () => filterAdminBookings(bookings, statusFilter, query),
    [bookings, statusFilter, query],
  );
  const statusCounts = useMemo(() => bookingStatusCounts(bookings), [bookings]);
  // Lambi list pehle chhoti: kuch hi booking dikhen, Show more par saari.
  const shownBookings = bookingsExpanded ? visible : visible.slice(0, 5);

  const cancelBooking = async (booking: AdminBooking) => {
    if (cancellingId) return;
    setCancellingId(booking.id);
    try {
      const { data, error } = await supabase
        .from('book_request')
        .update({ status: 'cancelled' })
        .eq('id', booking.id)
        .eq('status', booking.status)
        .select('id, status')
        .maybeSingle();
      if (error || data?.status !== 'cancelled') throw new Error('not confirmed');
      // Slot wapas khaali karo taaki koi aur book kar sake.
      const isPeer = booking.sessionType === 'peer_listener';
      const table = isPeer ? 'student_schedule' : 'expert_schedule';
      const ownerCol = isPeer ? 'peer_id' : 'expert_id';
      if (booking.expertId && booking.studentId) {
        await supabase.from(table)
          .update({ is_available: true, is_booked: false, booked_by: null })
          .eq(ownerCol, booking.expertId)
          .eq('date', booking.sessionDate)
          .eq('start_time', normalizeSessionTime(booking.sessionTime) ?? booking.sessionTime)
          .eq('booked_by', booking.studentId);
      }
      setBookings((prev) => {
        const next = prev.map((b) =>
          b.id === booking.id ? { ...b, status: 'cancelled' } : b);
        if (accountId) {
          saveScreenCache(accountId, 'admin-overview', { counts, bookings: next });
        }
        return next;
      });
    } catch {
      Alert.alert('Booking not cancelled', 'Please refresh and try again.');
    } finally {
      setCancellingId(null);
    }
  };

  const confirmCancel = (booking: AdminBooking) => {
    Alert.alert(
      'Cancel this booking?',
      `${booking.studentName} with ${booking.expertName} on ${booking.sessionDate} at ${booking.sessionTime} will be cancelled and the slot freed.`,
      [
        { text: 'Keep booking', style: 'cancel' },
        { text: 'Cancel booking', style: 'destructive', onPress: () => { void cancelBooking(booking); } },
      ],
    );
  };

  const cards: { key: string; label: string; icon: string; onPress?: () => void }[] = [
    { key: 'pending', label: 'Pending bookings', icon: 'time-outline', onPress: () => setStatusFilter('pending') },
    { key: 'todays', label: "Today's sessions", icon: 'calendar-outline' },
    { key: 'sos', label: 'SOS (24 hours)', icon: 'alert-circle-outline', onPress: onOpenSos },
    { key: 'help', label: 'Help messages', icon: 'help-circle-outline', onPress: onOpenReports },
    { key: 'reports', label: 'Pending reports', icon: 'flag-outline', onPress: onOpenReports },
  ];

  return (
    <View>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Overview</Text>
        <TouchableOpacity
          onPress={() => { void load(); }}
          style={styles.refreshBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh overview"
        >
          <Ionicons name="refresh" size={18} color="#5C389E" />
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.cardGrid}>
        {cards.map((card) => (
          <TouchableOpacity
            key={card.key}
            style={styles.countCard}
            disabled={!card.onPress}
            onPress={card.onPress}
            accessibilityRole={card.onPress ? 'button' : undefined}
            accessibilityLabel={`${card.label}: ${counts[card.key] ?? 'not available'}`}
          >
            <Ionicons name={card.icon as never} size={20} color="#7452C2" />
            <Text style={styles.countValue}>
              {loading && counts[card.key] === undefined ? '…' : counts[card.key] ?? '—'}
            </Text>
            <Text style={styles.countLabel} numberOfLines={2}>{card.label}</Text>
          </TouchableOpacity>
        ))}
        {onOpenLearning && (
          <TouchableOpacity
            style={styles.countCard}
            onPress={onOpenLearning}
            accessibilityRole="button"
            accessibilityLabel="Open learning support and resource upload"
          >
            <Ionicons name="book-outline" size={20} color="#7452C2" />
            <Text style={styles.countValue}>›</Text>
            <Text style={styles.countLabel} numberOfLines={2}>Learning Support</Text>
          </TouchableOpacity>
        )}
      </View>

      {announcementSender ? <View style={{ marginTop: 20 }}>{announcementSender}</View> : null}

      <Text style={[styles.heading, { marginTop: 20 }]}>Recent bookings</Text>
      <TextInput
        value={query}
        onChangeText={(t) => setQuery(t.replace(/[\u0000-\u001F\u007F]/g, ''))}
        placeholder="Search student or expert..."
        placeholderTextColor="#8B7BB5"
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search bookings"
      />
      <View style={styles.chips}>
        {BOOKING_STATUS_FILTERS.map((status) => (
          <TouchableOpacity
            key={status}
            onPress={() => setStatusFilter(status)}
            style={[styles.chip, statusFilter === status && styles.chipActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: statusFilter === status }}
            accessibilityLabel={`Show ${status} bookings`}
          >
            <Text style={[styles.chipText, statusFilter === status && styles.chipTextActive]}>
              {status} ({statusCounts[status] ?? 0})
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color="#7452C2" accessibilityLabel="Loading bookings" />
      ) : bookingsUnavailable ? (
        <Text style={styles.note}>Bookings are not available to admin yet.</Text>
      ) : visible.length === 0 ? (
        <Text style={styles.note}>No bookings found.</Text>
      ) : shownBookings.map((booking) => (
        <View key={booking.id} style={styles.bookingCard}>
          <Text style={styles.bookingTitle} numberOfLines={2}>
            {booking.studentName} → {booking.expertName}
          </Text>
          <Text style={styles.note}>
            {booking.sessionDate} • {booking.sessionTime} • {booking.status}
            {booking.sessionType ? ` • ${booking.sessionType.replace(/_/g, ' ')}` : ''}
          </Text>
          {booking.reason ? (
            <Text style={styles.note} numberOfLines={3}>Reason: {booking.reason}</Text>
          ) : null}
          {isCancellableBooking(booking) && (
            <TouchableOpacity
              style={styles.cancelBtn}
              disabled={cancellingId === booking.id}
              onPress={() => confirmCancel(booking)}
              accessibilityRole="button"
              accessibilityLabel={`Cancel booking of ${booking.studentName}`}
            >
              <Text style={styles.cancelText}>
                {cancellingId === booking.id ? 'Cancelling...' : 'Cancel booking'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      {visible.length > 5 && (
        <TouchableOpacity
          style={styles.showMoreBtn}
          onPress={() => setBookingsExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={bookingsExpanded ? 'Show fewer bookings' : `Show all ${visible.length} bookings`}
          accessibilityState={{ expanded: bookingsExpanded }}
        >
          <Text style={styles.showMoreText}>
            {bookingsExpanded ? 'Show less' : `Show more (${visible.length - 5} more)`}
          </Text>
          <Ionicons name={bookingsExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#5C389E" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 20, fontWeight: '700', color: '#35215E', marginBottom: 12 },
  refreshBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44,
    paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#EFE6FA',
  },
  refreshText: { color: '#5C389E', fontWeight: '600' },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  countCard: {
    width: '31%', minHeight: 96, backgroundColor: '#FFFFFF', borderRadius: 16,
    borderWidth: 1, borderColor: '#E2D5F0', padding: 12, justifyContent: 'center',
  },
  countValue: { fontSize: 24, fontWeight: '700', color: '#35215E', marginVertical: 4 },
  countLabel: { fontSize: 12, color: '#5F4B8B' },
  search: {
    backgroundColor: '#FBF8FE', color: '#35215E', padding: 14, minHeight: 52,
    borderRadius: 12, fontSize: 16, borderWidth: 1, borderColor: '#E2D5F0', marginBottom: 10,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14,
    borderRadius: 22, backgroundColor: '#EFE6FA',
  },
  chipActive: { backgroundColor: '#7452C2' },
  chipText: { color: '#5C389E', fontWeight: '600', textTransform: 'capitalize' },
  chipTextActive: { color: '#FFFFFF' },
  note: { fontSize: 14, color: '#5F4B8B', marginTop: 4 },
  bookingCard: {
    backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#E2D5F0',
  },
  bookingTitle: { fontSize: 16, fontWeight: '700', color: '#35215E' },
  cancelBtn: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center',
    borderRadius: 22, backgroundColor: '#FBE9EE', marginTop: 10,
  },
  cancelText: { color: '#C94F6D', fontWeight: '700' },
  showMoreBtn: {
    minHeight: 48, flexDirection: 'row', gap: 6, justifyContent: 'center',
    alignItems: 'center', borderRadius: 24, backgroundColor: '#EFE6FA',
    borderWidth: 1, borderColor: '#E2D5F0', marginBottom: 12,
  },
  showMoreText: { color: '#5C389E', fontWeight: '700', fontSize: 15 },
});
