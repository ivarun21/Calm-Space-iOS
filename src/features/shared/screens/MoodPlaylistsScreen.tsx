import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Linking, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';

import { logger } from '@/lib/logger';
import { isSafeExternalUrl, openExternalUrl } from '@/lib/externalLinkSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function MoodPlaylists() {
  const router = useRouter();

  const playlists = [
    {
      id: 'happy',
      title: 'Happy Music',
      description: 'Upbeat songs to boost your mood and energy',
      color: '#E2D5F0',
      textColor: '#35215E',
      icon: '😊',
      url: 'https://open.spotify.com/playlist/6JBDXA9ZwgtUkDqUxYXqLG?si=pKA8acIHSgmEqXMiCGkK_Q'
    },
    {
      id: 'calming',
      title: 'Calming Music',
      description: 'Peaceful melodies for relaxation and mindfulness',
      color: '#AA90E2',
      textColor: '#35215E',
      icon: '🧘',
      url: 'https://open.spotify.com/playlist/68FXxPnSiuIvoBPf7PWDPK?si=MH8qZ3fDT6CgDT-bPd390Q'
    },
    {
      id: 'morning',
      title: 'Morning Playlists',
      description: 'Fresh tunes to start your day with positivity',
      color: '#C99536',
      textColor: '#35215E',
      icon: '🌅',
      url: 'https://open.spotify.com/playlist/2nMnQYNZcWdiWtRiij9hq4?si=nCyGyLmOTZios868K5oHJg'
    },
    {
      id: 'sleep',
      title: 'Sleep Music',
      description: 'Soothing sounds for better sleep and dreams',
      color: '#C234C3',
      textColor: '#FBF8FE',
      icon: '😴',
      url: 'https://open.spotify.com/playlist/2K0YlYKMWw9i5114pkJ2B1?si=ylFex2TWSES4kbLCWg1AnA'
    },
    {
      id: 'angry',
      title: 'When I Feel Angry',
      description: 'Music to help process and release anger',
      color: '#BE324E',
      textColor: '#FBF8FE',
      icon: '😤',
      url: 'https://open.spotify.com/playlist/6r2A8KNMlCF1BaRZsvDej5?si=wiGDGOu4QxykjW7vMOnlUQ'
    },
    {
      id: 'stress',
      title: 'Stress Relief Music',
      description: 'Therapeutic sounds to melt away stress',
      color: '#36C936',
      textColor: '#35215E',
      icon: '💆',
      url: 'https://open.spotify.com/playlist/3EXiSSiEH5Zld8N6qH94ez?si=1JQyxsqpQ-q5Tv-KLeCBXQ'
    }
  ];

  const openingRef = useRef(false);
  const { width: windowWidth } = useWindowDimensions();
  // On narrow screens the icon + text + Spotify pill row squeezes the
  // title/description; let the pill wrap under the text instead.
  const isNarrow = windowWidth < 380;

  const openPlaylist = async (playlist: typeof playlists[0]) => {
    if (openingRef.current) return;
    openingRef.current = true;
    try {
      logger.debug('Opening playlist:', { title: playlist.title });

      // Check if the URL can be opened
      const canOpen = isSafeExternalUrl(playlist.url) && await Linking.canOpenURL(playlist.url);

      if (canOpen) {
        await openExternalUrl(playlist.url);
      } else {
        // If direct opening fails, show options
        Alert.alert(
          'Open Playlist',
          `Would you like to open "${playlist.title}" in Spotify?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open in Spotify',
              onPress: async () => {
                try {
                  const opened = await openExternalUrl(playlist.url);
                  if (!opened) throw new Error('Playlist URL blocked');
                } catch {
                  // If still fails, try to install Spotify
                  Alert.alert(
                    'Install Spotify',
                    'Spotify might not be installed. Would you like to install it?',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Install Spotify',
                        onPress: () => { void openExternalUrl('https://play.google.com/store/apps/details?id=com.spotify.music'); }
                      }
                    ]
                  );
                }
              }
            },
            {
              text: 'Open in Browser',
              onPress: () => {
                // Convert Spotify app link to web link
                const webUrl = playlist.url.replace('spotify:', 'https://open.spotify.com/');
                void openExternalUrl(webUrl);
              }
            }
          ]
        );
      }
    } catch (error) {
      logger.error('Error opening playlist:', error);
      Alert.alert('Error', 'Unable to open the playlist. Please try again later.');
    } finally {
      openingRef.current = false;
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
  <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Mood Playlists</Text>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        <Text style={styles.description}>
          Choose a playlist that matches your current mood or what you need right now.
          Each playlist is carefully curated to help you feel better! 🎶
        </Text>

        {/* Playlist Grid */}
        <View style={styles.playlistGrid}>
          {playlists.map((playlist) => (
            <TouchableOpacity
              key={playlist.id}
              style={[styles.playlistCard, isNarrow && styles.playlistCardNarrow, { backgroundColor: playlist.color }]}
              onPress={() => openPlaylist(playlist)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Open ${playlist.title} playlist in Spotify`}
            >
              <View style={[styles.playlistIconContainer, isNarrow && styles.playlistIconContainerNarrow]}>
                <Text style={styles.playlistIcon}>{playlist.icon}</Text>
              </View>

              <View style={styles.playlistContent}>
                <Text style={[styles.playlistTitle, { color: playlist.textColor }]} numberOfLines={2}>{playlist.title}</Text>
                <Text style={[styles.playlistDescription, { color: playlist.textColor }]} numberOfLines={3}>{playlist.description}</Text>
              </View>

              <View style={[styles.spotifyIndicator, isNarrow && styles.spotifyIndicatorNarrow]}>
                <Text style={[styles.spotifyText, { color: playlist.textColor }]} numberOfLines={1}>🎵 Spotify</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {/* Info Section */}
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>💡 How to Use</Text>
          <Text style={styles.infoText}>• Tap any playlist card to open it in Spotify</Text>
          <Text style={styles.infoText}>• Make sure you have Spotify installed on your device</Text>
          <Text style={styles.infoText}>• Create a free Spotify account if you don't have one</Text>
          <Text style={styles.infoText}>• Follow the playlists to access them anytime</Text>
          <Text style={styles.infoText}>• Use headphones for the best experience</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F2FC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: HEADER_TOP_PADDING,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: '#AD44A3',
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 15,
  },
  backButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  description: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 25,
    lineHeight: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    padding: 15,
    borderRadius: 15,
    fontStyle: 'italic',
  },
  playlistGrid: {
    marginBottom: 30,
  },
  playlistCard: {
    borderRadius: 20,
    padding: 20,
    marginBottom: 15,
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 100,
  },
  playlistCardNarrow: {
    flexWrap: 'wrap',
    padding: 16,
  },
  playlistIconContainerNarrow: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginRight: 12,
  },
  spotifyIndicatorNarrow: {
    marginTop: 12,
    marginLeft: 60,
  },
  playlistIconContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  playlistIcon: {
    fontSize: 28,
  },
  playlistContent: {
    flex: 1,
    minWidth: 0,
    paddingRight: 10,
  },
  playlistTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 5,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  playlistDescription: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.9)',
    lineHeight: 20,
    textShadowColor: 'rgba(0,0,0,0.2)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  spotifyIndicator: {
    flexShrink: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
  },
  spotifyText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  infoCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 15,
    padding: 20,
    marginBottom: 20,
    elevation: 5,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  infoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 15,
    textAlign: 'center',
  },
  infoText: {
    fontSize: 14,
    color: '#7A68A8',
    marginBottom: 8,
    lineHeight: 20,
  },
  moodGuideCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 15,
    padding: 20,
    elevation: 5,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  moodGuideTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 15,
    textAlign: 'center',
  },
  moodMappingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  moodMappingItem: {
    width: '48%',
    alignItems: 'center',
    backgroundColor: 'rgba(142, 68, 173, 0.1)',
    borderRadius: 12,
    padding: 15,
    marginBottom: 10,
  },
  moodEmoji: {
    fontSize: 24,
    marginBottom: 5,
  },
  moodLabel: {
    fontSize: 12,
    color: '#AD44A3',
    fontWeight: 'bold',
    textAlign: 'center',
  },
});
