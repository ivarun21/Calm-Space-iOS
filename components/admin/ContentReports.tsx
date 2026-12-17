import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { Alert } from '@/lib/appAlert';

interface ReportRow {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  created_at: string;
}

const NEXT_STATUS: Record<string, string[]> = {
  pending: ['reviewed', 'actioned', 'dismissed'],
  reviewed: ['actioned', 'dismissed'],
  actioned: [],
  dismissed: [],
};

/** Admin review of user reports (content_reports table). */
export function ContentReports() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    const cached = accountId
      ? peekScreenCache<{ rows: ReportRow[]; names: Record<string, string> }>(
          accountId, 'admin-reports') : null;
    if (cached) {
      setRows(cached.rows);
      setNames(cached.names);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const { data, error } = await supabase
        .from('content_reports')
        .select('id, reporter_id, reported_user_id, target_type, target_id, reason, status, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const reports = (data ?? []) as ReportRow[];
      setRows(reports);
      setLoading(false);
      const ids = [...new Set(reports.flatMap((r) =>
        [r.reporter_id, r.reported_user_id].filter(Boolean) as string[]))];
      let nextNames: Record<string, string> = {};
      if (ids.length) {
        const { data: profiles } = await fetchPublicProfilesByIds(ids);
        nextNames = Object.fromEntries(
          profiles.map((p) => [p.id, p.name ?? 'User']));
        setNames(nextNames);
      }
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports',
          { rows: reports, names: nextNames });
      }
    } catch {
      // Table/policy not live yet: show empty, never a raw error.
      if (!cached) {
        setUnavailable(true);
        setRows([]);
      }
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const setStatus = async (row: ReportRow, status: string) => {
    const previousStatus = row.status;
    // UI turant badlo; server mana kare to wapas purana + saaf
    // sandesh. Pehle fail chup-chaap hota tha, admin ko lagta tha
    // button kaam hi nahi karta.
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status } : r)));
    const { data, error } = await supabase
      .from('content_reports')
      .update({ status })
      .eq('id', row.id)
      .select('id, status')
      .maybeSingle();
    if (!error && data?.status === status) {
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports', {
          rows: rows.map((r) => (r.id === row.id ? { ...r, status } : r)),
          names,
        });
      }
      return;
    }
    setRows((prev) => prev.map((r) =>
      (r.id === row.id ? { ...r, status: previousStatus } : r)));
    Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>User Reports</Text>
      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading reports" />
      ) : rows.length === 0 ? (
        <Text style={styles.note}>
          {unavailable ? 'No reports to review right now.' : 'No reports yet.'}
        </Text>
      ) : rows.map((row) => (
        <View key={row.id} style={styles.card}>
          <Text style={styles.title}>
            {row.target_type} report — {row.reason}
          </Text>
          <Text style={styles.note}>
            Reported by {names[row.reporter_id] ?? 'User'}
            {row.reported_user_id
              ? ` about ${names[row.reported_user_id] ?? 'User'}` : ''}
            {' • '}{formatDateTime(row.created_at)}
          </Text>
          <Text style={styles.status}>Status: {row.status}</Text>
          <View style={styles.actions}>
            {(NEXT_STATUS[row.status] ?? []).map((status) => (
              <TouchableOpacity
                key={status}
                style={styles.button}
                onPress={() => { void setStatus(row, status); }}
                accessibilityRole="button"
                accessibilityLabel={`Mark report ${status}`}
              >
                <Text style={styles.buttonText}>{status}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 16 },
  heading: { fontSize: 18, fontWeight: '700', color: Colors.text, marginBottom: 8 },
  note: { fontSize: 14, color: Colors.textSecondary },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#E2D5F0',
  },
  title: { fontSize: 15, fontWeight: '700', color: Colors.text, textTransform: 'capitalize' },
  status: { fontSize: 14, color: Colors.primary, marginTop: 6, textTransform: 'capitalize' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  button: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 16,
    borderRadius: 20, backgroundColor: '#EFE6FA',
  },
  buttonText: { color: '#5C389E', fontWeight: '600', textTransform: 'capitalize' },
});
