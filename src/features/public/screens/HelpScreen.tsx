import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ImageBackground, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { buildHelpFallbackRow, buildHelpMessageRow, helpSendErrorMessage, isMissingSenderColumn, validateHelpContact } from '@/lib/helpMessage';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateText } from '@/lib/validation';
import { BackButton } from '@/components/BackButton';

// Keep the existing back-button offset, but grow it past taller status bars/notches.
const BACK_TOP = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function Help() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const sendInFlight = useRef(false);

  // Signed-in users: naam/email/registration apne aap bhar jaye.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!alive || !auth.user) return;
      const { data: profile } = await supabase
        .from('profiles').select('name, email, registration_number')
        .eq('id', auth.user.id).maybeSingle();
      if (!alive) return;
      if (profile?.name) setName(profile.name);
      setEmail(profile?.email || auth.user.email || '');
      if (profile?.registration_number) {
        setRegistrationNumber(String(profile.registration_number));
      }
    })();
    return () => { alive = false; };
  }, []);

  const handleSendMessage = async () => {
    if (sendInFlight.current || isLoading) return;
    if (!message.trim()) {
      Alert.alert('Error', 'Please enter a message before sending.');
      return;
    }
    const contact = validateHelpContact({ name, email, registrationNumber });
    if (!contact.ok) {
      Alert.alert('Details needed', contact.error);
      return;
    }
    const checked = validateText(message, {
      label: 'Message', maxLength: FIELD_LIMITS.helpMessage,
    });
    if (!checked.ok) {
      Alert.alert('Invalid message', checked.error);
      return;
    }

    sendInFlight.current = true;
    setIsLoading(true);
    try {
      // Insert help message into the help table
      // No .select() returning: anonymous callers may insert help
      // requests but must never read the help table back.
      // Signed-in sender identity goes with the request so admins
      // know who asked; pre-login help stays anonymous.
      const { data: auth } = await supabase.auth.getUser();
      let sender: {
        id: string | null; name: string; type: string | null;
        email: string; registrationNumber: string | null;
      } = {
        id: null, name: contact.name, type: null,
        email: contact.email, registrationNumber: contact.registrationNumber,
      };
      if (auth.user) {
        const { data: profile } = await supabase
          .from('profiles').select('name, type, email, registration_number')
          .eq('id', auth.user.id).maybeSingle();
        sender = {
          id: auth.user.id,
          name: profile?.name || contact.name,
          type: profile?.type ?? null,
          email: profile?.email || auth.user.email || contact.email,
          registrationNumber: profile?.registration_number
            ? String(profile.registration_number)
            : contact.registrationNumber,
        };
      }
      let { error } = await supabase
        .from('help')
        .insert([buildHelpMessageRow(checked.value, new Date(), sender)]);
      if (error && isMissingSenderColumn(error)) {
        // Contact columns not live yet: naam/email message ke upar
        // likh kar bhej do taaki admin ko phir bhi pata chale.
        ({ error } = await supabase.from('help')
          .insert([buildHelpFallbackRow(checked.value, new Date(), sender)]));
      }

      if (error) {
        logger.error('Error sending help message:', { code: error.code });
        Alert.alert('Error', helpSendErrorMessage(error));
      } else {
        logger.debug('Help message sent successfully');
        Alert.alert('✅ Success', 'Your help request has been sent successfully!\n\nOur support team will review it shortly.');
        setMessage('');
      }
    } catch (error) {
      logger.error('Unexpected error:', error);
      Alert.alert('Error', 'An unexpected error occurred. Please try again.');
    } finally {
      sendInFlight.current = false;
      setIsLoading(false);
    }
  };

  return (
    <ImageBackground
      style={{ flex: 1, backgroundColor: '#EFE6FA' }} // Set light purple background
      resizeMode="cover"
    >
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={40}
      >
        {/* Back Button - Top Left */}
        <View style={styles.backButtonContainer}>
          <BackButton onPress={() => router.push('/')} style={styles.backButton} accessibilityLabel="Go back" />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.contentContainer}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>Help & Support</Text>
            <Text style={styles.subtitle}>
              Need assistance? Send us a message.
            </Text>

            {/* Name / Email mandatory, registration optional */}
            <View style={styles.fieldContainer}>
              <Text style={styles.inputLabel}>Your Name *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="Enter your full name"
                placeholderTextColor="#666"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                maxLength={INPUT_LIMITS.name}
                accessibilityLabel="Your name"
              />
            </View>
            <View style={styles.fieldContainer}>
              <Text style={styles.inputLabel}>Your Email *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="e.g., name@example.com"
                placeholderTextColor="#666"
                value={email}
                onChangeText={(text) => setEmail(text.toLowerCase().trim())}
                keyboardType="email-address"
                autoCapitalize="none"
                maxLength={INPUT_LIMITS.email}
                accessibilityLabel="Your email"
              />
            </View>
            <View style={styles.fieldContainer}>
              <Text style={styles.inputLabel}>Registration Number (Optional)</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="Enter if you have one"
                placeholderTextColor="#666"
                value={registrationNumber}
                onChangeText={(text) => setRegistrationNumber(text.replace(/[^0-9]/g, ''))}
                keyboardType="numeric"
                maxLength={15}
                accessibilityLabel="Registration number, optional"
              />
            </View>

            {/* Message Input */}
            <View style={styles.messageContainer}>
              <Text style={styles.inputLabel}>Your Message</Text>
              <TextInput
                style={styles.textInput}
                placeholder="Describe your issue or question..."
                placeholderTextColor="#666"
                value={message}
                onChangeText={setMessage}
                multiline
                numberOfLines={6}
                textAlignVertical="top"
                maxLength={FIELD_LIMITS.helpMessage}
                accessibilityLabel="Your message"
              />
            </View>

            {/* Send Button */}
            <TouchableOpacity
              style={[styles.sendButton, isLoading && styles.sendButtonDisabled]}
              onPress={handleSendMessage}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityState={{ disabled: isLoading, busy: isLoading }}
            >
              <Text style={styles.sendButtonText} numberOfLines={1}>
                {isLoading ? 'Sending...' : 'Send Message'}
              </Text>
            </TouchableOpacity>

            {/* Help Information */}
            <View style={styles.helpInfoContainer}>
              <Text style={styles.helpInfoTitle}>Common Issues:</Text>
              <Text style={styles.helpInfoText}>• Login problems</Text>
              <Text style={styles.helpInfoText}>• Registration issues</Text>
              <Text style={styles.helpInfoText}>• Account approval status</Text>
              <Text style={styles.helpInfoText}>• Technical difficulties</Text>
              <Text style={styles.helpInfoText}>• Feature requests</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backButtonContainer: {
    position: 'absolute',
    top: BACK_TOP,
    left: 20,
    zIndex: 10,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#571f9fff',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    elevation: 4,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  backButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  scrollContainer: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 100,
    paddingBottom: 40,
  },
  contentContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 24,
    elevation: 8,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#571f9fff',
    textAlign: 'center',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  messageContainer: {
    marginBottom: 24,
  },
  fieldContainer: {
    marginBottom: 16,
  },
  fieldInput: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    color: '#35215E',
    borderWidth: 2,
    borderColor: '#E6DEF2',
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#35215E',
    minHeight: 120,
    borderWidth: 2,
    borderColor: '#E6DEF2',
    textAlignVertical: 'top',
  },
  sendButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#571f9fff',
    paddingVertical: 16,
    paddingHorizontal: 40,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 24,
    elevation: 4,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  sendButtonDisabled: {
    backgroundColor: '#999',
  },
  sendButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  helpInfoContainer: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#571f9fff',
  },
  helpInfoTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 8,
  },
  helpInfoText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
    lineHeight: 20,
  },
});
