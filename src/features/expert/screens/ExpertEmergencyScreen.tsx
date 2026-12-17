import { useRouter } from 'expo-router';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { usePermissions } from '@/lib/useAppPermissions';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { useRef, useState } from 'react';
import { isEmergencyLocationOwner, shareEmergencyLocation, type EmergencyLocationShareResult } from '@/lib/emergencyLocationSharing';
import { openExternalUrl } from '@/lib/externalLinkSafety';
import CrisisHelplines from '@/components/CrisisHelplines';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';


// Keep the existing offsets, but grow them on devices with a taller status bar/notch.
const BACK_TOP = Math.max(40, (StatusBar.currentHeight ?? 0) + 20);
const CONTENT_TOP_PADDING = Math.max(100, (StatusBar.currentHeight ?? 0) + 76);

export default function Emergency() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user?.id);
  const { 
    isRationaleVisible, 
    setIsRationaleVisible, 
    requestPermission, 
    checkPermissionStatus 
  } = usePermissions();

  const sharingInFlight = useRef(false);
  const [isSharing, setIsSharing] = useState(false);
  const permissionRequestInFlight = useRef(false);

  const executeLocationSharing = async () => {
    if (sharingInFlight.current) return;
    if (!session?.user?.id || !profile || profile.id !== session.user.id) {
      Alert.alert('Account required', 'Please sign in again before sharing your location.');
      return;
    }

    sharingInFlight.current = true;
    try {
      const result: EmergencyLocationShareResult = await shareEmergencyLocation(profile, session.user.id);
      if (result.success) {
        Alert.alert('Location shared', 'Your emergency location was saved for the admin team.');
      } else if (result.reason === 'ACCOUNT_CHANGED') {
        Alert.alert('Account changed', 'Please sign in again before sharing your location.');
      } else if (result.reason === 'PERMISSION_DENIED') {
        Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      } else if (result.reason === 'INVALID_LOCATION' || result.reason === 'LOCATION_UNAVAILABLE') {
        Alert.alert('Location unavailable', 'Check that GPS is enabled and try again. Emergency helplines are still available below.');
      } else {
        Alert.alert('Sharing failed', 'Your location was not confirmed as saved. Please try again or use an emergency helpline.');
      }
    } finally {
      sharingInFlight.current = false;
    }
  };

  const handleShareLocation = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    if (!session?.user?.id || !profile || !isEmergencyLocationOwner(session.user.id, profile.id, session.user.id)) {
      Alert.alert('Account required', 'Please sign in again before sharing your location.');
      return;
    }
    permissionRequestInFlight.current = true;
    setIsSharing(true);
    try {
      const { status } = await checkPermissionStatus('location');
      if (status !== 'granted') {
        setIsRationaleVisible(true);
      } else {
        await executeLocationSharing();
      }
    } catch {
      Alert.alert('Location unavailable', 'Please try again. Emergency helplines remain available.');
    } finally {
      permissionRequestInFlight.current = false;
      setIsSharing(false);
    }
  };

  const onRationaleConfirm = async () => {
    if (sharingInFlight.current || permissionRequestInFlight.current) return;
    permissionRequestInFlight.current = true;
    setIsSharing(true);
    setIsRationaleVisible(false);
    try {
      const granted = await requestPermission('location');
      if (granted) {
        await executeLocationSharing();
      } else {
        Alert.alert('Location permission needed', 'You can still use the emergency helplines below.');
      }
    } finally {
      permissionRequestInFlight.current = false;
      setIsSharing(false);
    }
  };

  return (
    <View style={styles.container}>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.contentContainer}>

      {/* Title */}
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>Emergency Support</Text>

      {/* Crisis numbers first: 112, Tele-MANAS, KIRAN */}
      <CrisisHelplines />

      {/* Share Location Button */}
      <TouchableOpacity
        onPress={handleShareLocation}
        style={[styles.shareLocationButton, isSharing && { opacity: 0.6 }]}
        disabled={isSharing}
        accessibilityRole="button"
        accessibilityState={{ disabled: isSharing, busy: isSharing }}
      >
        <Text style={styles.shareLocationButtonIcon}>📍</Text>
        <Text style={styles.shareLocationButtonText} numberOfLines={1}>{isSharing ? 'Sharing...' : 'Share My Location'}</Text>
        <Text style={styles.buttonDescription}>Send location to admin dashboard</Text>
      </TouchableOpacity>

      {/* Emergency Hotline */}
      <TouchableOpacity
        onPress={() => openExternalUrl('tel:102')}
        style={styles.hotlineButton}
        accessibilityRole="button"
        accessibilityLabel="Call emergency hotline 102"
      >
        <Text style={styles.hotlineButtonIcon}>📞</Text>
        <Text style={styles.hotlineButtonText}>Emergency Hotline: 102</Text>
        <Text style={styles.buttonDescription}>24/7 Emergency services</Text>
      </TouchableOpacity>

      {/* Mental Health Helplines */}
      <Text style={styles.sectionTitle}>Mental Health Helplines</Text>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:9999666555')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Vandrevala Foundation</Text>
        <Text style={styles.helplineNumber}>9999666555</Text>
        <Text style={styles.helplineTime}>24x7 | 7 days a week</Text>
        <Text style={styles.helplineNote}>WhatsApp chat support available</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:14416')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Tele MANAS</Text>
        <Text style={styles.helplineNumber}>14416</Text>
        <Text style={styles.helplineTime}>24/7 | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:1800120820050')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>MPower Minds</Text>
        <Text style={styles.helplineNumber}>1800-120-820050</Text>
        <Text style={styles.helplineTime}>24 hours | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+918376804102')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Fortis</Text>
        <Text style={styles.helplineNumber}>+91-8376804102</Text>
        <Text style={styles.helplineTime}>24 hours | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:7893078930')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>1Life Suicide Prevention & Crisis Support</Text>
        <Text style={styles.helplineNumber}>7893078930</Text>
        <Text style={styles.helplineTime}>5am to 12am | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:8448844845')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Voice That Cares (VTC)</Text>
        <Text style={styles.helplineNumber}>8448-8448-45</Text>
        <Text style={styles.helplineTime}>9am-9pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+919922001122')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Connecting Trust Distress Helpline</Text>
        <Text style={styles.helplineNumber}>+91-9922001122, +91-9922004305</Text>
        <Text style={styles.helplineTime}>12:00 PM - 08:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+918142020033')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Roshni Trust</Text>
        <Text style={styles.helplineNumber}>+91 8142020033/+91 8142020044</Text>
        <Text style={styles.helplineTime}>11:00 AM - 9:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+919163940404')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Lifeline</Text>
        <Text style={styles.helplineNumber}>+91-9163940404, +91-9088030303</Text>
        <Text style={styles.helplineTime}>10:00 AM - 10:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+918686139139')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Mann Talks</Text>
        <Text style={styles.helplineNumber}>+91-8686139139</Text>
        <Text style={styles.helplineTime}>9:00 AM - 8:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+918023655557')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Arpita Foundation</Text>
        <Text style={styles.helplineNumber}>+91 80 23655557, +91 80 23656667</Text>
        <Text style={styles.helplineTime}>7:00 AM - 09:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:9375493754')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Speak2Us</Text>
        <Text style={styles.helplineNumber}>9375493754</Text>
        <Text style={styles.helplineTime}>9am-6pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:01141198666')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Sangath</Text>
        <Text style={styles.helplineNumber}>011-41198666</Text>
        <Text style={styles.helplineTime}>10:00 AM - 6:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:8655486966')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Ankahee Helpline</Text>
        <Text style={styles.helplineNumber}>8655486966</Text>
        <Text style={styles.helplineTime}>4pm-10pm | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:01123389090')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Sumaitri</Text>
        <Text style={styles.helplineNumber}>011-23389090, +91-9315767849</Text>
        <Text style={styles.helplineTime}>12:30 PM - 5:00 PM | 7 days a week</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:02225521111')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>iCALL</Text>
        <Text style={styles.helplineNumber}>022-25521111</Text>
        <Text style={styles.helplineTime}>10 AM - 8 PM | Monday to Saturday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:7887889882')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Muktaa Helpline</Text>
        <Text style={styles.helplineNumber}>788-788-9882, 080-69267931</Text>
        <Text style={styles.helplineTime}>12-8 PM | Monday-Saturday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+917676602602')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>Parivarthan</Text>
        <Text style={styles.helplineNumber}>+91-7676602602</Text>
        <Text style={styles.helplineTime}>1:00 PM - 10:00 PM | Monday to Friday</Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => openExternalUrl('tel:+916361612525')}
        style={styles.helplineButton}
        accessibilityRole="button"
      >
        <Text style={styles.helplineButtonText}>COOJ Mental Health Foundation (COOJ)</Text>
        <Text style={styles.helplineNumber}>+91-6361612525</Text>
        <Text style={styles.helplineTime}>01:00 PM - 07:00 PM | Monday to Friday</Text>
      </TouchableOpacity>
    </ScrollView>

      <PanelTabBar panel="expert" active="sos" />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={onRationaleConfirm}
        onCancel={() => setIsRationaleVisible(false)}
        title="Location Access Required"
        description="To provide immediate help during an emergency, we need to share your precise location coordinates with authorized responders. Your location is ONLY shared when you tap 'Share My Location' and is stored securely in our database (Supabase) for safety tracking. We NEVER track your location in the background."
        iconName="pin"
        buttonText="Allow Location Access"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    alignItems: 'center',
    paddingTop: CONTENT_TOP_PADDING,
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  backButton: {
    position: 'absolute',
    top: BACK_TOP,
    left: 20,
    zIndex: 10,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    backgroundColor: Colors.white,
    borderRadius: 20,
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  backButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  title: {
    color: Colors.primary,
    fontSize: 32,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
    textShadowColor: 'rgba(0,0,0,0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  subtitle: {
    color: '#7A68A8',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 40,
  },
  shareLocationButton: {
    marginBottom: 20,
    padding: 20,
    backgroundColor: Colors.white,
    borderRadius: 25,
    alignItems: 'center',
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  shareLocationButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  shareLocationButtonText: {
    color: Colors.primary,
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  hotlineButton: {
    marginBottom: 20,
    padding: 20,
    backgroundColor: Colors.white,
    borderRadius: 25,
    alignItems: 'center',
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 4,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  hotlineButtonIcon: {
    fontSize: 32,
    marginBottom: 8,
  },
  hotlineButtonText: {
    color: Colors.primary,
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  buttonDescription: {
    color: Colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  sectionTitle: {
    color: Colors.primary,
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 15,
    textShadowColor: 'rgba(0,0,0,0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  helplineButton: {
    marginBottom: 15,
    padding: 15,
    backgroundColor: Colors.white,
    borderRadius: 20,
    width: '90%',
    maxWidth: 560,
    minHeight: 44,
    elevation: 3,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  helplineButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  helplineNumber: {
    color: Colors.primary,
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  helplineTime: {
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 2,
  },
  helplineNote: {
    color: '#8FC7A3',
    fontSize: 12,
    textAlign: 'center',
    fontStyle: 'italic',
  },
});
