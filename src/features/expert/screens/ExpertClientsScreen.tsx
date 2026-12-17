import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { facultyLabel } from '@/constants/courses';
import { supabase } from '@/lib/supabase';
import { canDecideBooking } from '@/lib/integrity';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { requestEventPush } from '@/lib/notificationService';
import { sessionsForStudent, summarizeProviderSessions } from '@/lib/providerSummary';
import { uniqueChannelName } from '@/lib/realtimeChannel';

interface SessionRequest {
  id: string; // auto generated UUID
  student_id: string; // uuid
  student_name: string;
  student_registration_number: string | null;
student_email: string | null;
student_course: string | null;
notes: string | null;
  session_date: string;
  session_time: string;
  booking_mode: 'online' | 'offline';
  status: 'pending' | 'approved' | 'rejected';
  updated_at: string;
  expert_name: string;
  expert_registration_number: string;
  expert_id: string; // uuid
}


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertClientPage() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);

  const [sessionRequests, setSessionRequests] = useState<SessionRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionInFlightId, setActionInFlightId] = useState<string | null>(null);
  const actionInFlight = useRef<Set<string>>(new Set());

  // Synchronous lock so a double-tap cannot approve/reject/delete twice.
  const beginAction = (id: string) => {
    if (actionInFlight.current.has(id)) return false;
    actionInFlight.current.add(id);
    setActionInFlightId(id);
    return true;
  };
  const endAction = (id: string) => {
    actionInFlight.current.delete(id);
    setActionInFlightId(current => (current === id ? null : current));
  };

  const autoRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Search is derived from the latest list, so a refresh keeps the filter.
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessionRequests;
    return sessionRequests.filter(session =>
      (session.student_name ?? '').toLowerCase().includes(q) ||
      String(session.student_registration_number ?? '').toLowerCase().includes(q) ||
      (session.status ?? '').toLowerCase().includes(q)
    );
  }, [sessionRequests, searchQuery]);
  // Spinner only on the very first load; background refreshes keep the
  // list on screen instead of flickering to a loading state.
  const hasLoadedOnce = useRef(false);
  const loadRequestSeq = useRef(0);

  useEffect(() => {
    if (profile) {
      loadSessionRequests();
    }
  }, [profile]);

  // Auto-refresh on screen focus
  useFocusEffect(
    useCallback(() => {
      if (profile) {
        loadSessionRequests();
      }
    }, [profile])
  );

  // Setup auto-refresh interval (every 45 seconds) + Real-time subscription
  useEffect(() => {
    if (!profile) return;

    // Set up real-time subscription for instant updates
    const channel = supabase
      .channel(uniqueChannelName(`expert_clients_${profile.id}`))
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'book_request',
          filter: `expert_id=eq.${profile.id}`,
        },
        (payload) => {
          logger.debug('Session request changed');
          // Reload data immediately on any change
          loadSessionRequests();
        }
      )
      .subscribe();

    // Also keep polling as backup (every 45 seconds)
    autoRefreshIntervalRef.current = setInterval(() => {
      loadSessionRequests();
    }, RefreshConfig.CLIENT_LIST_REFRESH_INTERVAL);

    return () => {
      supabase.removeChannel(channel);
      if (autoRefreshIntervalRef.current) {
        clearInterval(autoRefreshIntervalRef.current);
      }
    };
  }, [profile]);

  const loadSessionRequests = async () => {
    if (!profile) return;
    const requestSeq = ++loadRequestSeq.current;
    const expertId = profile.id;
    if (!hasLoadedOnce.current) setLoading(true);
    try {
      const { data: sessionsData, error } = await supabase.from('book_request').select('id, student_id, expert_id, student_name, student_registration_number, student_email, student_course, session_date, session_time, booking_mode, status, updated_at, created_at, notes, expert_name, expert_registration_number').eq("expert_id", expertId).order('updated_at', { ascending: false }).limit(100);

      // A slower earlier request must not overwrite a newer result.
      if (loadRequestSeq.current !== requestSeq) return;
      if (error) {
        logger.error('Error loading session requests:', error);
        if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
          Alert.alert('Network Error', 'Unable to load session requests. Please check your internet connection.');
        }
        // Keep the previous list on a failed refresh instead of blanking it.
      } else if (sessionsData) {
        const transformedSessions: SessionRequest[] = sessionsData.map(session => ({
  id: session.id,
  student_id: session.student_id,
  expert_id: session.expert_id,
  student_name: session.student_name || 'Unknown Student',
  student_registration_number: String(session.student_registration_number ?? 'N/A'),
  student_email: session.student_email || '',
  student_course: session.student_course || 'N/A',
  session_date: session.session_date || '',
  session_time: session.session_time || '',
  booking_mode: session.booking_mode || 'online',
  status: session.status || 'pending',
  updated_at: session.updated_at || session.created_at || '',
  notes: session.notes || '',
  expert_name: session.expert_name || '',
  expert_registration_number: String(session.expert_registration_number ?? '')
}));
        setSessionRequests(transformedSessions);
      }
    } catch (error) {
      if (loadRequestSeq.current !== requestSeq) return;
      logger.error('Error loading session requests:', error);
    } finally {
      if (loadRequestSeq.current === requestSeq) {
        hasLoadedOnce.current = true;
        setLoading(false);
      }
    }
  };

  const handleSearch = (text: string) => {
    setSearchQuery(text);
  };

  /**
   * Free the schedule slot reserved for this request, whatever its status:
   * a pending booking already holds the slot (booking RPC), so rejecting
   * or deleting a pending request must release it too. booked_by is the
   * student UUID everywhere; the legacy registration-number value written
   * by older builds is also matched so those slots can still be freed,
   * without ever freeing a slot now held by someone else.
   */
  const freeSlotForSession = async (session: SessionRequest): Promise<boolean> => {
    const startTime = normalizeSessionTime(session.session_time);
    if (!startTime || !session.session_date) return false;
    const bookedByValues = [session.student_id, String(session.student_registration_number ?? '')]
      .filter((value, index, all) => value && value !== 'N/A' && all.indexOf(value) === index);
    for (const bookedBy of bookedByValues) {
      const { data, error } = await supabase
        .from('expert_schedule')
        .update({ is_available: true, is_booked: false, booked_by: null })
        .eq('expert_id', session.expert_id)
        .eq('date', session.session_date)
        .eq('start_time', startTime)
        .eq('booked_by', bookedBy)
        .select('id');
      if (!error && data?.length) return true;
      if (error) logger.error('Error freeing schedule slot:', error);
    }
    return false;
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadSessionRequests();
    setRefreshing(false);
  };

  const handleConfirm = async (session: SessionRequest) => {
    // Clark-Wilson: well-formed transition + separation of duties.
    const decision = canDecideBooking({
      actorId: profile?.id, actorRole: 'EXPERT',
      requesterId: session.student_id, providerId: session.expert_id,
      currentStatus: session.status, nextStatus: 'approved',
    });
    if (!decision.ok) { Alert.alert('Cannot approve', decision.error); return; }
    Alert.alert(
      'Approve Session',
      `Approve and book session with ${session.student_name} on ${formatDate(session.session_date)} at ${session.session_time}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Status guard + row check: only a still-pending request
              // can be approved, and success needs the updated row back.
              const { data: updated, error: bookingError } = await supabase
                .from('book_request')
                .update({
                  status: 'approved',
                  updated_at: new Date().toISOString()
                })
                .eq('id', session.id)
                .eq('status', 'pending')
                .select('id, status')
                .maybeSingle();

              if (bookingError || !updated || updated.status !== 'approved') {
                if (bookingError) logger.error('Error approving session:', bookingError);
                Alert.alert('Not approved', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Keep the slot reserved under the student's UUID (the same
              // booked_by format the booking RPC writes).
              const startTime = normalizeSessionTime(session.session_time);
              let slotConfirmed = false;
              if (startTime) {
                const { data: slotRows, error: scheduleError } = await supabase
                  .from('expert_schedule')
                  .update({
                    is_available: false,
                    is_booked: true,
                    booked_by: session.student_id
                  })
                  .eq('expert_id', session.expert_id)
                  .eq('date', session.session_date)
                  .eq('start_time', startTime)
                  .select('id');
                slotConfirmed = !scheduleError && Boolean(slotRows?.length);
                if (!slotConfirmed) {
                  logger.error('Warning: Could not update schedule slot:', scheduleError);
                }
              }

              void requestEventPush('booking', session.id);
              Alert.alert(
                slotConfirmed ? '✅ Success' : 'Approved with a warning',
                slotConfirmed
                  ? 'Session approved and booked successfully!'
                  : 'Session approved, but the schedule slot could not be confirmed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const handleReject = async (session: SessionRequest) => {
    const decision = canDecideBooking({
      actorId: profile?.id, actorRole: 'EXPERT',
      requesterId: session.student_id, providerId: session.expert_id,
      currentStatus: session.status, nextStatus: 'rejected',
    });
    if (!decision.ok) { Alert.alert('Cannot reject', decision.error); return; }
    Alert.alert(
      'Reject Session',
      `Are you sure you want to reject the session with ${session.student_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Only pending/approved requests can be rejected; verify
              // the updated row instead of assuming the write landed.
              const { data: updated, error } = await supabase
                .from('book_request')
                .update({
                  status: 'rejected',
                  updated_at: new Date().toISOString()
                })
                .eq('id', session.id)
                .in('status', ['pending', 'approved'])
                .select('id, status')
                .maybeSingle();

              if (error || !updated || updated.status !== 'rejected') {
                if (error) logger.error('Error rejecting session:', error);
                Alert.alert('Not rejected', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Pending requests hold a reserved slot too: always free it.
              const slotFreed = await freeSlotForSession(session);
              void requestEventPush('booking', session.id);
              Alert.alert(
                slotFreed ? 'Success' : 'Rejected with a warning',
                slotFreed
                  ? 'Session rejected and slot freed.'
                  : 'Session rejected, but its slot could not be freed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const handleDelete = async (session: SessionRequest) => {
    Alert.alert(
      'Delete Session Request',
      `Are you sure you want to permanently delete this session request from ${session.student_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Delete only this expert's own request, only if the
              // status is still what this screen saw, and confirm a
              // row was actually removed. Another provider's booking
              // can never be deleted from here.
              if (!profile?.id || session.expert_id !== profile.id) {
                Alert.alert('Not permitted', 'You can only delete your own session requests.');
                return;
              }
              const { data: deleted, error } = await supabase
                .from('book_request')
                .delete()
                .eq('id', session.id)
                .eq('expert_id', profile.id)
                .eq('status', session.status)
                .select('id');

              if (error || !deleted?.length) {
                if (error) logger.error('Error deleting session:', error);
                Alert.alert('Not deleted', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Pending/approved requests hold a reserved slot: free it.
              // (For an already-rejected request the booked_by guard in
              // freeSlotForSession prevents freeing someone else's slot.)
              const slotFreed = session.status === 'rejected'
                ? true
                : await freeSlotForSession(session);
              Alert.alert(
                slotFreed ? 'Success' : 'Deleted with a warning',
                slotFreed
                  ? 'Session request deleted and slot freed.'
                  : 'Session request deleted, but its slot could not be freed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return '#C99536';
      case 'approved': return '#7FB894';
      case 'rejected': return '#8A72D6';
      default: return '#8B7BB5';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending': return '⏳';
      case 'approved': return '✅';
      case 'rejected': return '❌';
      default: return '📋';
    }
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Not specified';
    try {
      // Date-only values parse as UTC midnight; build them locally so the
      // displayed day never shifts.
      const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
      const date = dateOnly
        ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
        : new Date(dateString);
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return dateString;
    }
  };

  const handleChatWithStudent = (session: SessionRequest) => {
    router.push({
      pathname: '/expert/expert-chat',
      params: { studentId: session.student_id}
    });
  };

  const renderSessionCard = (session: SessionRequest, index: number) => (
    <View key={`session-${session.id}-${index}`} style={styles.sessionCard}>
      {/* Status Badge and Chat Button */}
      <View style={styles.sessionHeader}>
        <View style={[styles.sessionStatusBadge, { backgroundColor: getStatusColor(session.status) + '20' }]}>
          <Text style={styles.sessionStatusIcon}>{getStatusIcon(session.status)}</Text>
          <Text style={[styles.sessionStatusText, { color: getStatusColor(session.status) }]}>
            {session.status.charAt(0).toUpperCase() + session.status.slice(1)}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.chatIconButton}
          onPress={() => handleChatWithStudent(session)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Chat with ${session.student_name}`}
        >
          <Ionicons name="chatbubble-ellipses" size={24} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Student Information */}
      <View style={styles.studentSection}>
        <Text style={styles.sectionLabel}>Student Details</Text>
        <View style={styles.studentInfo}>
          <View style={styles.infoRow}>
            <Ionicons name="person" size={18} color={Colors.primary} />
            <Text style={styles.studentName} numberOfLines={1}>{session.student_name}</Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="card-outline" size={18} color="#5F4B8B" />
            <Text style={styles.infoText} numberOfLines={1}>ID: {session.student_registration_number}</Text>
          </View>
          {session.student_email && (
            <View style={styles.infoRow}>
              <Ionicons name="mail-outline" size={18} color="#5F4B8B" />
              <Text style={styles.infoText} numberOfLines={1}>{session.student_email}</Text>
            </View>
          )}
          {!!session.student_course && session.student_course !== 'N/A' && (
            <View style={styles.infoRow}>
              <Ionicons name="school-outline" size={18} color="#5F4B8B" />
              <Text style={styles.infoText} numberOfLines={2}>{facultyLabel(session.student_course) || session.student_course}</Text>
            </View>
          )}
          <View style={styles.infoRow}>
            <Ionicons name="repeat-outline" size={18} color="#5F4B8B" />
            <Text style={styles.infoText} numberOfLines={1}>
              {sessionsForStudent(sessionRequests, session) > 1
                ? `Returning student · ${sessionsForStudent(sessionRequests, session)} sessions booked`
                : 'First session with you'}
            </Text>
          </View>
        </View>
      </View>

      {/* Session Details */}
      <View style={styles.sessionSection}>
        <Text style={styles.sectionLabel}>Session Details</Text>
        <View style={styles.sessionDetails}>
          <View style={styles.detailRow}>
            <Text style={styles.detailIcon}>📅</Text>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>Date</Text>
              <Text style={styles.detailValue}>{formatDate(session.session_date)}</Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailIcon}>⏰</Text>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>Time</Text>
              <Text style={styles.detailValue}>{session.session_time || 'Not specified'}</Text>
            </View>
          </View>
          {session.booking_mode && (
            <View style={styles.detailRow}>
              <Text style={styles.detailIcon}>{session.booking_mode === 'online' ? '🌐' : '🏢'}</Text>
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>Mode</Text>
                <Text style={styles.detailValue}>
                  {session.booking_mode === 'online' ? 'Online Session' : 'Offline Session'}
                </Text>
              </View>
            </View>
          )}
          {session.notes && (
            <View style={styles.detailRow}>
              <Text style={styles.detailIcon}>📝</Text>
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>Notes</Text>
                <Text style={styles.detailValue}>{session.notes}</Text>
              </View>
            </View>
          )}
        </View>
      </View>

      {/* Request Info */}
      <View style={styles.requestInfo}>
        <Text style={styles.requestedAt}>
          Last Updated: {formatDate(session.updated_at)}
        </Text>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionButtons}>
        {session.status === 'pending' && (
          <>
            <TouchableOpacity
              style={[styles.actionButton, styles.confirmButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleConfirm(session)}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="checkmark-circle" size={20} color="#fff" />
              <Text style={styles.actionButtonText}>Approve</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionButton, styles.rejectButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleReject(session)}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="close-circle" size={20} color="#fff" />
              <Text style={styles.actionButtonText}>Reject</Text>
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity
          style={[styles.actionButton, styles.deleteButton, actionInFlightId === session.id && styles.disabledButton]}
          onPress={() => handleDelete(session)}
          activeOpacity={0.7}
          disabled={actionInFlightId === session.id}
          accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
        >
          <Ionicons name="trash" size={20} color="#fff" />
          <Text style={styles.actionButtonText}>Delete</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerContent}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Session Requests</Text>
          <Text style={styles.headerSubtitle}>
            {(searchQuery ? filteredSessions.length : sessionRequests.length)} request{(searchQuery ? filteredSessions.length : sessionRequests.length) !== 1 ? 's' : ''}
          </Text>
        </View>
        <TouchableOpacity
          onPress={onRefresh}
          style={styles.refreshButton}
          accessibilityRole="button"
          accessibilityLabel="Refresh session requests"
        >
          <Ionicons name="refresh-outline" size={24} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Content */}
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} progressBackgroundColor="#FFFFFF" />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={20} color="#5F4B8B" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by student name, ID, or status..."
              placeholderTextColor="#8B7BB5"
              value={searchQuery}
              onChangeText={handleSearch}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={INPUT_LIMITS.search}
              returnKeyType="search"
              accessibilityLabel="Search session requests"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => handleSearch('')} style={styles.clearButton} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color="#5F4B8B" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* At a glance: today's load and pending decisions */}
        {sessionRequests.length > 0 && (() => {
          const now = new Date();
          const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          const summary = summarizeProviderSessions(sessionRequests, todayKey);
          return (
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{summary.today}</Text>
                <Text style={styles.summaryLabel}>Today</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{summary.pending}</Text>
                <Text style={styles.summaryLabel}>Pending</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{summary.approved}</Text>
                <Text style={styles.summaryLabel}>Approved</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{summary.uniqueStudents}</Text>
                <Text style={styles.summaryLabel}>Students</Text>
              </View>
            </View>
          );
        })()}

        {/* Session Requests List */}
        <View style={styles.clientsSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} numberOfLines={1}>{searchQuery ? 'Search Results' : 'All Session Requests'}</Text>
            <View style={styles.clientCount}>
              <Text style={styles.clientCountText}>{searchQuery ? filteredSessions.length : sessionRequests.length}</Text>
            </View>
          </View>

          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={Colors.primary} />
              <Text style={styles.loadingText}>Loading session requests...</Text>
            </View>
          ) : sessionRequests.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="calendar-outline" size={80} color="#C3A6E8" />
              <Text style={styles.emptyTitle}>No Session Requests</Text>
              <Text style={styles.emptyText}>
                Student session requests will appear here.{'\n'}
                Pull down to refresh the list.
              </Text>
            </View>
          ) : (filteredSessions.length === 0 && !!searchQuery) ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="search-outline" size={80} color="#C3A6E8" />
              <Text style={styles.emptyTitle}>No Results Found</Text>
              <Text style={styles.emptyText}>
                No session requests match your search for "{searchQuery}".{'\n'}
                Try searching by student name, ID, or status.
              </Text>
            </View>
          ) : (
            filteredSessions.map((session, index) => renderSessionCard(session, index))
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
    justifyContent: 'space-between',
    elevation: 4,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  headerContent: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#E6DEF2',
    marginTop: 2,
  },
  refreshButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  searchContainer: {
    marginBottom: 20,
  },
  searchBar: {
    backgroundColor: '#fff',
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 4,
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    fontSize: 16,
    color: '#35215E',
    paddingVertical: 0,
  },
  clearButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  clientsSection: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
  },
  clientCount: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 24,
    alignItems: 'center',
  },
  clientCountText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  loadingContainer: {
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#fff',
    borderRadius: 15,
    marginVertical: 10,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
    color: '#5F4B8B',
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#fff',
    borderRadius: 15,
    marginVertical: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#8B7BB5',
    marginTop: 15,
  },
  emptyText: {
    fontSize: 14,
    color: '#5F4B8B',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
  },
  patientCard: {
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 20,
    marginBottom: 15,
    elevation: 3,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3.84,
  },
  patientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  patientNameSection: {
    flex: 1,
  },
  patientName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 2,
  },
  patientId: {
    fontSize: 12,
    color: '#5F4B8B',
    fontStyle: 'italic',
  },
  patientInfo: {
    marginBottom: 15,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  patientDetail: {
    fontSize: 14,
    color: '#5F4B8B',
    marginLeft: 8,
    flex: 1,
  },
  actionButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  chatButton: {
    flex: 1,
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
  },
  chatButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    marginLeft: 5,
  },
  tabContainer: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderRadius: 12,
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  activeTab: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#5F4B8B',
  },
  activeTabText: {
    color: '#fff',
  },
  tabBadge: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
    minWidth: 20,
    alignItems: 'center',
  },
  tabBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  sessionCard: {
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 20,
    marginBottom: 15,
    elevation: 3,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3.84,
  },
  sessionHeader: {
    marginBottom: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sessionStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: 'flex-start',
  },
  chatIconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: Colors.accentLight || '#FBF8FE',
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  sessionStatusIcon: {
    fontSize: 16,
    marginRight: 6,
  },
  sessionStatusText: {
    fontSize: 14,
    fontWeight: '600',
  },
  sessionStudentInfo: {
    marginBottom: 15,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  sessionStudentName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 4,
  },
  sessionStudentReg: {
    fontSize: 12,
    color: '#5F4B8B',
    fontStyle: 'italic',
    marginBottom: 2,
  },
  sessionStudentCourse: {
    fontSize: 14,
    color: '#5F4B8B',
  },
  sessionDetails: {
    marginBottom: 10,
  },
  sessionDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sessionDetailIcon: {
    fontSize: 16,
    marginRight: 8,
    width: 24,
  },
  sessionDetailText: {
    fontSize: 14,
    color: '#5F4B8B',
    flex: 1,
  },
  sessionFooter: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#FBF8FE',
  },
  sessionRequestedAt: {
    fontSize: 12,
    color: '#8B7BB5',
    fontStyle: 'italic',
  },
  studentSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  sessionSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#FBF8FE',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8B7BB5',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  studentInfo: {
    gap: 10,
  },
  studentName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    flex: 1,
    minWidth: 0,
  },
  infoText: {
    fontSize: 15,
    color: '#5F4B8B',
    flex: 1,
    minWidth: 0,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  detailIcon: {
    fontSize: 20,
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 13,
    color: '#8B7BB5',
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 15,
    color: '#35215E',
    fontWeight: '500',
  },
  requestInfo: {
    marginBottom: 16,
  },
  requestedAt: {
    fontSize: 13,
    color: '#8B7BB5',
    fontStyle: 'italic',
  },
  actionButton: {
    flex: 1,
    minWidth: 104,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    gap: 6,
  },
  confirmButton: {
    backgroundColor: '#7FB894',
  },
  rejectButton: {
    backgroundColor: '#8A72D6',
  },
  deleteButton: {
    backgroundColor: '#AC909C',
  },
  disabledButton: {
    opacity: 0.5,
  },
  actionButtonText: {
    flexShrink: 1,
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },

  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: '#F3ECFC',
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#5C389E',
  },
  summaryLabel: {
    fontSize: 12,
    color: '#5C389E',
    marginTop: 2,
  },
});