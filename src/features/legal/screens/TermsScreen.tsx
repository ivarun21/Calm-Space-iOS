// Terms of service screen.
import { useFonts } from 'expo-font';
import { useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StatusBar, Text, View } from 'react-native';

import { Colors } from '@/constants/Colors';
import { globalStyles } from '@/constants/GlobalStyles';
import { BackButton } from '@/components/BackButton';

// Keep the back button clear of taller status bars/notches.
const BACK_TOP = Math.max(12, (StatusBar.currentHeight ?? 0) + 12);

export default function TermsPage() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    Tinos: require('@/assets/fonts/Tinos-Regular.ttf'),
  });

  // Never leave a permanent blank screen: show progress while loading,
  // and fall back to the default font if the bundled font fails.
  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={{ marginTop: 12, color: Colors.text }}>Loading terms...</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {/* Back Button - Top Left */}
      <View style={{ position: 'absolute', top: BACK_TOP, left: 16, zIndex: 100 }}>
        <BackButton onPress={() => router.back()} accessibilityLabel="Go back" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: BACK_TOP + 58, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Text style={[globalStyles.title, { fontSize: 32, textAlign: 'center', marginBottom: 16 }]} numberOfLines={2} adjustsFontSizeToFit>
          Terms and Conditions
        </Text>
        <View
          style={{
            backgroundColor: Colors.surface,
            borderRadius: 16,
            padding: 20,
            borderWidth: 1,
            borderColor: Colors.border,
            shadowColor: Colors.shadow,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.18,
            shadowRadius: 5,
            elevation: 4,
          }}
        >
          <Text style={[globalStyles.body, { fontSize: 18, lineHeight: 26, color: Colors.text }]}>
            Welcome to Calm Space!
            {"\n\n"}
            By using this app, you agree to the following terms and conditions:
            {"\n\n"}
            1. You will use this app for lawful and respectful purposes only.
            {"\n\n"}
            2. Community posts, comments, and messages must not contain harassment, hate speech, sexual content, spam, or anything that harms others. You can report any post, comment, or user, and block any user, from the options menu on that content or chat.
            {"\n\n"}
            3. We may remove content and suspend or delete accounts that break these rules, including after reviewing user reports.
            {"\n\n"}
            4. Calm Space supports mental wellness but is not an emergency service and does not replace professional medical care. In an emergency, contact local emergency services or the helplines listed in the app.
            {"\n\n"}
            5. Your personal data will be handled according to our privacy policy. You can delete your account and data from Settings, or by emailing helpdesk.calmspaces@sgtuniversity.org.
            {"\n\n"}
            6. The app is provided "as is" without warranties of any kind.
            {"\n\n"}
            7. We may update these terms at any time. Continued use means you accept the new terms.
            {"\n\n"}
            8. For questions, contact helpdesk.calmspaces@sgtuniversity.org.
            {"\n\n"}
            Thank you for using our app!
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
