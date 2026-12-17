import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

/**
 * Inline player for community video posts (expo-video is already a
 * dependency + config plugin). Paused until the user taps play;
 * native controls handle play/pause/fullscreen.
 */
export const CommunityVideoPlayer: React.FC<{
  uri: string;
  style?: ViewStyle;
}> = ({ uri, style }) => {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });
  return (
    <View style={[styles.container, style]}>
      <VideoView
        player={player}
        style={styles.video}
        nativeControls
        contentFit="contain"
        accessibilityLabel="Post video"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 200,
    backgroundColor: '#000',
    borderRadius: 10,
    overflow: 'hidden',
  },
  video: {
    flex: 1,
  },
});
