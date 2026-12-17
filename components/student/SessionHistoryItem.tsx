import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';

interface SessionHistoryItemProps {
  session: any;
  onDelete: (id: string) => void;
  deleting?: boolean;
}

export const SessionHistoryItem: React.FC<SessionHistoryItemProps> = ({ session, onDelete, deleting }) => {
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return Colors.success;
      case 'pending': return Colors.warning;
      default: return Colors.error;
    }
  };

  const parsedDate = session.session_date ? new Date(session.session_date) : null;
  const dateLabel = parsedDate && !Number.isNaN(parsedDate.getTime())
    ? parsedDate.toLocaleDateString()
    : 'Unknown date';

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
          <Text style={styles.expertName} numberOfLines={2}>{session.expert_name || 'Unknown Expert'}</Text>
          <Text style={styles.type} numberOfLines={2}>
            {session.session_type === 'peer_listener' ? '👥 Peer Listener Session' : '🩺 Expert Consultation'}
          </Text>
          <Text style={styles.detail}>Date: {dateLabel}</Text>
          <Text style={styles.detail} numberOfLines={2}>Time: {session.session_time || 'Unknown time'}</Text>
          <Text style={[styles.status, { color: getStatusColor(session.status) }]}>
            Status: {String(session.status || 'unknown').toUpperCase()}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.deleteBtn, deleting && styles.deleteBtnDisabled]}
          onPress={() => onDelete(session.id)}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel={`Delete session with ${session.expert_name || 'unknown expert'} on ${dateLabel}`}
          accessibilityState={{ disabled: Boolean(deleting), busy: Boolean(deleting) }}
        >
          <Text style={styles.deleteText}>{deleting ? 'Deleting...' : 'Delete'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundLight,
    borderRadius: 15,
    padding: 15,
    marginBottom: 10,
    elevation: 2,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  expertName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 4,
  },
  type: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  detail: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  status: {
    fontSize: 12,
    fontWeight: 'bold',
    marginTop: 4,
  },
  deleteBtn: {
    backgroundColor: Colors.error,
    borderRadius: 20,
    minHeight: 44,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  deleteBtnDisabled: { opacity: 0.55 },
  deleteText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: 'bold',
  },
});
