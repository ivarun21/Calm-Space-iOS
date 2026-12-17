import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Modal, StatusBar } from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { logger } from '@/lib/logger';
import { fetchPublicProfileByRegistration } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTimeToDb } from '@/lib/peerScheduleSafety';
import { Alert } from '@/lib/appAlert';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { BackButton } from '@/components/BackButton';
import { requestEventPush } from '@/lib/notificationService';
import { facultyLabel } from '@/constants/courses';
import { sessionsForStudent } from '@/lib/providerSummary';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface ClientSession {
  id: string;
  studentId: string;
  studentName: string;
  studentReg: string;
  session_date: string;
  session_time: string;
  booking_mode?: 'online' | 'offline';
  status: 'pending' | 'approved' | 'rejected' | 'complete';
  notes?: string;
  studentCourse?: string;
  created_at: string;
}

interface ClientDetails extends ClientSession {
  studentType?: string;
}

export default function PeerClientsPage() {
  const router = useRouter();
  const {session } = useAuth();
  const {data: profile} = useProfile(session?.user.id);

  const [clients, setClients] = useState<ClientSession[]>([]);
  const [filteredClients, setFilteredClients] = useState<ClientSession[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'complete'>('all');
  const [selectedClient, setSelectedClient] = useState<ClientDetails | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  const autoRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Latest peer registration, so a slow load for a previous account
  // can never publish its clients over the current account's list.
  const profileRegRef = useRef(profile?.registration_number);
  profileRegRef.current = profile?.registration_number;
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (profile) {
      loadClients();
    }
  }, [profile]);

  // Auto-refresh on screen focus
  useFocusEffect(
    useCallback(() => {
      if (profile) {
        loadClients();
      }
    }, [profile])
  );

  // Setup auto-refresh interval (every 45 seconds) + Real-time subscription
  useEffect(() => {
    // A profile row can carry a null registration number; subscribing
    // with eq.null would open a dead channel and poll for nothing.
    if (!profile?.registration_number) return;

    // Set up real-time subscription for instant updates
    const channel = supabase
      .channel(uniqueChannelName(`peer_clients_${profile.registration_number}`))
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'book_request',
          filter: `expert_registration_number=eq.${profile.registration_number}`,
        },
        (payload) => {
          logger.debug('Client session changed:', payload);
          // Reload data immediately on any change
          loadClients();
        }
      )
      .subscribe();

    // Also keep polling as backup (every 45 seconds)
    autoRefreshIntervalRef.current = setInterval(() => {
      loadClients();
    }, RefreshConfig.CLIENT_LIST_REFRESH_INTERVAL);

    return () => {
      supabase.removeChannel(channel);
      if (autoRefreshIntervalRef.current) {
        clearInterval(autoRefreshIntervalRef.current);
      }
    };
  }, [profile]);

  useEffect(() => {
    filterClients();
  }, [clients, searchQuery, selectedFilter]);


  // Background refreshes (poll/realtime/focus) stay silent: the list
  // must not flash a spinner or pop an alert every 45 seconds.
  const loadClients = async (silent = hasLoadedRef.current) => {
    const reg = profile?.registration_number;
    if (!reg) return;
    if (!silent) setLoading(true);
    try {
      // Load sessions where peer listener is the expert. Client email
      // is never selected: peer listeners chat in-app only.
      const { data, error } = await supabase
        .from('book_request')
        .select('id, student_id, user_name, student_name, student_registration_number, session_date, session_time, booking_mode, status, notes, reason, student_course, created_at')
        .eq('expert_registration_number', reg)
        .order('created_at', { ascending: false })
        .limit(100);

      if (profileRegRef.current !== reg) return;
      if (error) {
        logger.error('Error loading clients:', error);
        if (!silent) {
          Alert.alert('Error', 'Failed to load client sessions');
          setClients([]);
        }
      } else if (data) {
        const transformedClients: ClientSession[] = data.map(session => ({
          id: session.id?.toString() || `session_${Math.random()}`,
          studentId: session.student_id || '',
          studentName: session.user_name || session.student_name || 'Unknown Student',
          studentReg: session.student_registration_number?.toString() || 'N/A',
          session_date: session.session_date || '',
          session_time: session.session_time || '',
          booking_mode: session.booking_mode || undefined,
          status: session.status || 'pending',
          notes: session.notes || session.reason || '',
          studentCourse: session.student_course || '',
          created_at: session.created_at || ''
        }));
        setClients(transformedClients);
        hasLoadedRef.current = true;
      }
    } catch (error) {
      logger.error('Error loading clients:', error);
      if (!silent && profileRegRef.current === reg) {
        if (error instanceof Error && (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch'))) {
          Alert.alert('Network Error', 'Unable to load clients. Please check your internet connection.');
        } else {
          Alert.alert('Error', 'An error occurred while loading clients');
        }
        setClients([]);
      }
    } finally {
      if (profileRegRef.current === reg) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  const filterClients = () => {
    let filtered = [...clients];

    // Filter by status
    if (selectedFilter !== 'all') {
      filtered = filtered.filter(c => c.status === selectedFilter);
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(c =>
        c.studentName.toLowerCase().includes(q) ||
        c.studentReg.toLowerCase().includes(q) ||
        c.notes?.toLowerCase().includes(q)
      );
    }

    setFilteredClients(filtered);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadClients(true);
  };

  const handleViewDetails = async (client: ClientSession) => {
    try {
      // Fetch additional user details from profiles table
      const { data: profileData, error } = await fetchPublicProfileByRegistration(
        parseInt(client.studentReg),
      );

      if (error) {
        logger.error('Error fetching client details:', error);
      }

      // Combine client session data with profile data
      const clientDetails: ClientDetails = {
        ...client,
        studentType: profileData?.type ?? undefined,
      };

      setSelectedClient(clientDetails);
      setShowDetailsModal(true);
    } catch (err) {
      logger.error('Error:', err);
      Alert.alert('Error', 'Failed to load client details');
    }
  };

  const handleMessageClient = (client: ClientDetails) => {
    logger.debug('Message client pressed with:', {
      studentId: client.studentId,
      studentName: client.studentName,
    });

    if (!client.studentId) {
      Alert.alert('Error', 'Cannot start chat. Student information is missing.');
      return;
    }
    if (client.studentId === profile?.id) {
      Alert.alert('Error', 'You cannot chat with yourself.');
      return;
    }

    // Navigate to chat page with client info
    router.push({
      pathname: '/student/chat',
      params: {
        participantId: client.studentId,
        participantName: client.studentName,
        participantType: client.studentType || 'STUDENT',
      }
    });
    setShowDetailsModal(false);
  };

  // Free exactly the slot this session booked: peer + date + start_time +
  // booked_by must all match, so another session's slot is never freed.
  const freeBookedSlot = async (sessionData: any): Promise<boolean> => {
    const startTime = normalizeSessionTimeToDb(sessionData.session_time);
    if (!startTime) return false;
    const { data, error } = await supabase
      .from('student_schedule')
      .update({ is_available: true, is_booked: false, booked_by: null })
      .eq('peer_registration_number', profile?.registration_number)
      .eq('date', sessionData.session_date)
      .eq('start_time', startTime)
      .eq('booked_by', sessionData.student_id)
      .select('id');
    if (error) logger.error('Error freeing slot:', error);
    return !error && !!data?.length;
  };

  const handleApprove = async (clientId: string) => {
    Alert.alert(
      'Approve Session',
      'Are you sure you want to approve this session request?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .maybeSingle();

              if (fetchError || !sessionData) {
                logger.error('Error fetching session details:', fetchError);
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              if (sessionData.status !== 'pending') {
                Alert.alert('Already Updated', 'This request is no longer pending.');
                await loadClients();
                return;
              }

              const sessionTimeFormatted = normalizeSessionTimeToDb(sessionData.session_time);
              const peerRegNum = parseInt(profile?.registration_number?.toString() || '0', 10);
              if (!sessionTimeFormatted) {
                Alert.alert('Error', 'This session has an invalid time.');
                return;
              }

              const { data: matchingSlot, error: slotCheckError } = await supabase
                .from('student_schedule')
                .select('*')
                .eq('peer_registration_number', peerRegNum)
                .eq('date', sessionData.session_date)
                .eq('start_time', sessionTimeFormatted)
                .maybeSingle();

              if (slotCheckError) {
                logger.error('Error checking slot availability:', slotCheckError);
                Alert.alert('Error', 'Failed to check slot availability');
                return;
              }

              const reservedForStudent = !!matchingSlot
                && String(matchingSlot.booked_by ?? '') === String(sessionData.student_id);
              if (!matchingSlot || (!matchingSlot.is_available && !reservedForStudent)) {
                Alert.alert(
                  'Slot Unavailable',
                  'This time slot is no longer available. It may have been booked by another student.',
                  [{ text: 'OK' }]
                );
                await supabase
                  .from('book_request')
                  .update({ status: 'rejected' })
                  .eq('id', clientId)
                  .eq('expert_registration_number', profile?.registration_number)
                  .eq('status', 'pending');
                await loadClients();
                return;
              }

              // Claim the slot first with a conditional update: if another
              // approval won the race, this matches no row and we stop.
              const claimQuery = supabase
                .from('student_schedule')
                .update({ is_available: false, is_booked: true, booked_by: sessionData.student_id })
                .eq('id', matchingSlot.id);
              const { data: claimedSlot, error: claimError } = await (
                reservedForStudent
                  ? claimQuery.eq('booked_by', sessionData.student_id)
                  : claimQuery.eq('is_available', true)
              ).select('id').maybeSingle();

              if (claimError || !claimedSlot) {
                Alert.alert(
                  'Slot Unavailable',
                  'This time slot was just booked by another student.',
                );
                await loadClients();
                return;
              }

              // Approve only if the request is still pending; otherwise
              // release the slot we just claimed.
              const { data: approved, error: approveError } = await supabase
                .from('book_request')
                .update({ status: 'approved' })
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .eq('status', 'pending')
                .select('id')
                .maybeSingle();

              if (approveError || !approved) {
                await supabase
                  .from('student_schedule')
                  .update({ is_available: true, is_booked: false, booked_by: null })
                  .eq('id', matchingSlot.id)
                  .eq('booked_by', sessionData.student_id);
                Alert.alert('Error', 'Failed to approve session. Please try again.');
                await loadClients();
                return;
              }

              void requestEventPush('booking', clientId);
              Alert.alert('Success', 'Session approved successfully and slot marked as booked');
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            }
          }
        }
      ]
    );
  };

  const handleReject = async (clientId: string) => {
    Alert.alert(
      'Reject Session',
      'Are you sure you want to reject this session request?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .maybeSingle();

              if (fetchError || !sessionData) {
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              if (sessionData.status !== 'pending' && sessionData.status !== 'approved') {
                Alert.alert('Already Updated', 'This request can no longer be rejected.');
                await loadClients();
                return;
              }

              // Conditional on the status we just read, so a concurrent
              // approve/complete is never silently overwritten.
              const { data: rejected, error } = await supabase
                .from('book_request')
                .update({ status: 'rejected' })
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .eq('status', sessionData.status)
                .select('id')
                .maybeSingle();

              if (error || !rejected) {
                logger.error('Error rejecting session:', error);
                Alert.alert('Error', 'Failed to reject session. It may have just changed.');
                await loadClients();
                return;
              }

              // Pending booking already reserves the slot; free it too.
              if (sessionData.status === 'approved' || sessionData.status === 'pending') {
                const freed = await freeBookedSlot(sessionData);
                if (!freed) {
                  Alert.alert(
                    'Session Rejected',
                    'The session was rejected, but its slot could not be freed. Please check your schedule.',
                  );
                  await loadClients();
                  return;
                }
              }

              void requestEventPush('booking', clientId);
              Alert.alert('Success', 'Session rejected');
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            }
          }
        }
      ]
    );
  };

  const handleComplete = async (clientId: string) => {
    Alert.alert(
      'Mark as Completed',
      'Mark this session as completed?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Complete',
          onPress: async () => {
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .maybeSingle();

              if (fetchError || !sessionData) {
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              // Only an approved session can be completed.
              if (sessionData.status !== 'approved') {
                Alert.alert('Not Approved', 'Only an approved session can be marked as completed.');
                await loadClients();
                return;
              }

              const { data: completed, error } = await supabase
                .from('book_request')
                .update({ status: 'complete' })
                .eq('id', clientId)
                .eq('expert_registration_number', profile?.registration_number)
                .eq('status', 'approved')
                .select('id')
                .maybeSingle();

              if (error || !completed) {
                Alert.alert('Error', 'Failed to mark session as completed. It may have just changed.');
                await loadClients();
                return;
              }

              const freed = await freeBookedSlot(sessionData);
              Alert.alert(
                freed ? 'Success' : 'Session Completed',
                freed
                  ? 'Session marked as completed and slot freed'
                  : 'Session marked as completed, but its slot could not be freed. Please check your schedule.',
              );
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            }
          }
        }
      ]
    );
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'Date not set';
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const formatTime = (timeStr: string) => {
    try {
      const [hours, minutes] = timeStr.split(':');
      const hour = parseInt(hours);
      if (Number.isNaN(hour) || !minutes) return timeStr;
      const ampm = hour >= 12 ? 'PM' : 'AM';
      const displayHour = hour % 12 || 12;
      return `${displayHour}:${minutes} ${ampm}`;
    } catch {
      return timeStr;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return '#C98E36';
      case 'approved': return '#7FB894';
      case 'rejected': return '#8A72D6';
      case 'complete': return '#A589E8';
      default: return Colors.textSecondary;
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>My Clients</Text>
          {profile?.registration_number && (
            <Text style={styles.headerSubtitle}>
              Reg No: {profile.registration_number}
            </Text>
          )}
        </View>
        <View style={styles.placeholder} />
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color={Colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name or registration..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholderTextColor={Colors.textSecondary}
          maxLength={INPUT_LIMITS.search}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterContainer}
        contentContainerStyle={styles.filterContent}
      >
        {(['all', 'pending', 'approved', 'rejected', 'complete'] as const).map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[
              styles.filterTab,
              selectedFilter === filter && styles.filterTabActive
            ]}
            onPress={() => setSelectedFilter(filter)}
            accessibilityRole="tab"
            accessibilityState={{ selected: selectedFilter === filter }}
          >
            <Text
              style={[
                styles.filterText,
                selectedFilter === filter && styles.filterTextActive
              ]}
            >
              {filter === 'complete' ? 'Completed' : filter.charAt(0).toUpperCase() + filter.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Content */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loadingText}>Loading clients...</Text>
        </View>
      ) : filteredClients.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="people-outline" size={80} color={Colors.textSecondary} />
          <Text style={styles.emptyText}>
            {searchQuery ? 'No matching clients found' : 'No client sessions yet'}
          </Text>
          <Text style={styles.emptySubText}>
            {searchQuery
              ? 'Try adjusting your search'
              : 'Client session requests will appear here'}
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} progressBackgroundColor="#FFFFFF" />
          }
        >
          {filteredClients.map((client) => (
            <TouchableOpacity
              key={client.id}
              style={styles.clientCard}
              onPress={() => handleViewDetails(client)}
              activeOpacity={0.7}
            >
              {/* Client Header */}
              <View style={styles.clientHeader}>
                <View style={styles.clientInfo}>
                  <Text style={styles.clientName} numberOfLines={1}>{client.studentName}</Text>
                  <Text style={styles.clientReg}>Reg: {client.studentReg}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: getStatusColor(client.status) + '20' }
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: getStatusColor(client.status) }
                    ]}
                  >
                    {client.status.charAt(0).toUpperCase() + client.status.slice(1)}
                  </Text>
                </View>
              </View>

              {/* Session Details */}
              <View style={styles.sessionDetails}>
                <View style={styles.detailRow}>
                  <Ionicons name="calendar" size={16} color={Colors.primary} />
                  <Text style={styles.detailText}>{formatDate(client.session_date)}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Ionicons name="time" size={16} color={Colors.primary} />
                  <Text style={styles.detailText}>{formatTime(client.session_time)}</Text>
                </View>
                {!!client.studentCourse && (
                  <View style={styles.detailRow}>
                    <Ionicons name="school-outline" size={16} color={Colors.primary} />
                    <Text style={styles.detailText} numberOfLines={2}>{facultyLabel(client.studentCourse) || client.studentCourse}</Text>
                  </View>
                )}
                <View style={styles.detailRow}>
                  <Ionicons name="repeat-outline" size={16} color={Colors.primary} />
                  <Text style={styles.detailText}>
                    {sessionsForStudent(clients.map(c => ({ student_id: c.studentId, student_registration_number: c.studentReg })), { student_id: client.studentId, student_registration_number: client.studentReg }) > 1
                      ? 'Returning student'
                      : 'First session with you'}
                  </Text>
                </View>
                {client.booking_mode && (
                  <View style={styles.detailRow}>
                    <Ionicons
                      name={client.booking_mode === 'online' ? 'videocam' : 'person'}
                      size={16}
                      color={Colors.primary}
                    />
                    <Text style={styles.detailText}>
                      {client.booking_mode === 'online' ? 'Online Session' : 'In-Person Session'}
                    </Text>
                  </View>
                )}
              </View>

              {/* Notes */}
              {client.notes && (
                <View style={styles.notesContainer}>
                  <Text style={styles.notesLabel}>Notes:</Text>
                  <Text style={styles.notesText} numberOfLines={4}>{client.notes}</Text>
                </View>
              )}

              {/* Chat Button - Always visible */}
              <TouchableOpacity
                style={styles.chatButton}
                onPress={(e) => {
                  e.stopPropagation();
                  
                  logger.debug('Chat button pressed with client:', {
                    studentId: client.studentId,
                    studentName: client.studentName,
                    studentReg: client.studentReg,
                  });

                  if (!client.studentId) {
                    Alert.alert('Error', 'Cannot start chat. Student information is missing.');
                    return;
                  }
                  if (client.studentId === profile?.id) {
                    Alert.alert('Error', 'You cannot chat with yourself.');
                    return;
                  }

                  router.push({
                    pathname: '/student/chat',
                    params: {
                      participantId: client.studentId,
                      participantName: client.studentName,
                      participantType: 'STUDENT',
                    }
                  });
                }}
              >
                <Ionicons name="chatbubble-ellipses" size={18} color={Colors.primary} />
                <Text style={styles.chatButtonText}>Chat with Client</Text>
              </TouchableOpacity>

              {/* Action Buttons */}
              {client.status === 'pending' && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.approveButton]}
                    onPress={() => handleApprove(client.id)}
                  >
                    <Ionicons name="checkmark-circle" size={20} color="white" />
                    <Text style={styles.actionButtonText}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.rejectButton]}
                    onPress={() => handleReject(client.id)}
                  >
                    <Ionicons name="close-circle" size={20} color="white" />
                    <Text style={styles.actionButtonText}>Reject</Text>
                  </TouchableOpacity>
                </View>
              )}

              {client.status === 'approved' && (
                <TouchableOpacity
                  style={[styles.actionButton, styles.completeButton]}
                  onPress={() => handleComplete(client.id)}
                >
                  <Ionicons name="checkmark-done" size={20} color="white" />
                  <Text style={styles.actionButtonText}>Mark as Completed</Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Client Details Modal */}
      <Modal
        visible={showDetailsModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowDetailsModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Client Details</Text>
              <TouchableOpacity
                onPress={() => setShowDetailsModal(false)}
                style={styles.modalCloseButton}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close client details"
              >
                <Ionicons name="close" size={28} color={Colors.text} />
              </TouchableOpacity>
            </View>

            {selectedClient && (
              <ScrollView
                style={styles.modalScroll}
                showsVerticalScrollIndicator={false}
              >
                {/* Contact Actions */}
                <View style={styles.contactActionsContainer}>
                  <TouchableOpacity
                    style={styles.contactButton}
                    onPress={() => handleMessageClient(selectedClient)}
                  >
                    <Ionicons name="chatbubble" size={20} color="white" />
                    <Text style={styles.contactButtonText}>Message</Text>
                  </TouchableOpacity>
                  
                </View>

                {/* Client Info Section */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Personal Information</Text>
                  
                  <View style={styles.modalDetailRow}>
                    <Ionicons name="person" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Name</Text>
                      <Text style={styles.modalDetailValue}>{selectedClient.studentName}</Text>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="card" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Registration Number</Text>
                      <Text style={styles.modalDetailValue}>{selectedClient.studentReg}</Text>
                    </View>
                  </View>

                  {selectedClient.studentType && (
                    <View style={styles.modalDetailRow}>
                      <Ionicons name="briefcase" size={20} color={Colors.primary} />
                      <View style={styles.modalDetailContent}>
                        <Text style={styles.modalDetailLabel}>User Type</Text>
                        <Text style={styles.modalDetailValue}>{selectedClient.studentType}</Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* Session Info Section */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Session Information</Text>
                  
                  <View style={styles.modalDetailRow}>
                    <Ionicons name="calendar" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Date</Text>
                      <Text style={styles.modalDetailValue}>{formatDate(selectedClient.session_date)}</Text>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="time" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Time</Text>
                      <Text style={styles.modalDetailValue}>{formatTime(selectedClient.session_time)}</Text>
                    </View>
                  </View>

                  {selectedClient.booking_mode && (
                    <View style={styles.modalDetailRow}>
                      <Ionicons
                        name={selectedClient.booking_mode === 'online' ? 'videocam' : 'person'}
                        size={20}
                        color={Colors.primary}
                      />
                      <View style={styles.modalDetailContent}>
                        <Text style={styles.modalDetailLabel}>Mode</Text>
                        <Text style={styles.modalDetailValue}>
                          {selectedClient.booking_mode === 'online' ? 'Online Session' : 'In-Person Session'}
                        </Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="information-circle" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Status</Text>
                      <View style={[styles.statusBadge, { backgroundColor: getStatusColor(selectedClient.status) + '20' }]}>
                        <Text style={[styles.statusText, { color: getStatusColor(selectedClient.status) }]}>
                          {selectedClient.status.charAt(0).toUpperCase() + selectedClient.status.slice(1)}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="time-outline" size={20} color={Colors.primary} />
                    <View style={styles.modalDetailContent}>
                      <Text style={styles.modalDetailLabel}>Requested On</Text>
                      <Text style={styles.modalDetailValue}>
                        {new Date(selectedClient.created_at).toLocaleString('en-US', {
                          dateStyle: 'medium',
                          timeStyle: 'short'
                        })}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Notes Section */}
                {selectedClient.notes && (
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Notes</Text>
                    <View style={styles.modalNotesBox}>
                      <Text style={styles.modalNotesText}>{selectedClient.notes}</Text>
                    </View>
                  </View>
                )}

                {/* Action Buttons in Modal */}
                <View style={styles.modalActionsSection}>
                  {selectedClient.status === 'pending' && (
                    <View style={styles.actionButtons}>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.approveButton]}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleApprove(selectedClient.id);
                        }}
                      >
                        <Ionicons name="checkmark-circle" size={20} color="white" />
                        <Text style={styles.actionButtonText}>Approve</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.rejectButton]}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleReject(selectedClient.id);
                        }}
                      >
                        <Ionicons name="close-circle" size={20} color="white" />
                        <Text style={styles.actionButtonText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {selectedClient.status === 'approved' && (
                    <TouchableOpacity
                      style={[styles.actionButton, styles.completeButton]}
                      onPress={() => {
                        setShowDetailsModal(false);
                        handleComplete(selectedClient.id);
                      }}
                    >
                      <Ionicons name="checkmark-done" size={20} color="white" />
                      <Text style={styles.actionButtonText}>Mark as Completed</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 15,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: Colors.text,
    textAlign: 'center',
  },
  headerSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  placeholder: {
    width: 40,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    marginHorizontal: 20,
    marginTop: 15,
    marginBottom: 10,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 16,
    color: Colors.text,
  },
  filterContainer: {
    marginBottom: 15,
    maxHeight: 60,
  },
  filterContent: {
    paddingHorizontal: 20,
    paddingRight: 40,
  },
  filterTab: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 10,
  },
  filterTabActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  filterTextActive: {
    color: Colors.white,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: Colors.textSecondary,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: Colors.text,
    marginTop: 20,
    marginBottom: 10,
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 20,
  },
  clientCard: {
    backgroundColor: Colors.white,
    borderRadius: 15,
    padding: 15,
    marginBottom: 15,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  clientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  clientInfo: {
    flex: 1,
  },
  clientName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: 4,
  },
  clientReg: {
    fontSize: 14,
    color: Colors.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  sessionDetails: {
    backgroundColor: Colors.backgroundLight,
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailText: {
    fontSize: 14,
    color: Colors.text,
    marginLeft: 8,
  },
  notesContainer: {
    backgroundColor: Colors.backgroundLight,
    padding: 12,
    borderRadius: 10,
    marginBottom: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#C98E36',
  },
  notesLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: 4,
  },
  notesText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20,
  },
  chatButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 10,
    marginBottom: 10,
    gap: 8,
  },
  chatButtonText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 10,
    gap: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  approveButton: {
    backgroundColor: '#7FB894',
  },
  rejectButton: {
    backgroundColor: '#8A72D6',
  },
  completeButton: {
    backgroundColor: '#A589E8',
  },
  actionButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: 'bold',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    maxHeight: '90%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: Colors.text,
  },
  modalCloseButton: {
    padding: 4,
  },
  modalScroll: {
    flex: 1,
  },
  modalSection: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: 15,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  modalDetailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingLeft: 5,
  },
  modalDetailContent: {
    flex: 1,
    marginLeft: 12,
  },
  modalDetailLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  modalDetailValue: {
    fontSize: 16,
    color: Colors.text,
    fontWeight: '500',
  },
  modalNotesBox: {
    backgroundColor: Colors.backgroundLight,
    padding: 15,
    borderRadius: 10,
    borderLeftWidth: 3,
    borderLeftColor: '#C98E36',
  },
  modalNotesText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 22,
  },
  modalActionsSection: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  contactActionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
    gap: 10,
  },
  contactButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    gap: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
    minWidth: '30%',
  },
  contactButtonText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
});
