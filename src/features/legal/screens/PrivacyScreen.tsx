import React from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';

import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function PrivacyPolicy() {
  const router = useRouter();

  const sections = [
    {
      title: '1. Information We Collect',
      items: [
        'Profile Information: When you register, we collect your name, email address, registration number, course, phone number, and date of birth (used only to confirm you meet the minimum age).',
        'Mood Logs: Mood entries you save are stored in our Supabase database so your trends can be shown to you.',
        'Journal and Gratitude Entries: These are stored in our Supabase database under your account so they follow you to a new phone. Access rules restrict them to you alone; other users and admins cannot read them.',
        'Messages and Community Content: Chat messages, community posts, comments, and media you upload are stored in Supabase. Community posts and comments are visible to other signed-in users; chat messages are visible only to the conversation participants.',
        'Bookings and Help Requests: Session booking details and messages you send through the Help form are stored so experts and admins can respond.',
        'Notifications: If you allow notifications, we store your device push token to send message and announcement notifications. You can turn notifications off in your device settings.',
        'Reports and Blocks: If you report content or block a user, we store that report/block so our team can review it and keep blocked content hidden from you. The reported user is not told who reported them.',
        'Location Data: We collect your precise location (GPS coordinates) ONLY when you explicitly use the "Share My Location" feature in the Emergency tab. This data is collected to facilitate emergency assistance.',
        'Background Location: We do NOT collect your location in the background.',
        'We do not sell your data, show ads, or use third-party analytics trackers.'
      ]
    },
    {
      title: '2. How We Use Your Information',
      items: [
        'To provide mental wellness support and resources.',
        'To facilitate emergency assistance by sharing your coordinates with designated responders.',
        'To display your mood trends and journaling history.',
        'To review reported content and keep the community safe.'
      ]
    },
    {
      title: '3. Data Sharing and Disclosure',
      items: [
        'Emergency Responders: Your location is shared with authorized responders during an active emergency request.',
        'Service Providers: We use Supabase (a backend-as-a-service) to store your profile, mood logs, messages, community content, bookings, and location history. Push notifications are delivered through Expo notification services.',
        'Legal Requirements: We may disclose information if required by law.'
      ]
    },
    {
      title: '4. Your Rights and Data Deletion',
      items: [
        'You can view and edit your profile information in the Settings screen.',
        'Students can delete their entire account and associated server data (profile, mood logs, messages, community posts, bookings, location history, push tokens) via the "Delete Account & Data" button in Settings. Journal and gratitude entries are also removed. This action is permanent and irreversible.',
        'Experts and admins, or anyone who cannot access the app, can request account and data deletion by emailing helpdesk.calmspaces@sgtuniversity.org from their registered email address.',
        'You can delete your own community posts at any time, and block any user so you stop exchanging new messages with them; your old messages with them stay visible to you.'
      ]
    },
    {
      title: '5. Data Retention',
      items: [
        'We keep your account and associated data only while your account exists. When you delete your account, your profile and associated server data are deleted as described above; we do not keep a copy for marketing or analytics.',
        'Location shared during an SOS request is kept only so responders and admins can act on that request, and is deleted with your account.',
        'Journal and gratitude entries are kept only while your account exists and are removed when you delete your account.'
      ]
    },
    {
      title: '6. Security',
      items: [
        'We use industry-standard security measures, including Supabase\'s secure authentication, encrypted connections, and access rules that restrict private data to its owner, to protect your data.'
      ]
    }
  ];

  return (
    <LinearGradient
      colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]}
      style={styles.container}
    >
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Privacy Policy</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.effectiveDate}>Effective Date: December 14, 2026</Text>
        <Text style={styles.introText}>
          Calm Space is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and share your information when you use the Calm Space mobile application.
        </Text>

        {sections.map((section, index) => (
          <View key={index} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.items.map((item, itemIndex) => (
              <View key={itemIndex} style={styles.bulletRow}>
                <Text style={styles.bullet}>•</Text>
                <Text style={styles.bulletText}>{item}</Text>
              </View>
            ))}
          </View>
        ))}

        <View style={styles.footer}>
          <Text style={styles.footerTitle}>7. Contact Us</Text>
          <Text style={styles.footerText}>
            If you have questions about this policy, please contact us at helpdesk.calmspaces@sgtuniversity.org.
          </Text>
        </View>
      </ScrollView>
    </LinearGradient>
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
    justifyContent: 'space-between',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 16,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  backButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    minWidth: 0,
    paddingHorizontal: 8,
    color: Colors.text,
    fontSize: 20,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 44,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  effectiveDate: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 10,
    fontWeight: '600',
  },
  introText: {
    fontSize: 16,
    color: Colors.text,
    lineHeight: 22,
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 12,
  },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingLeft: 8,
  },
  bullet: {
    fontSize: 18,
    color: Colors.primary,
    marginRight: 8,
    lineHeight: 22,
  },
  bulletText: {
    fontSize: 15,
    color: Colors.text,
    lineHeight: 21,
    flex: 1,
  },
  footer: {
    marginTop: 20,
    padding: 20,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  footerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 8,
  },
  footerText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20,
  },
});
