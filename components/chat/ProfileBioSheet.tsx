// Chat header par tap karne se saamne wale ka chhota profile popup:
// photo, naam, role aur bio. Sirf public cheezein, kuch private nahi.
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { cleanBio, roleLabel } from '@/lib/profileBio';
import { Colors } from '@/constants/Colors';

interface Props {
  visible: boolean;
  name: string | null | undefined;
  type: string | null | undefined;
  bio: string | null | undefined;
  pictureIndex: unknown;
  onClose: () => void;
}

export function ProfileBioSheet({ visible, name, type, bio, pictureIndex, onClose }: Props) {
  const displayName = (name ?? '').trim() || 'Chat';
  const role = roleLabel(type);
  const text = cleanBio(bio);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close profile">
        <Pressable style={styles.card} onPress={() => {}}>
          <ChatAvatar name={displayName} pictureIndex={pictureIndex} size={72} />
          <Text style={styles.name} numberOfLines={2}>{displayName}</Text>
          {!!role && <Text style={styles.role}>{role}</Text>}
          <ScrollView style={styles.bioScroll} showsVerticalScrollIndicator={false}>
            <Text style={styles.bio}>{text || 'No bio'}</Text>
          </ScrollView>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.closeButton}
          >
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(60, 35, 100, 0.35)',
    alignItems: 'center', justifyContent: 'center', padding: 24,
  },
  card: {
    width: '100%', maxWidth: 340, maxHeight: '88%', backgroundColor: Colors.white,
    borderRadius: 24, padding: 24, alignItems: 'center',
  },
  bioScroll: { flexShrink: 1, alignSelf: 'stretch' },
  name: { fontSize: 20, fontWeight: 'bold', color: Colors.text, marginTop: 12, textAlign: 'center' },
  role: { fontSize: 14, color: Colors.primary, fontWeight: '600', marginTop: 4 },
  bio: { fontSize: 15, color: Colors.text, marginTop: 12, textAlign: 'center', lineHeight: 21 },
  closeButton: {
    marginTop: 20, minHeight: 48, minWidth: 120, borderRadius: 16,
    backgroundColor: Colors.buttonPrimary, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 20,
  },
  closeText: { color: Colors.white, fontWeight: 'bold', fontSize: 15 },
});
