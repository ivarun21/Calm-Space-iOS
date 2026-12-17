import { Ionicons } from '@expo/vector-icons';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { FACULTY, facultyCourseValue } from '@/constants/courses';
import { checkPhoneExists, checkUsernameExists, checkRegistrationNumberExists } from "@/api/Profile";
import { dobToIso } from "@/lib/accountSettings";
import {
  validateDateOfBirth, validateEmail, validateEnum, validateName,
  validatePhone, validateRegistrationNumber, validateText,
} from '@/lib/validation';
import Toast from 'react-native-toast-message';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { facultyProfilePictureIndex } from '@/lib/profilePhotoStorage';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function StudentRegister() {
  const router = useRouter();
  // Password/confirm form ke sabse neeche hain: manual keyboard inset
  // se poora form keyboard ke upar rehta hai aur focus par field
  // scroll hokar dikhta hai (edge-to-edge Android par window resize
  // nahi hoti, isliye sirf KeyboardAvoidingView kaafi nahi tha).
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [course, setCourse] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [courseModalVisible, setCourseModalVisible] = useState(false);
  const [monthModalVisible, setMonthModalVisible] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  // Set only when Supabase rate-limits us; a normal failed attempt
  // (validation, taken username, ...) must not lock the form for 60s.
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number>(0);
  const registrationRequestInFlight = useRef(false);

  const isCaptchaAuthError = (message?: string) => {
    const text = (message || '').toLowerCase();
    return (
      text.includes('captcha') ||
      text.includes('bot protection') ||
      text.includes('verification required')
    );
  };

  const getAuthErrorDetails = (message?: string, fallback = 'Registration failed') => {
    if (isCaptchaAuthError(message)) {
      return {
        title: 'Security check required',
        message: 'A security check is required right now. Please try again in a little while.',
      };
    }

    return {
      title: fallback,
      message: friendlyErrorMessage(
        { message },
        'We could not create your account. Please check your details and try again.',
      ),
    };
  };

  // for date of birth selection
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedYear, setSelectedYear] = useState('');

  // Helper function to capitalize first letter of each word
  const capitalizeWords = (text: string) => {
    return text.replace(/\b\w/g, (char) => char.toUpperCase());
  };


  // Handler for name input - capitalize first letter of each word
  const handleNameChange = (text: string) => {
    const capitalized = capitalizeWords(text);
    setName(capitalized);
  };

  // Handler for email input - enforce lowercase and validate format
  const handleEmailChange = (text: string) => {
    setEmail(text.toLowerCase().trim());
  };

  // Handler for phone input - only allow 10 digits
  const handlePhoneChange = (text: string) => {
    const numbers = text.replace(/[^0-9]/g, '');
    if (numbers.length <= 10) {
      setPhone(numbers);
    }
  };

  // Handler for username - lowercase without spaces
  const handleUsernameChange = (text: string) => {
    const formatted = text.toLowerCase().replace(/\s/g, '');
    setUsername(formatted);
  };

  // Handler for registration number - only numbers
  const handleRegistrationChange = (text: string) => {
    const numbers = text.replace(/[^0-9]/g, '');
    setRegistrationNumber(numbers);
  };

  // Local validation first (format, length, real calendar date), the
  // network uniqueness checks only after everything local passes.
  // Returns the trimmed/normalized values to store, or null after
  // showing one plain message. Nothing raw or untrimmed is saved.
  const validateStudentData = async (input: {
    name: string;
    username: string;
    registrationNumber: string;
    course: string;
    phone: string;
    dob: string;
    email: string;
    password: string;
    confirmPassword: string;
    consentAccepted: boolean;
  }) => {
    if (
      !input.name.trim() || !input.username.trim() ||
      !input.course ||
      !input.phone.trim() || !input.dob || !input.email.trim() ||
      !input.password || !input.confirmPassword
    ) {
      Alert.alert("Missing Fields", "All fields are required.");
      return null;
    }

    const nameCheck = validateName(input.name);
    if (!nameCheck.ok) {
      Alert.alert("Invalid Name", nameCheck.error);
      return null;
    }

    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      Alert.alert("Invalid Email", "Please enter a valid email address (e.g., name@example.com).");
      return null;
    }

    // Indian mobile: 10 digits starting 6-9 (same rule Settings uses).
    const phoneCheck = validatePhone(input.phone);
    if (!phoneCheck.ok) {
      Alert.alert("Invalid Phone Number", phoneCheck.error);
      return null;
    }

    const usernameCheck = validateText(input.username, {
      label: 'Username',
      maxLength: INPUT_LIMITS.username,
      minLength: 3,
    });
    if (!usernameCheck.ok || !/^[a-z0-9][a-z0-9._]*$/.test(usernameCheck.value)) {
      Alert.alert(
        "Invalid Username",
        "Username must be at least 3 characters and can only contain lowercase letters, numbers, dots and underscores.",
      );
      return null;
    }

    // Registration number is OPTIONAL (Varun, 16 Dec 2026): khaali
    // chhode to account ban jayega. Daale to numeric check hoga;
    // cap the length well inside exact-integer range: a longer digit
    // string would silently lose precision when converted.
    let registrationValue: string | null = null;
    if (input.registrationNumber.trim()) {
      const registrationCheck = validateRegistrationNumber(input.registrationNumber);
      if (
        !registrationCheck.ok ||
        !/^\d{1,15}$/.test(registrationCheck.value) ||
        /^0+$/.test(registrationCheck.value)
      ) {
        Alert.alert("Invalid Registration Number", "Registration number must contain only numbers.");
        return null;
      }
      registrationValue = registrationCheck.value;
    }

    const courseCheck = validateEnum(input.course, Object.keys(FACULTY), 'Course');
    if (!courseCheck.ok) {
      Alert.alert("Invalid Course", "Please select your course or program.");
      return null;
    }

    // Real calendar date, not in the future, age 16-100.
    const dobIso = dobToIso(input.dob);
    if (!dobIso) {
      Alert.alert("Invalid Date", "Please enter a valid date of birth.");
      return null;
    }
    if (dobIso > new Date().toISOString().slice(0, 10)) {
      Alert.alert("Invalid Date", "Date of birth cannot be in the future.");
      return null;
    }
    const dobCheck = validateDateOfBirth(dobIso);
    if (!dobCheck.ok) {
      Alert.alert("Invalid Date", dobCheck.error);
      return null;
    }

    const passwordCheck = validateNewPassword(input.password);
    if (!passwordCheck.ok) {
      Alert.alert("Invalid Password", passwordCheck.error);
      return null;
    }
    if (input.password !== input.confirmPassword) {
      Alert.alert("Passwords do not match", "Please re-enter the same password in both fields.");
      return null;
    }
    if (!input.consentAccepted) {
      Alert.alert("Consent required", "Please accept the Terms of Service and Privacy Policy to register.");
      return null;
    }

    if (await checkPhoneExists(phoneCheck.value)) {
      Alert.alert("Phone number taken", "This phone number is already registered. Try signing in instead.");
      return null;
    }
    if (await checkUsernameExists(usernameCheck.value)) {
      Alert.alert("Username taken", "Username is already taken. Try another one.");
      return null;
    }
    if (registrationValue && await checkRegistrationNumberExists(registrationValue)) {
      Alert.alert("Registration Number taken", "Registration number is already taken.");
      return null;
    }

    return {
      name: nameCheck.value,
      username: usernameCheck.value,
      registrationNumber: registrationValue,
      course: courseCheck.value,
      phone: phoneCheck.value,
      dobIso: dobCheck.value,
      email: emailCheck.value,
    };
  };

  async function signUpWithEmail() {
    // Double-tap guard first, before any await: validation below does
    // network checks, so claiming the slot only after it would let a
    // second tap start a parallel registration.
    if (registrationRequestInFlight.current) return;
    registrationRequestInFlight.current = true;
    setLoading(true);
    try {
      const remainingMs = rateLimitedUntil - Date.now();
      if (remainingMs > 0) {
        Alert.alert(
          "Please wait",
          `Please wait ${Math.ceil(remainingMs / 1000)} seconds before trying again to avoid rate limits.`
        );
        return;
      }

      const validated = await validateStudentData({
        name,
        username,
        registrationNumber,
        course,
        phone,
        dob,
        email,
        password,
        confirmPassword,
        consentAccepted
      });
      if (!validated) return;

      logger.info('Attempting registration for email:', { email: validated.email });

      // Step 1: Sign up the user with all profile data in metadata
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: validated.email,
        password,
        options: {
          data: {
            username: validated.username,
            name: validated.name,
            registration_number: validated.registrationNumber ?? undefined,
            phone_number: validated.phone,
            course: facultyCourseValue(validated.course),
            date_of_birth: validated.dobIso,
            type: "STUDENT",
          },
        }
      });

      if (authError) {
        logger.error('Registration auth failure', authError);

        if (isCaptchaAuthError(authError.message)) {
          const authErrorDetails = getAuthErrorDetails(authError.message);
          Alert.alert(authErrorDetails.title, authErrorDetails.message);
          setLoading(false);
          return;
        }

        // Handle specific Supabase errors
        const msg = authError.message.toLowerCase();
        if (msg.includes('rate limit') || authError.status === 429) {
          setRateLimitedUntil(Date.now() + 60000);
          Alert.alert("Please wait", "Too many attempts. Please wait a few minutes and try again.");
        } else if (msg.includes('already registered') || msg.includes('exists')) {
          Alert.alert("Account exists", "This email is already registered. Please login instead.", [
            { text: "Go to Login", onPress: () => router.replace('/') }
          ]);
        } else {
          Alert.alert("Registration Failed", friendlyErrorMessage(authError, "We could not create your account. Please check your details and try again."));
        }
        setLoading(false);
        return;
      }

      if (!authData?.user) {
        Alert.alert("Error", "Account creation returned no data. Please try again.");
        setLoading(false);
        return;
      }

      logger.info('Auth account created successfully', { userId: authData.user.id });

      // If email confirmation is required, the session might be null
      if (!authData.session) {
        Alert.alert(
          "Verify your email",
          "Account created! Please check your inbox and verify your email address before logging in.",
          [{ text: "OK", onPress: () => router.replace('/') }]
        );
        setLoading(false);
        return;
      }

      // If we reach here, we have a session. Wait for trigger to complete just in case.
      await new Promise(resolve => setTimeout(resolve, 500));

      // Safety net: make sure the profile row exists even if the
      // automatic profile creation hit a clash with older details.
      // Supabase reports failures in the returned error (it does not
      // throw), so check it, retry once, and be honest if the profile
      // details still did not save — the account itself exists either
      // way, so this must not block entering the app.
      const profilePayload = {
        id: authData.user.id,
        email: validated.email,
        name: validated.name,
        username: validated.username,
        type: 'STUDENT',
        registration_number: validated.registrationNumber ? Number(validated.registrationNumber) : null,
        phone_number: Number(validated.phone),
        course: facultyCourseValue(validated.course),
        date_of_birth: validated.dobIso,
        // Naya profile: faculty ke hisaab se photo (Engineering -> engineer),
        // baad mein Settings se badal sakte hain.
        profile_picture_index: facultyProfilePictureIndex(validated.course),
      };
      let profileSaved = false;
      for (let attempt = 0; attempt < 2 && !profileSaved; attempt++) {
        try {
          const { error: profileError } = await supabase.from('profiles').upsert(
            profilePayload,
            // Update on conflict: repairs a minimal profile row the
            // signup trigger may have saved when a field clashed.
            { onConflict: 'id' },
          );
          if (!profileError) {
            profileSaved = true;
          } else {
            logger.warn('Profile safety-net save failed', { code: profileError.code, attempt });
          }
        } catch {
          logger.warn('Profile safety-net save was skipped', { attempt });
        }
        if (!profileSaved && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }

      if (!profileSaved) {
        Alert.alert(
          'Account created',
          'Your account was created, but your profile details could not be saved yet. Please check them in Settings after signing in, and contact support if any details are missing.',
          [{ text: 'Continue', onPress: () => router.replace('/student/student-home') }],
        );
        return;
      }

      Toast.show({
        type: 'success',
        text1: 'Registration successful!',
        text2: 'Welcome to CALM Space',
        position: 'top',
        visibilityTime: 2000,
      });

      // Navigate to home - AuthProvider will also handle this via session change
      router.replace('/student/student-home');

    } catch (err: any) {
      logger.error('Registration logic exception', err);
      Alert.alert("Error", "An unexpected error occurred. Please check your connection.");
    } finally {
      registrationRequestInFlight.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedMonth && selectedDay && selectedYear) {
      const day = selectedDay.padStart(2, '0');
      const month = selectedMonth.toString().padStart(2, '0');
      const formatted = `${day}/${month}/${selectedYear}`;
      setDob(formatted);
    } else {
      setDob(''); // clear if incomplete
    }
  }, [selectedMonth, selectedDay, selectedYear]);


  return (
    <View style={styles.container}>
      <Svg height="100%" width="100%" style={styles.svg} viewBox="0 0 100 100">
        <Path d="M0,20 C30,40 70,0 100,20 L100,100 L0,100 Z" fill="#EFE6FA" />
      </Svg>

      <KeyboardAvoidingView style={[styles.flex1, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header */}
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
          <Text style={styles.headerText} numberOfLines={1} adjustsFontSizeToFit>Registration Page</Text>
        </View>

        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.flex1} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={[styles.scrollContainer, { paddingBottom: scrollPaddingAboveKeyboard(30, keyboardInset) }]}>
            {/* Rate Limit Notice */}
            <View style={styles.noticeBox}>
              <Ionicons name="information-circle" size={20} color="#7452C2" style={styles.noticeIcon} />
              <Text style={styles.noticeText}>
                Please fill the form carefully. Multiple registration attempts may trigger a security cooldown.
              </Text>
            </View>

            <View style={styles.formContainer}>
              {/* Name */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Full Name *</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={name}
                  onChangeText={handleNameChange}
                  placeholder="Enter your full name"
                  placeholderTextColor="#A99BD0"
                  autoCapitalize="words"
                  maxLength={INPUT_LIMITS.name}
                />

              </View>

              {/* Email */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Email Address *</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={email}
                  onChangeText={handleEmailChange}
                  placeholder="e.g., name@gmail.com"
                  placeholderTextColor="#A99BD0"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  maxLength={INPUT_LIMITS.email}
                />

              </View>

              {/* Phone */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Phone Number *</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={phone}
                  onChangeText={handlePhoneChange}
                  placeholder="Enter 10-digit phone number"
                  placeholderTextColor="#A99BD0"
                  keyboardType="phone-pad"
                  maxLength={10}
                />

              </View>

              {/* Username */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Username *</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={username}
                  onChangeText={handleUsernameChange}
                  placeholder="Choose a username"
                  placeholderTextColor="#A99BD0"
                  autoCapitalize="none"
                  maxLength={INPUT_LIMITS.username}
                />

              </View>

              {/* Registration Number */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Registration Number (Optional)</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={registrationNumber}
                  onChangeText={handleRegistrationChange}
                  placeholder="Enter if you have one"
                  placeholderTextColor="#A99BD0"
                  keyboardType="numeric"
                  maxLength={INPUT_LIMITS.registrationNumber}
                />

              </View>

              {/* Course */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Course/Program *</Text>
                <TouchableOpacity onPress={() => setCourseModalVisible(true)} style={styles.selectCourseButton}>
                  <Text style={[styles.inputText, { color: course ? '#333' : '#A99BD0' }]} numberOfLines={1}>{course ? (FACULTY[course as keyof typeof FACULTY] ?? course.replace(/_/g, ' ')) : 'Select your course or program'}</Text>
                  <Ionicons name="chevron-down" size={20} color="#666" />
                </TouchableOpacity>
              </View>

              {/* Date of Birth - Google Style */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Date of Birth *</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>

                  {/* Month dropdown: our own light popup, never the native
                      Android dropdown (it turns black in phone dark mode) */}
                  <View style={{ flex: 2 }}>
                    <TouchableOpacity
                      onPress={() => setMonthModalVisible(true)}
                      style={[styles.selectCourseButton, { height: 50 }]}
                      accessibilityRole="button"
                      accessibilityLabel="Select birth month"
                    >
                      <Text style={[styles.inputText, { color: selectedMonth ? '#35215E' : '#A99BD0' }]} numberOfLines={1}>
                        {selectedMonth
                          ? `${selectedMonth.padStart(2, '0')} - ${new Date(2000, Number(selectedMonth) - 1, 1).toLocaleString('default', { month: 'long' })}`
                          : 'Month'}
                      </Text>
                      <Ionicons name="chevron-down" size={20} color="#666" />
                    </TouchableOpacity>
                  </View>

                  {/* Day */}
                  <View style={{ flex: 1 }}>
                    <TextInput
                  onFocus={scrollFocusedIntoView}
                      style={styles.dobInput}
                      placeholder="Day"
                      value={selectedDay}
                      onChangeText={(text) => {
                        const num = text.replace(/[^0-9]/g, '').slice(0, 2);
                        setSelectedDay(num);
                      }}
                      keyboardType="numeric"
                      maxLength={2}
                    />
                  </View>

                  {/* Year */}
                  <View style={{ flex: 1.5 }}>
                    <TextInput
                  onFocus={scrollFocusedIntoView}
                      style={styles.dobInput}
                      placeholder="Year"
                      value={selectedYear}
                      onChangeText={(text) => {
                        const num = text.replace(/[^0-9]/g, '').slice(0, 4);
                        setSelectedYear(num);
                      }}
                      keyboardType="numeric"
                      maxLength={4}
                    />
                  </View>
                </View>

                {/* Preview */}
                {selectedMonth && selectedDay && selectedYear && (
                  <Text style={{ fontSize: 12, color: '#666', marginTop: 5, alignSelf: 'flex-end' }}>
                    → {selectedDay}/{selectedMonth.padStart(2, '0')}/{selectedYear}
                  </Text>
                )}
              </View>


              {/* Password */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Password *</Text>
                <View style={styles.passwordWrapper}>
                  <TextInput
                  onFocus={scrollFocusedIntoView}
                    style={[styles.input, { paddingRight: 48 }]}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Create a password (min 8 characters)"
                    placeholderTextColor="#A99BD0"
                    secureTextEntry={!passwordVisible}
                    maxLength={INPUT_LIMITS.newPassword}
                  />
                  <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.passwordToggle} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
                    <Ionicons name={passwordVisible ? 'eye-off' : 'eye'} size={24} color="#666" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Confirm Password */}
              <View style={styles.inputWrapper}>
                <Text style={styles.label}>Confirm Password *</Text>
                <TextInput
                  onFocus={scrollFocusedIntoView}
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Re-enter your password"
                  placeholderTextColor="#A99BD0"
                  secureTextEntry={!passwordVisible}
                  maxLength={INPUT_LIMITS.newPassword}
                  accessibilityLabel="Confirm password"
                />
              </View>

              {/* Consent */}
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 }}>
                <TouchableOpacity
                  onPress={() => setConsentAccepted((v) => !v)}
                  accessibilityRole="checkbox"
                  accessibilityLabel="Accept Terms of Service and Privacy Policy"
                  accessibilityState={{ checked: consentAccepted }}
                  style={{ width: 28, height: 28, borderWidth: 2, borderColor: Colors.primary, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: consentAccepted ? Colors.primary : Colors.white }}
                >
                  {consentAccepted && <Ionicons name="checkmark" size={18} color="#fff" />}
                </TouchableOpacity>
                <Text style={{ flex: 1, color: '#444', lineHeight: 20 }}>
                  I agree to the{' '}
                  <Text style={{ color: Colors.primary, fontWeight: 'bold' }} onPress={() => router.push('/term')}>Terms of Service</Text>
                  {' '}and{' '}
                  <Text style={{ color: Colors.primary, fontWeight: 'bold' }} onPress={() => router.push('/settings/privacy')}>Privacy Policy</Text>
                  .
                </Text>
              </View>

              {/* Register Button */}
              <TouchableOpacity
                style={[
                  styles.registerButton,
                  loading && styles.registerButtonDisabled   // ← add disabled style when loading
                ]}
                onPress={signUpWithEmail}
                disabled={loading}                        // ← disable button while loading
              >
                <Text style={styles.registerButtonText}>
                  {loading ? 'Creating account...' : 'Register'}
                </Text>
              </TouchableOpacity>
              <MedicalDisclaimer />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Course Modal */}
      <Modal visible={courseModalVisible} transparent={true} animationType="slide" onRequestClose={() => setCourseModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Faculty</Text>
              <TouchableOpacity onPress={() => setCourseModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close faculty selection">
                <Ionicons name="close" size={28} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: '100%' }}>
              {Object.entries(FACULTY).map(([key, facultyName], index) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => {
                    setCourse(key);
                    setCourseModalVisible(false);
                  }}
                  style={[styles.courseItem, course === key && { backgroundColor: Colors.accentLight }]}
                >
                  <Text style={[styles.courseText, course === key && { color: Colors.primary, fontWeight: 'bold' }]}>
                    {index + 1}. {facultyName}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Month Modal */}
      <Modal visible={monthModalVisible} transparent={true} animationType="slide" onRequestClose={() => setMonthModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Month</Text>
              <TouchableOpacity onPress={() => setMonthModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close month selection">
                <Ionicons name="close" size={28} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: '100%' }}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                <TouchableOpacity
                  key={month}
                  onPress={() => {
                    setSelectedMonth(String(month));
                    setMonthModalVisible(false);
                  }}
                  style={[styles.courseItem, selectedMonth === String(month) && { backgroundColor: Colors.accentLight }]}
                >
                  <Text style={[styles.courseText, selectedMonth === String(month) && { color: Colors.primary, fontWeight: 'bold' }]}>
                    {String(month).padStart(2, '0')} - {new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex1: { flex: 1 },
  svg: { position: 'absolute', top: '20%' },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 15, backgroundColor: 'transparent' },
  backButton: { backgroundColor: Colors.white, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 15, borderRadius: 20, marginRight: 15, elevation: 4, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, borderWidth: 2, borderColor: Colors.primary },
  backButtonText: { color: Colors.primary, fontSize: 12, fontWeight: 'bold' },
  headerText: { color: Colors.primary, fontSize: 30, flexShrink: 1, fontWeight: 'bold', flex: 1, textShadowColor: 'transparent', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 0 },
  scrollContainer: { paddingHorizontal: 20, paddingBottom: 30 },
  formContainer: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 25, marginTop: 20, elevation: 8, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8 },
  inputWrapper: { marginBottom: 20 },
  label: { fontSize: 14, fontWeight: '600', color: Colors.primary, marginBottom: 8 },
  input: { backgroundColor: '#FBF8FE', borderRadius: 10, padding: 14, fontSize: 16, borderWidth: 1, borderColor: '#E6DEF2', color: '#35215E' },
  hint: { fontSize: 11, color: '#666', marginTop: 4, fontStyle: 'italic' },
  selectCourseButton: { backgroundColor: '#FBF8FE', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: '#E6DEF2', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inputText: { fontSize: 16, flex: 1 },
  passwordWrapper: { position: 'relative' },
  passwordToggle: { position: 'absolute', right: 12, top: 14, padding: 4 },
  registerButton: { backgroundColor: Colors.primary, paddingVertical: 16, borderRadius: 12, alignItems: 'center', marginTop: 10, elevation: 3, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4 },
  registerButtonText: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  modalContainer: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '70%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#E6DEF2' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: Colors.primary },
  courseItem: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#FBF8FE', backgroundColor: '#FFFFFF' },
  courseText: { fontSize: 16, color: '#35215E' },
  registerButtonDisabled: {
    backgroundColor: '#A589E8',   // a muted version of your primary color (or use Colors.primary + opacity)
    opacity: 0.7,
  },
  noticeBox: {
    backgroundColor: '#F5EFFA',
    borderRadius: 12,
    padding: 15,
    marginTop: 15,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EFE6FA',
  },
  noticeIcon: {
    marginRight: 10,
  },
  noticeText: {
    fontSize: 13,
    color: '#7452C2',
    flex: 1,
    lineHeight: 18,
  },
  dobInput: {
    color: '#35215E',
    backgroundColor: '#FBF8FE',
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: '#E6DEF2',
    height: 50,
  },
});