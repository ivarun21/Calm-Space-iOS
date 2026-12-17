import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Toast from 'react-native-toast-message';
import { Colors } from '@/constants/Colors';
import {
  useDeleteNotification,
  useNotificationsByExpertId,
  useUpdateNotification,
} from '@/api/Notifications';
import type { Notification } from '@/types/Notification';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateAnnouncement } from '@/lib/validation';

/** All announcements: any expert/admin may edit or delete any of them.
 * Every change is recorded in the admin activity log. */
export function AnnouncementManager({ expertId, inSheet = false }: { expertId?: string | null; inSheet?: boolean }) {
  const { data = [], isLoading, isError } = useNotificationsByExpertId(expertId);
  const { mutateAsync: updateNotification, isPending: updating } = useUpdateNotification();
  const { mutateAsync: deleteNotification, isPending: deleting } = useDeleteNotification();
  const [editing, setEditing] = useState<Notification | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? data : data.slice(0, 5);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const busy = updating || deleting;

  if (!expertId) return null;

  const startEdit = (item: Notification) => {
    setEditing(item);
    setTitle(item.title);
    setMessage(item.message);
  };

  const saveEdit = async () => {
    if (!editing || busy) return;
    const checked = validateAnnouncement(title, message);
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    try {
      await updateNotification({
        id: editing.id,
        title: checked.title,
        message: checked.message,
        receiver_type: editing.receiver_type,
        priority: editing.priority,
        sender_id: editing.sender_id,
        sender_type: editing.sender_type,
      });
      setEditing(null);
      Toast.show({ type: 'success', text1: 'Announcement updated' });
    } catch {
      Toast.show({ type: 'error', text1: 'Could not update announcement' });
    }
  };

  const confirmDelete = (item: Notification) => {
    Alert.alert('Delete announcement', `Delete "${item.title}"? Students will no longer see it.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteNotification(item.id);
              if (editing?.id === item.id) setEditing(null);
              Toast.show({ type: 'success', text1: 'Announcement deleted' });
            } catch {
              Toast.show({ type: 'error', text1: 'Could not delete announcement' });
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, inSheet && styles.containerInSheet]}>
      <Text style={styles.heading}>Announcements</Text>
      {isLoading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading announcements" />
      ) : isError || data.length === 0 ? (
        <Text style={styles.empty}>No recent announcements.</Text>
      ) : shown.map((item) => (
        <View key={item.id} style={styles.card}>
          {editing?.id === item.id ? (
            <>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                maxLength={FIELD_LIMITS.announcementTitle}
                editable={!busy}
                accessibilityLabel="Edit announcement title"
                placeholder="Title"
                placeholderTextColor={Colors.textSecondary}
              />
              <TextInput
                style={[styles.input, styles.messageInput]}
                value={message}
                onChangeText={setMessage}
                maxLength={FIELD_LIMITS.announcementMessage}
                editable={!busy}
                multiline
                accessibilityLabel="Edit announcement message"
                placeholder="Message"
                placeholderTextColor={Colors.textSecondary}
              />
              <View style={styles.row}>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton]}
                  onPress={() => { void saveEdit(); }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Save announcement changes"
                  accessibilityState={{ disabled: busy, busy }}
                >
                  {updating
                    ? <ActivityIndicator color="#fff" accessibilityLabel="Saving announcement" />
                    : <Text style={styles.saveText}>Save</Text>}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => setEditing(null)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel editing announcement"
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
              <Text style={styles.message}>{item.message}</Text>
              <Text style={styles.meta}>
                {item.sender_name ? `${item.sender_name} • ` : ''}{item.receiver_type} • {new Date(item.created_at).toLocaleDateString()}
              </Text>
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => startEdit(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit announcement ${item.title}`}
                >
                  <Text style={styles.editText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => confirmDelete(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete announcement ${item.title}`}
                >
                  <Text style={styles.deleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      ))}
      {data.length > 5 && (
        <TouchableOpacity
          style={styles.button}
          onPress={() => setShowAll((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={showAll ? 'Show fewer announcements' : 'Show all announcements'}
        >
          <Text style={styles.editText}>{showAll ? 'Show less' : `Show all (${data.length})`}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.backgroundLight, padding: 15, borderRadius: 15, marginBottom: 20 },
  containerInSheet: { marginBottom: 0, backgroundColor: 'transparent', padding: 0 },
  heading: { fontSize: 16, fontWeight: 'bold', color: Colors.primary, marginBottom: 10 },
  empty: { color: Colors.textSecondary },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 12, marginBottom: 10 },
  title: { fontWeight: 'bold', color: Colors.text },
  message: { color: Colors.textSecondary, marginTop: 2 },
  meta: { color: Colors.textLight, fontSize: 12, marginTop: 4 },
  input: { color: Colors.text, backgroundColor: '#fff', borderRadius: 10, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: Colors.border, minHeight: 48, fontSize: 16 },
  messageInput: { minHeight: 80, maxHeight: 180, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 10, marginTop: 10 },
  button: { minHeight: 44, minWidth: 88, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eee' },
  saveButton: { backgroundColor: Colors.primary },
  saveText: { color: '#fff', fontWeight: 'bold' },
  cancelText: { color: Colors.text, fontWeight: 'bold' },
  editText: { color: Colors.primary, fontWeight: 'bold' },
  deleteText: { color: '#BC3232', fontWeight: 'bold' },
});
