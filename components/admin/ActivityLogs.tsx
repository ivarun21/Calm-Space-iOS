import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { activityLabel } from '@/lib/integrity';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';

const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');

interface ActivityRow {
  id: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

/**
 * Admin activity log: who did what (announcement edit/delete, booking
 * decisions, role changes, sign-ins, reports, blocks, account
 * deletion). Rows live in the database and are deleted after 30 days
 * — opening this page runs the retention purge first.
 */
export function ActivityLogs() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    const cached = accountId
      ? peekScreenCache<ActivityRow[]>(accountId, 'admin-logs') : null;
    if (cached) {
      setRows(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setFailed(false);
    try {
      // One-month retention is enforced by the database trigger/cron;
      // the client does not call the purge RPC.
      const { data, error } = await supabase
        .from('audit_log')
        .select('id, actor_name, actor_role, action, target_type, details, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const next = (data ?? []) as ActivityRow[];
      setRows(next);
      if (accountId) saveScreenCache(accountId, 'admin-logs', next);
    } catch {
      if (!cached) setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const q = query.trim().toLowerCase();
  const shown = q
    ? rows.filter((row) =>
        [row.actor_name, row.actor_role, activityLabel(row.action), row.action]
          .some((value) => (value ?? '').toLowerCase().includes(q)))
    : rows;

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Activity Logs</Text>
      <Text style={styles.note}>
        Every important activity is recorded here and deleted after one month.
      </Text>
      <TextInput
        value={query}
        onChangeText={(text) => setQuery(stripSearchControlChars(text))}
        placeholder="Search name, role or activity..."
        placeholderTextColor={Colors.textSecondary}
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search activity logs"
      />
      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading activity logs" />
      ) : failed ? (
        <View>
          <Text style={styles.empty}>Logs could not be loaded.</Text>
          <TouchableOpacity
            style={styles.retry}
            onPress={() => { void load(); }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading activity logs"
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : shown.length === 0 ? (
        <Text style={styles.empty}>{q ? 'No activity matches your search.' : 'No activity recorded yet.'}</Text>
      ) : shown.map((row) => (
        <View key={row.id} style={styles.card}>
          <Text style={styles.action}>{activityLabel(row.action)}</Text>
          <Text style={styles.meta}>
            {row.actor_name ?? 'Unknown user'}
            {row.actor_role ? ` (${row.actor_role})` : ''}
            {' • '}
            {new Date(row.created_at).toLocaleString()}
          </Text>
          {typeof row.details?.title === 'string' && row.details.title ? (
            <Text style={styles.detail} numberOfLines={2}>“{row.details.title}”</Text>
          ) : null}
          {typeof row.details?.to === 'string' && row.details.to ? (
            <Text style={styles.detail}>Changed to {row.details.to}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.backgroundLight, padding: 15, borderRadius: 15, marginBottom: 20 },
  heading: { fontSize: 16, fontWeight: 'bold', color: Colors.primary, marginBottom: 4 },
  note: { color: Colors.textSecondary, fontSize: 13, marginBottom: 10 },
  search: {
    backgroundColor: '#fff', color: Colors.text, borderRadius: 12, padding: 12,
    minHeight: 48, fontSize: 16, borderWidth: 1, borderColor: Colors.border, marginBottom: 12,
  },
  empty: { color: Colors.textSecondary, textAlign: 'center', paddingVertical: 12 },
  retry: {
    minHeight: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.primary, borderRadius: 10, marginTop: 8,
  },
  retryText: { color: '#fff', fontWeight: 'bold' },
  card: {
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1,
    borderColor: Colors.border, padding: 12, marginBottom: 10,
  },
  action: { fontWeight: 'bold', color: Colors.text },
  meta: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  detail: { color: Colors.textSecondary, marginTop: 2 },
});
