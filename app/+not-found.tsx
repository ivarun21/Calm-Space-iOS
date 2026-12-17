import { useRouter } from 'expo-router';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';

// Shown for any unknown route instead of Expo Router's default unmatched
// screen. Sends the user back to login/home; never to Help & Support.
export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Page not found</Text>
      <Text style={styles.message}>This page could not be opened.</Text>
      <TouchableOpacity
        style={styles.button}
        onPress={() => router.replace('/')}
        accessibilityRole="button"
        accessibilityLabel="Go to home"
      >
        <Text style={styles.buttonText}>Go to Home</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.background, padding: 24 },
  title: { color: Colors.primary, fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 },
  message: { color: Colors.text, fontSize: 16, textAlign: 'center', marginBottom: 24 },
  button: { backgroundColor: Colors.primary, paddingVertical: 14, paddingHorizontal: 36, borderRadius: 25, minHeight: 48, justifyContent: 'center' },
  buttonText: { color: '#FBF8FE', fontSize: 16, fontWeight: 'bold' },
});
