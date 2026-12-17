import React from 'react';
import {
  ActivityIndicator, Image, Modal, Pressable, ScrollView,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import {
  authorDetailRows, authorRoleLabel, type AuthorDetails,
} from '@/lib/expertCommunityAuthor';

/**
 * Expert community author popup: full details A to Z, X closes it.
 * Only used in the expert panel.
 */
export function AuthorProfilePopup({
  visible,
  fallbackName,
  fallbackType,
  fallbackPic,
  details,
  loading,
  onClose,
  onMessage,
  blocked,
  onToggleBlock,
}: {
  visible: boolean;
  fallbackName: string;
  fallbackType: string;
  fallbackPic: number;
  details: AuthorDetails | null;
  loading: boolean;
  onClose: () => void;
  onMessage: () => void;
  /** Admin panel: block/unblock isi popup se. Expert mein nahi dikhta. */
  blocked?: boolean;
  onToggleBlock?: () => void;
}) {
  const rows = authorDetailRows(details);
  const pic = details?.profile_picture_index ?? fallbackPic;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={styles.overlay}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close profile details"
      >
        <Pressable style={styles.card} onPress={() => {}}>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={Colors.primary} />
          </TouchableOpacity>

          <Image
            source={profilePics[pic ?? 0] ?? profilePics[0]}
            style={styles.avatar}
            accessible={false}
          />
          <Text style={styles.name} numberOfLines={2}>
            {details?.name || fallbackName || 'User'}
          </Text>
          <Text style={styles.role}>
            {authorRoleLabel(details?.type || fallbackType)}
          </Text>

          <ScrollView style={styles.rows} showsVerticalScrollIndicator={false}>
            {loading ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading details" />
                <Text style={styles.loadingText}>Loading details...</Text>
              </View>
            ) : rows.length > 0 ? (
              rows.map(row => (
                <View key={row.label} style={styles.row}>
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  <Text style={styles.rowValue} selectable>{row.value}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.loadingText}>Details are not available right now.</Text>
            )}
          </ScrollView>

          {onToggleBlock && (
            <TouchableOpacity
              style={styles.blockBtn}
              onPress={onToggleBlock}
              accessibilityRole="button"
              accessibilityLabel={blocked ? 'Unblock this user' : 'Block this user'}
            >
              <Ionicons name={blocked ? 'checkmark-circle-outline' : 'ban-outline'} size={18} color="#C94F6D" />
              <Text style={styles.blockText}>{blocked ? 'Unblock User' : 'Block User'}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.messageBtn}
            onPress={onMessage}
            accessibilityRole="button"
            accessibilityLabel="Message this user"
          >
            <Ionicons name="chatbubble-outline" size={18} color={Colors.white} />
            <Text style={styles.messageText}>Message</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1, backgroundColor: 'rgba(46,27,61,0.45)',
    alignItems: 'center', justifyContent: 'center', padding: 20,
  },
  card: {
    backgroundColor: Colors.white, borderRadius: 24, padding: 20,
    width: '100%', maxWidth: 440, maxHeight: '88%', alignItems: 'center',
  },
  closeBtn: {
    position: 'absolute', top: 8, right: 8, width: 44, height: 44,
    alignItems: 'center', justifyContent: 'center', zIndex: 1,
  },
  avatar: {
    width: 76, height: 76, borderRadius: 38, marginTop: 8,
    borderWidth: 2, borderColor: Colors.primary,
  },
  name: {
    fontSize: 20, fontWeight: 'bold', color: Colors.text,
    marginTop: 10, textAlign: 'center', paddingHorizontal: 32,
  },
  role: { fontSize: 14, color: Colors.primary, fontWeight: '600', marginTop: 2 },
  rows: { alignSelf: 'stretch', marginTop: 14 },
  row: {
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  rowLabel: { fontSize: 12, color: Colors.textSecondary, fontWeight: '600' },
  rowValue: { fontSize: 15, color: Colors.text, marginTop: 2 },
  loadingWrap: { alignItems: 'center', paddingVertical: 16, gap: 8 },
  loadingText: { color: Colors.textSecondary, fontSize: 14, textAlign: 'center', paddingVertical: 12 },
  blockBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48,
    paddingHorizontal: 28, borderRadius: 999, backgroundColor: Colors.white,
    borderWidth: 1, borderColor: '#C94F6D', marginTop: 16,
  },
  blockText: { color: '#C94F6D', fontSize: 16, fontWeight: 'bold' },
  messageBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48,
    paddingHorizontal: 28, borderRadius: 999, backgroundColor: Colors.primary,
    marginTop: 16,
  },
  messageText: { color: Colors.white, fontSize: 16, fontWeight: 'bold' },
});
