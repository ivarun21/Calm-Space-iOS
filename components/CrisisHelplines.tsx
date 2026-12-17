import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { CRISIS_HELPLINES, crisisHelplineTelUrl } from '@/lib/crisisHelplines';
import { callHelpline } from '@/lib/callHelpline';

/**
 * Pinned crisis numbers for the SOS screens: 112,
 * Tele-MANAS 14416 and KIRAN, each one tap to call. Rendered above
 * the longer helpline list so help is visible without scrolling.
 */
export default function CrisisHelplines() {
  return (
    <View style={styles.container}>
      <Text style={styles.heading}>In crisis? Call now</Text>
      {CRISIS_HELPLINES.map((helpline) => (
        <TouchableOpacity
          key={helpline.id}
          onPress={() => void callHelpline(crisisHelplineTelUrl(helpline), helpline.displayNumber, helpline.name)}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel={`Call ${helpline.name} on ${helpline.displayNumber}`}
        >
          <Text style={styles.name}>{helpline.name}</Text>
          <Text style={styles.number}>{helpline.displayNumber}</Text>
          <Text style={styles.description}>{helpline.description}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '90%',
    maxWidth: 560,
    alignItems: 'center',
    marginBottom: 20,
  },
  heading: {
    color: Colors.primary,
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  button: {
    width: '100%',
    minHeight: 56,
    marginBottom: 12,
    padding: 16,
    backgroundColor: Colors.white,
    borderRadius: 20,
    alignItems: 'center',
    elevation: 3,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    borderWidth: 2,
    borderColor: Colors.error,
  },
  name: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  number: {
    color: Colors.primary,
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  description: {
    color: Colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
