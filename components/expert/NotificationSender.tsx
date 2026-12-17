import React, { useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import Toast from 'react-native-toast-message';
import type { Notification } from '@/types/Notification';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateAnnouncement } from '@/lib/validation';

export type AnnouncementForm = Pick<Notification, 'title' | 'message' | 'receiver_type' | 'priority'>;

const emptyForm: AnnouncementForm = { title: '', message: '', receiver_type: 'ALL', priority: 'MEDIUM' };

interface NotificationSenderProps {
  onSend: (data: AnnouncementForm) => Promise<boolean>;
  isSending: boolean;
}

export const NotificationSender = ({ onSend, isSending }: NotificationSenderProps) => {
  const [form, setForm] = useState<AnnouncementForm>(emptyForm);
  const submitting = useRef(false);
  const messageInputRef = useRef<TextInput>(null);

  const handleSend = async () => {
    if (isSending || submitting.current) return;
    const checked = validateAnnouncement(form.title, form.message);
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    submitting.current = true;
    try {
      const saved = await onSend({ ...form, title: checked.title, message: checked.message });
      // Keep the original text for retry whenever saving fails.
      if (saved) setForm(emptyForm);
    } catch {
      Toast.show({ type: 'error', text1: 'Could not save announcement' });
    } finally {
      submitting.current = false;
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label} numberOfLines={2}>Send Announcement</Text>
      <TextInput
        style={styles.input}
        placeholder="Title"
        placeholderTextColor={Colors.textSecondary}
        value={form.title}
        onChangeText={t => setForm({...form, title: t})}
        maxLength={FIELD_LIMITS.announcementTitle}
        editable={!isSending}
        accessibilityLabel="Announcement title"
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => messageInputRef.current?.focus()}
      />
      <TextInput
        ref={messageInputRef}
        style={[styles.input, styles.messageInput]}
        placeholder="Message"
        placeholderTextColor={Colors.textSecondary}
        value={form.message}
        onChangeText={m => setForm({...form, message: m})}
        maxLength={FIELD_LIMITS.announcementMessage}
        editable={!isSending}
        multiline
        accessibilityLabel="Announcement message"
      />

      <View style={styles.row}>
        <TouchableOpacity
          style={styles.chip}
          disabled={isSending}
          accessibilityRole="button"
          accessibilityLabel={`Recipient: ${form.receiver_type}. Tap to change`}
          accessibilityState={{ disabled: isSending }}
          onPress={() => {
          Alert.alert('Recipient', 'Choose audience', [
            { text: 'All', onPress: () => setForm({...form, receiver_type: 'ALL'}) },
            { text: 'Students', onPress: () => setForm({...form, receiver_type: 'STUDENTS'}) },
            { text: 'Experts', onPress: () => setForm({...form, receiver_type: 'EXPERTS'}) },
            { text: 'Peer Listeners', onPress: () => setForm({...form, receiver_type: 'PEERS'}) },
          ]);
        }}>
          <Text numberOfLines={1}>{form.receiver_type}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.sendButton}
          onPress={() => { void handleSend(); }}
          disabled={isSending}
          accessibilityRole="button"
          accessibilityLabel="Send announcement"
          accessibilityState={{ disabled: isSending, busy: isSending }}
        >
          {isSending ? <ActivityIndicator color="#fff" accessibilityLabel="Sending announcement" /> : <Text style={styles.sendText}>Send</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.backgroundLight, padding: 15, borderRadius: 15, marginBottom: 20 },
  label: { fontSize: 16, fontWeight: 'bold', marginBottom: 10 },
  input: { backgroundColor: '#fff', borderRadius: 10, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: Colors.border, minHeight: 48, fontSize: 16 },
  messageInput: { minHeight: 80, maxHeight: 180, textAlignVertical: 'top' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: 'center', flexShrink: 1, backgroundColor: '#EDE6FA', borderRadius: 10 },
  sendButton: { backgroundColor: Colors.primary, paddingHorizontal: 20, paddingVertical: 10, minHeight: 44, minWidth: 88, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: 10 },
  sendText: { color: '#fff', fontWeight: 'bold' }
});
