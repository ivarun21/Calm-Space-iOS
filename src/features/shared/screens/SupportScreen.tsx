import { useRouter, useSegments, type Href } from 'expo-router';
import { useState } from 'react';
import { Image, ImageSourcePropType, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Colors, Radius } from '@/constants/Colors';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

// Bundled icon with a text fallback so a missing/failed asset never
// leaves an empty, unexplained tile.
function SupportIcon({ source, label }: { source: ImageSourcePropType; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <Text style={styles.supportButtonFallback} accessibilityLabel={label}>🧭</Text>;
  }
  return (
    <Image
      source={source}
      style={styles.supportButtonIcon}
      resizeMode="contain"
      onError={() => setFailed(true)}
      accessibilityLabel={label}
    />
  );
}

export default function SupportPage() {
  const router = useRouter();
  const segments = useSegments();
  // Shared by student and expert areas. Absolute paths only: a relative
  // './emergency' resolves inside the current route group (e.g.
  // /student/(support)/emergency), which matches no route.
  const area = segments.includes('expert') ? 'expert' : 'student';
  const openAreaRoute = (route: string) => router.push(`/${area}/${route}` as Href);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Support Shelf</Text>
      </View>
      {/* Support Content */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>

        {/* Support Tools Grid - 2x2 Layout */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', width: '100%', marginTop: 10, paddingHorizontal: 10 }}>
          <TouchableOpacity style={styles.supportButton} onPress={() => openExternalUrl('https://sgtuniversity.knimbus.com/user#/')} accessibilityRole="button" accessibilityLabel="E Library">
            <SupportIcon source={require('@/assets/images/elibrary.png')} label="E Library" />
            <Text style={styles.supportButtonText} numberOfLines={2}>E Library</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('emergency')} accessibilityRole="button" accessibilityLabel="SOS">
            <SupportIcon source={require('@/assets/images/sos.png')} label="SOS" />
            <Text style={styles.supportButtonText} numberOfLines={2}>SOS</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', width: '100%', marginTop: 10, paddingHorizontal: 10 }}>
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('learning')} accessibilityRole="button" accessibilityLabel="Learning Support">
            <SupportIcon source={require('@/assets/images/learning support.png')} label="Learning Support" />
            <Text style={styles.supportButtonText} numberOfLines={2}>Learning Support</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.supportButton} onPress={() => openAreaRoute('mood-playlists')} accessibilityRole="button" accessibilityLabel="Mood Playlist">
            <SupportIcon source={require('@/assets/images/mood playlist.png')} label="Mood Playlist" />
            <Text style={styles.supportButtonText} numberOfLines={2}>Mood Playlist</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    backgroundColor: Colors.white,
    borderBottomLeftRadius: Radius.pill,
    borderBottomRightRadius: Radius.pill,
    margin: 10,
    marginTop: 30,
    elevation: 5,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: Radius.lg,
    marginRight: 15,
    borderWidth: 2,
    borderColor: Colors.white,
  },
  backButtonText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: Colors.text,
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 30,
  },
  supportGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  supportButton: {
    flex: 1,
    maxWidth: 220,
    minHeight: 88,
    borderRadius: Radius.lg,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    marginHorizontal: 10,
    marginVertical: 8,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
  },
  supportButtonIcon: {
    width: 44,
    height: 44,
    marginBottom: 8,
  },
  supportButtonFallback: {
    fontSize: 28,
    marginBottom: 8,
    textAlign: 'center',
  },
  supportButtonText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 4,
  },
  infoSection: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: Radius.lg,
    padding: 20,
    marginTop: 20,
    elevation: 3,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  infoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: 10,
    textAlign: 'center',
  },
  infoText: {
    fontSize: 14,
    color: Colors.textSecondary,
    lineHeight: 22,
  },
});
