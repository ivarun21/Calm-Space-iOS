import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';

export interface PostMenuAction {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  onPress: () => void;
}

/**
 * Professional bottom-sheet menu for a community post's three dots,
 * in the app's purple-pink theme instead of the plain Android alert.
 */
export function PostMenuSheet({
  visible,
  title = 'Post options',
  actions,
  onClose,
}: {
  visible: boolean;
  title?: string;
  actions: PostMenuAction[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={styles.overlay}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close post options"
      >
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={styles.actionsScroll} showsVerticalScrollIndicator={false}>
          {actions.map((action) => (
            <TouchableOpacity
              key={action.key}
              style={styles.row}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                onClose();
                action.onPress();
              }}
            >
              <View style={[styles.iconWrap, action.destructive && styles.iconWrapDestructive]}>
                <Ionicons
                  name={action.icon}
                  size={20}
                  color={action.destructive ? '#BC3232' : Colors.brandViolet}
                />
              </View>
              <Text style={[styles.rowText, action.destructive && styles.rowTextDestructive]}>
                {action.label}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={Colors.textLight} />
            </TouchableOpacity>
          ))}
          </ScrollView>
          <TouchableOpacity
            style={styles.cancel}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(46,27,61,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    width: '100%',
    maxWidth: 640,
    maxHeight: '88%',
    alignSelf: 'center',
  },
  actionsScroll: { flexShrink: 1 },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 999,
    backgroundColor: Colors.border,
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: 8,
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(116,82,194,0.10)',
  },
  iconWrapDestructive: { backgroundColor: 'rgba(198,40,40,0.10)' },
  rowText: { flex: 1, fontSize: 16, color: Colors.text },
  rowTextDestructive: { color: '#BC3232', fontWeight: '600' },
  cancel: {
    minHeight: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: 10,
  },
  cancelText: { color: Colors.primary, fontWeight: 'bold', fontSize: 16 },
});
