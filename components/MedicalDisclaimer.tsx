import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { MEDICAL_DISCLAIMER_TEXT } from '@/lib/crisisHelplines';

// "Not a substitute for treatment" disclaimer. Text lives in
// lib/crisisHelplines so every screen says the same thing.
export default function MedicalDisclaimer() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>{MEDICAL_DISCLAIMER_TEXT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  text: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
});
