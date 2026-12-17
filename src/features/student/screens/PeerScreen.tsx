import { useRouter } from "expo-router";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Radius } from "@/constants/Colors";
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { useAuth } from "@/providers/AuthProvider";
import { useProfile } from "@/api/Profile";
import { useEffect } from "react";
import { ensureAutoSlots } from "@/lib/autoSchedule";

const PeerScreen = () => {
    const router = useRouter();
    const {session } = useAuth();
    const {data: profile} = useProfile(session?.user.id);

    // Peer slots for the next 30 days appear automatically.
    useEffect(() => { void ensureAutoSlots(profile); }, [profile]);
    
    const handleSchedule = () => {
        router.push(profile?.registration_number ? `/student/peer-schedule?registration=${profile.registration_number}` : '/student/peer-schedule');
    };

    const handleMyClients = () => {
        router.push(`/student/peer-clients`);
    };

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <Text style={styles.welcomeText} numberOfLines={2}>Welcome{profile?.name ? `, ${profile.name}` : ''}! 👋</Text>
                <Text style={styles.subText}>Peer Listener Dashboard</Text>
            </View>

            {/* Buttons Container */}
            <View style={styles.buttonContainer}>
                {/* Schedule Button */}
                <TouchableOpacity 
                    style={styles.button}
                    onPress={handleSchedule}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Schedule"
                >
                    <View style={styles.iconContainer}>
                        <Image 
                            source={require('@/assets/images/mood calender.png')} 
                            style={styles.icon} 
                        />
                    </View>
                    <Text style={styles.buttonTitle}>Schedule</Text>
                    <Text style={styles.buttonDescription}>
                        Manage your availability and appointments
                    </Text>
                </TouchableOpacity>

                {/* My Clients Button */}
                <TouchableOpacity 
                    style={styles.button}
                    onPress={handleMyClients}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="My Clients"
                >
                    <View style={styles.iconContainer}>
                        <Image 
                            source={require('../../../../assets/images/community.png')} 
                            style={styles.icon} 
                        />
                    </View>
                    <Text style={styles.buttonTitle}>My Clients</Text>
                    <Text style={styles.buttonDescription}>
                        View and manage your client sessions
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Info Section */}
            <View style={styles.infoSection}>
                <Text style={styles.infoText}>
                    As a peer listener, you can help fellow students by providing support and guidance.
                </Text>
            </View>
            <MedicalDisclaimer />
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        width: '100%',
        maxWidth: 560,
        alignSelf: 'center',
        backgroundColor: Colors.background,
        paddingHorizontal: 4,
        paddingTop: 20,
        paddingBottom: GLASS_TAB_BAR_SPACE,
    },
    header: {
        marginBottom: 18,
        alignItems: 'center',
    },
    welcomeText: {
        textAlign: 'center',
        fontSize: 22,
        fontWeight: 'bold',
        color: Colors.text,
        marginBottom: 4,
    },
    subText: {
        fontSize: 14,
        color: Colors.textSecondary,
    },
    // Two small cards side by side, same look as the home buttons.
    buttonContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 12,
    },
    button: {
        flex: 1,
        maxWidth: 170,
        minHeight: 132,
        backgroundColor: 'rgba(255,255,255,0.94)',
        borderRadius: Radius.lg,
        paddingVertical: 14,
        paddingHorizontal: 10,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: Colors.shadow,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.22,
        shadowRadius: 12,
        elevation: 4,
        borderWidth: 1,
        borderColor: Colors.accentLight,
    },
    iconContainer: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: Colors.accentLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 8,
    },
    icon: {
        width: 46,
        height: 46,
        resizeMode: 'contain',
    },
    buttonTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.text,
        marginBottom: 4,
        textAlign: 'center',
    },
    buttonDescription: {
        fontSize: 12,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 16,
    },
    infoSection: {
        backgroundColor: Colors.accentLight,
        borderRadius: Radius.md,
        padding: 14,
        marginTop: 16,
        marginBottom: 16,
    },
    infoText: {
        fontSize: 13,
        color: Colors.text,
        textAlign: 'center',
        lineHeight: 18,
    },
});

export default PeerScreen;
