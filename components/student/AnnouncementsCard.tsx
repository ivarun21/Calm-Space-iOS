// Announcements from experts/admins, shown on the student home screen.
import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useAnnouncements } from '@/api/Notifications';

export function AnnouncementsCard({ profileType }: { profileType?: string | null }) {
  const { data = [], isLoading, isError, refetch } = useAnnouncements(profileType);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data : data.slice(0, 3);

  return (
    <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: Colors.white, borderRadius: 20, borderWidth: 1, borderColor: Colors.border, borderLeftWidth: 4, borderLeftColor: Colors.brandPink, padding: 16, marginTop: 8, marginBottom: 16 }}>
      <Text style={{ fontSize: 16, fontWeight: 'bold', color: Colors.primary, marginBottom: 8 }}>📣 Announcements</Text>
      {isLoading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading announcements" />
      ) : isError || data.length === 0 ? (
        // Missing table/policy or simply nothing posted: same calm
        // message either way, never a scary error for the student.
        <View>
          <Text style={{ color: Colors.textSecondary }}>No recent announcements.</Text>
          {isError && (
            <TouchableOpacity onPress={() => { void refetch(); }} accessibilityRole="button" accessibilityLabel="Retry loading announcements" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <>
          {shown.map((item) => (
            <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: Colors.border, paddingVertical: 10 }}>
              <Text style={{ fontWeight: 'bold', color: Colors.text }} numberOfLines={2}>{item.title}</Text>
              <Text style={{ color: Colors.textSecondary, marginTop: 2 }}>{item.message}</Text>
              <Text style={{ color: Colors.textLight, fontSize: 12, marginTop: 4 }}>
                {item.sender_name} • {new Date(item.created_at).toLocaleDateString()}
              </Text>
            </View>
          ))}
          {data.length > 3 && (
            <TouchableOpacity onPress={() => setExpanded((v) => !v)} accessibilityRole="button" accessibilityLabel={expanded ? 'Show fewer announcements' : 'Show all announcements'} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>{expanded ? 'Show less' : `Show all (${data.length})`}</Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </View>
  );
}
