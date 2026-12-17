import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { Colors } from '@/constants/Colors';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import {
  isAuthorizedAdminLocationViewer,
  isValidLocationCoordinates,
  isConfirmedLocationDeactivation,
  normalizeStudentLocation,
  type NormalizedStudentLocation,
} from '@/lib/adminLocationSafety';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { uniqueChannelName } from '@/lib/realtimeChannel';

type StudentLocation = NormalizedStudentLocation;


// Keep the existing back-button offset, but grow it past taller status bars/notches.
const BACK_TOP_MARGIN = Math.max(40, (StatusBar.currentHeight ?? 0) + 20);

export default function AdminLocation() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: profileLoading } = useProfile(session?.user.id);
  const adminId = isAuthorizedAdminLocationViewer(session?.user.id, adminProfile) ? session!.user.id : null;
  const activeAdminId = useRef<string | null>(null);
  const inactiveRequests = useRef(new Set<string>());
  const [studentLocations, setStudentLocations] = useState<StudentLocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [inactiveInFlightIds, setInactiveInFlightIds] = useState<Set<string>>(new Set());

  // Client-side gating avoids cross-account cached data. Live RLS must
  // independently restrict location access to authorized ADMIN accounts.
  const fetchStudentLocations = async (viewerId: string, refresh = false) => {
    if (activeAdminId.current !== viewerId) return;
    try {
      // Aakhri copy turant dikhao; profile pehle se verify hai aur
      // asli rok server RLS hai, isliye fetch se pehle alag identity
      // roundtrip nahi lagta.
      const cached = peekScreenCache<StudentLocation[]>(viewerId, 'admin-locations');
      if (cached) {
        setStudentLocations(cached);
        setIsLoading(false);
      } else if (!refresh) {
        setIsLoading(true);
      }
      const { data, error } = await supabase
        .from('student_locations')
        .select('id, student_reg, student_name, latitude, longitude, address, shared_at, is_emergency, status')
        .eq('status', 'active')
        .order('shared_at', { ascending: false })
        .limit(100);
      if (activeAdminId.current !== viewerId) return;
      if (error) {
        if (!cached) {
          setStudentLocations([]);
          Alert.alert('Location unavailable', 'Unable to load locations. Check your connection or admin permissions.');
        }
      } else {
        const rows = (data ?? [])
          .map(normalizeStudentLocation)
          .filter((row): row is StudentLocation => row?.status === 'active');
        setStudentLocations(rows);
        saveScreenCache(viewerId, 'admin-locations', rows);
      }
    } catch {
      if (activeAdminId.current === viewerId &&
          !peekScreenCache(viewerId, 'admin-locations')) {
        setStudentLocations([]);
        Alert.alert('Location unavailable', 'Unable to load locations. Please try again.');
      }
    } finally {
      if (activeAdminId.current === viewerId) {
        setIsLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    activeAdminId.current = adminId;
    inactiveRequests.current.clear();
    setStudentLocations([]);
    if (!adminId) {
      setIsLoading(false);
      setRefreshing(false);
      return;
    }

    let active = true;
    void fetchStudentLocations(adminId);
    const applyLocation = (rawRow: unknown) => {
      const row = normalizeStudentLocation(rawRow);
      if (!active || activeAdminId.current !== adminId || !row) return;
      setStudentLocations((previous) => {
        const otherLocations = previous.filter((item) => item.id !== row.id);
        const next = row.status === 'active' ? [row, ...otherLocations] : otherLocations;
        saveScreenCache(adminId, 'admin-locations', next);
        return next;
      });
    };
    const channel = supabase
      .channel(uniqueChannelName('student_locations_admin_' + adminId))
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'student_locations' },
        (payload) => applyLocation(payload.new))
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'student_locations' },
        (payload) => applyLocation(payload.new))
      .subscribe();

    return () => {
      active = false;
      if (activeAdminId.current === adminId) activeAdminId.current = null;
      void supabase.removeChannel(channel);
    };
  }, [adminId]);

  const onRefresh = () => {
    if (!adminId || activeAdminId.current !== adminId || refreshing) return;
    setRefreshing(true);
    void fetchStudentLocations(adminId, true);
  };

  const openInMaps = (latitude: number, longitude: number, name: string) => {
    if (!isValidLocationCoordinates(latitude, longitude)) {
      Alert.alert('Invalid location', 'This location does not have valid coordinates.');
      return;
    }
    Alert.alert('Open Location', `Open ${name}'s location in maps?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open Maps',
        onPress: () => {
          const query = encodeURIComponent(`${latitude},${longitude}`);
          void openExternalUrl(`https://www.google.com/maps/search/?api=1&query=${query}`)
            .then((opened) => {
              if (!opened) Alert.alert('Maps unavailable', 'Could not open the maps app. Please try again.');
            });
        },
      },
    ]);
  };

  const markAsInactive = async (locationId: string) => {
    if (!adminId || activeAdminId.current !== adminId ||
        inactiveRequests.current.has(locationId)) return;
    inactiveRequests.current.add(locationId);
    setInactiveInFlightIds(previous => new Set(previous).add(locationId));
    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (activeAdminId.current !== adminId) return;
      if (authError || identity.user?.id !== adminId) {
        Alert.alert('Access denied', 'Your admin session has changed. Please sign in again.');
        return;
      }
      const { data, error } = await supabase
        .from('student_locations')
        .update({ status: 'inactive' })
        .eq('id', locationId)
        .eq('status', 'active')
        .select('id, status')
        .maybeSingle();

      if (activeAdminId.current !== adminId) return;
      if (error || !isConfirmedLocationDeactivation(data, locationId)) {
        Alert.alert('Update failed', 'Location could not be marked inactive. Refresh and try again.');
        return;
      }
      setStudentLocations((previous) => {
        const next = previous.filter((row) => row.id !== locationId);
        saveScreenCache(adminId, 'admin-locations', next);
        return next;
      });
      Alert.alert('Success', 'Location marked as inactive.');
    } catch {
      if (activeAdminId.current === adminId) {
        Alert.alert('Update failed', 'Unable to update location status. Please try again.');
      }
    } finally {
      inactiveRequests.current.delete(locationId);
      setInactiveInFlightIds(previous => {
        const next = new Set(previous);
        next.delete(locationId);
        return next;
      });
    }
  };

  if (!adminId) {
    return (
      <View style={{ flex: 1, backgroundColor: '#EFE6FA', padding: 24, justifyContent: 'center' }}>
        <Text style={{ color: '#35215E', textAlign: 'center', fontSize: 16 }}>
          {session?.user.id && profileLoading ? 'Checking admin access...' : 'Admin access required.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#EFE6FA', padding: 24 }}>
      <View style={{ marginTop: BACK_TOP_MARGIN }} />

      {/* Header */}
      <View style={{ backgroundColor: '#8A72D6', padding: 16, borderRadius: 8, marginBottom: 20, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Text style={{ color: 'white', fontSize: 24, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
          📍 Student Locations
        </Text>
        <Text style={{ color: 'white', fontSize: 14, textAlign: 'center', marginTop: 4 }}>
          Live location sharing from students
        </Text>
      </View>

      {/* Location Count */}
      <View style={{ backgroundColor: '#FFFFFF', padding: 12, borderRadius: 8, marginBottom: 16, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Text style={{ color: '#8A72D6', fontSize: 16, fontWeight: 'bold', textAlign: 'center' }}>
          Active Locations: {studentLocations.length}
        </Text>
      </View>

      {/* Student Locations List */}
      <ScrollView
        style={{ flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' }}
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} progressBackgroundColor="#FFFFFF" />
        }
      >
        {isLoading ? (
          <View style={{ backgroundColor: '#FFFFFF', padding: 20, borderRadius: 8, alignItems: 'center' }}>
            <Text style={{ fontSize: 16, color: '#5F4B8B' }}>Loading student locations...</Text>
          </View>
        ) : studentLocations.length > 0 ? (
          studentLocations.map((location, index) => (
            <View key={`location-${location.id}-${index}`} style={{
              backgroundColor: '#FFFFFF',
              padding: 16,
              borderRadius: 12,
              marginBottom: 12,
              borderLeftWidth: 4,
              borderLeftColor: location.is_emergency ? '#A589E8' : '#8A72D6',
              elevation: 2,
              shadowColor: '#C3A6E8',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.1,
              shadowRadius: 4,
            }}>
              {/* Header */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#8A72D6', marginBottom: 4 }} numberOfLines={1}>
                    {location.student_name}
                  </Text>
                  <Text style={{ fontSize: 14, color: '#5F4B8B' }} numberOfLines={1}>
                    ID: {location.student_reg}
                  </Text>
                </View>
                {location.is_emergency && (
                  <View style={{ backgroundColor: '#A589E8', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, marginLeft: 8 }}>
                    <Text style={{ color: 'white', fontSize: 12, fontWeight: 'bold' }} numberOfLines={1}>EMERGENCY</Text>
                  </View>
                )}
              </View>

              {/* Location Details */}
              <View style={{ backgroundColor: '#FBF8FE', padding: 12, borderRadius: 8, marginBottom: 12 }}>
                <Text style={{ fontSize: 14, color: '#5F4B8B', marginBottom: 4 }}>COORDINATES</Text>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#35215E', marginBottom: 8 }} numberOfLines={1} adjustsFontSizeToFit>
                  {isValidLocationCoordinates(location.latitude, location.longitude)
                    ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
                    : 'Unavailable'}
                </Text>

                {location.address && (
                  <>
                    <Text style={{ fontSize: 14, color: '#5F4B8B', marginBottom: 4 }}>ADDRESS</Text>
                    <Text style={{ fontSize: 14, color: '#35215E', marginBottom: 8 }}>
                      {location.address}
                    </Text>
                  </>
                )}

                <Text style={{ fontSize: 14, color: '#5F4B8B', marginBottom: 4 }}>SHARED AT</Text>
                <Text style={{ fontSize: 14, color: '#35215E' }}>
                  {formatDateTime(location.shared_at)}
                </Text>
              </View>

              {/* Action Buttons */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <TouchableOpacity
                  style={{
                    backgroundColor: '#7FB894',
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 8,
                    flex: 1,
                    minWidth: 140,
                    minHeight: 44,
                    justifyContent: 'center'
                  }}
                  onPress={() => openInMaps(location.latitude, location.longitude, location.student_name)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${location.student_name}'s location in maps`}
                >
                  <Text style={{ color: 'white', fontSize: 14, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1}>
                    🗺️ Open Maps
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{
                    backgroundColor: '#C94F6D',
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 8,
                    flex: 1,
                    minWidth: 140,
                    minHeight: 44,
                    justifyContent: 'center',
                    opacity: inactiveInFlightIds.has(location.id) ? 0.6 : 1
                  }}
                  onPress={() => markAsInactive(location.id)}
                  disabled={inactiveInFlightIds.has(location.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${location.student_name}'s location inactive`}
                  accessibilityState={{ disabled: inactiveInFlightIds.has(location.id), busy: inactiveInFlightIds.has(location.id) }}
                >
                  <Text style={{ color: 'white', fontSize: 14, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={1}>
                    {inactiveInFlightIds.has(location.id) ? 'Marking...' : '❌ Mark Inactive'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        ) : (
          <View style={{ backgroundColor: '#FFFFFF', padding: 20, borderRadius: 8, alignItems: 'center' }}>
            <Text style={{ fontSize: 18, color: '#8A72D6', fontWeight: 'bold', marginBottom: 8 }}>
              📍 No Active Locations
            </Text>
            <Text style={{ fontSize: 14, color: '#5F4B8B', textAlign: 'center' }}>
              Student locations will appear here when they share their location from the student app.
            </Text>
          </View>
        )}
      </ScrollView>
      <PanelTabBar panel="admin" active="sos" />
    </View>
  );
}
