import { Image, StyleSheet, Text, View, type ImageStyle, type StyleProp } from 'react-native';
import { profilePics } from '@/constants/ProfilePhotos';
import { initialsForName, resolveProfilePictureIndex } from '@/lib/chatAvatar';
import { Colors } from '@/src/theme/colors';

interface Props {
  name: string | null | undefined;
  pictureIndex: unknown;
  size?: number;
  style?: StyleProp<ImageStyle>;
}

// Real DP from the person's saved profile_picture_index; initials
// when they have not saved a photo.
export function ChatAvatar({ name, pictureIndex, size = 44, style }: Props) {
  const index = resolveProfilePictureIndex(pictureIndex, profilePics.length);
  const frame = {
    width: size,
    height: size,
    borderRadius: size / 2,
  };
  if (index !== null) {
    return (
      <Image
        source={profilePics[index]}
        style={[styles.photo, frame, style]}
        accessibilityLabel={name ? `${name} profile photo` : 'Profile photo'}
      />
    );
  }
  return (
    <View
      style={[styles.initials, frame, style]}
      accessibilityLabel={name ? `${name} profile photo` : 'Profile photo'}
    >
      <Text style={[styles.initialsText, { fontSize: Math.max(11, size * 0.36) }]}>
        {initialsForName(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: {
    borderWidth: 2,
    borderColor: Colors.border,
  },
  initials: {
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: Colors.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsText: {
    color: Colors.primaryDeep,
    fontWeight: 'bold',
  },
});
