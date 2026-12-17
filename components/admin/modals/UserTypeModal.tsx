import React from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { AdminUser } from '@/types/Admin';

interface UserTypeModalProps {
  visible: boolean;
  user: AdminUser | null;
  changingType: boolean;
  onClose: () => void;
  onTypeSelect: (type: string) => void;
}

export const UserTypeModal: React.FC<UserTypeModalProps> = ({
  visible,
  user,
  changingType,
  onClose,
  onTypeSelect
}) => {
  if (!user) return null;

  // Admin yahan se nahi banta: sirf ek admin hai, database bhi rokta hai.
  const userTypes = ['STUDENT', 'PEER', 'EXPERT'];

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={() => { if (!changingType) onClose(); }}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          <ScrollView showsVerticalScrollIndicator={false}>
          <Text style={styles.title} numberOfLines={2}>🔄 Change User Type</Text>

          <Text style={styles.subtitle}>
            Change type for: <Text style={styles.highlight}>{user.name}</Text>
            {'\n'}
            Current type: <Text style={styles.highlightType}>{user.type}</Text>
          </Text>

          <View style={styles.optionsContainer}>
            {userTypes.map((type) => (
              <TouchableOpacity
                key={type}
                style={[
                  styles.optionBtn,
                  user.type === type && styles.activeOptionBtn
                ]}
                onPress={() => onTypeSelect(type)}
                disabled={changingType || user.type === type}
                accessibilityRole="button"
                accessibilityLabel={user.type === type ? `${type}, current type` : `Change type to ${type}`}
                accessibilityState={{ disabled: changingType || user.type === type, selected: user.type === type, busy: changingType }}
              >
                <View style={styles.optionRow}>
                  <Text style={styles.optionEmoji}>
                    {type === 'STUDENT' ? '🎓' : type === 'PEER' ? '👥' : type === 'EXPERT' ? '🩺' : '👑'}
                  </Text>
                  <Text style={styles.optionText}>{type}</Text>
                </View>
                {user.type === type && (
                  <Text style={styles.currentLabel}>✓ Current</Text>
                )}
              </TouchableOpacity>
            ))}
          </View>

          {changingType && (
            <View style={styles.loadingRow}>
              <ActivityIndicator color="#7452C2" accessibilityLabel="Updating user type" />
              <Text style={styles.loadingText}>Updating user type...</Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            disabled={changingType}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            accessibilityState={{ disabled: changingType }}
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(53,33,94,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    width: '90%',
    maxWidth: 400,
    maxHeight: '90%',
    elevation: 10,
    borderWidth: 2,
    borderColor: '#A589E8',
  },
  title: {
    color: '#7452C2',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: '#5F4B8B',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
  },
  highlight: {
    color: '#35215E',
    fontWeight: 'bold',
  },
  highlightType: {
    color: '#7452C2',
    fontWeight: 'bold',
  },
  optionsContainer: {
    marginBottom: 20,
  },
  optionBtn: {
    backgroundColor: '#F3EEFF',
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: '#E2D5F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  activeOptionBtn: {
    backgroundColor: '#E2D5F0',
    borderColor: '#A589E8',
    elevation: 4,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
  },
  optionEmoji: {
    fontSize: 20,
    marginRight: 12,
  },
  optionText: {
    color: '#35215E',
    fontSize: 16,
    fontWeight: 'bold',
  },
  currentLabel: {
    color: '#7452C2',
    fontSize: 14,
    fontWeight: 'bold',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 16,
  },
  loadingText: {
    color: '#7452C2',
    textAlign: 'center',
    fontSize: 14,
  },
  cancelBtn: {
    backgroundColor: '#C94F6D',
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 10,
    elevation: 3,
  },
  cancelBtnText: {
    color: '#35215E',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
});
