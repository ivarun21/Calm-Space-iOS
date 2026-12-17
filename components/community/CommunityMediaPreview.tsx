import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { CommunityVideoPlayer } from '@/components/community/CommunityVideoPlayer';
import {
  formatMediaSize,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';

/**
 * Actual photo/video preview inside the community composer (every
 * role), instead of only the file name. Yellowish + purple, forced
 * light like the rest of the app.
 */
export const CommunityMediaPreview: React.FC<{
  media: CommunityMediaSelection;
  onRemove: () => void;
  disabled?: boolean;
}> = ({ media, onRemove, disabled }) => {
  const size = formatMediaSize(media.fileSize);
  return (
    <View style={styles.wrap}>
      {media.type === 'image' ? (
        <Image
          source={{ uri: media.uri }}
          style={styles.image}
          resizeMode="cover"
          accessibilityLabel="Selected photo preview"
        />
      ) : (
        <CommunityVideoPlayer uri={media.uri} style={styles.video} />
      )}
      <View style={styles.row}>
        <Ionicons
          name={media.type === 'image' ? 'image-outline' : 'videocam-outline'}
          size={18}
          color={Colors.primary}
        />
        <Text style={styles.label} numberOfLines={1}>
          {media.type === 'image' ? 'Photo ready' : 'Video ready'}
          {size ? ` • ${size}` : ''}
        </Text>
        <TouchableOpacity
          style={styles.removeBtn}
          onPress={onRemove}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Remove selected media"
          accessibilityState={{ disabled: Boolean(disabled) }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="close" size={20} color={Colors.error} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 16,
    padding: 10,
    backgroundColor: Colors.sunGlowSoft,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    borderRadius: 14,
  },
  image: { width: '100%', height: 190, borderRadius: 10, backgroundColor: Colors.background },
  video: { height: 190, borderRadius: 10 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 8, minHeight: 44 },
  label: { flex: 1, marginLeft: 6, color: Colors.text, fontSize: 14, fontWeight: '600' },
  removeBtn: {
    minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: 22, backgroundColor: Colors.surface,
  },
});
