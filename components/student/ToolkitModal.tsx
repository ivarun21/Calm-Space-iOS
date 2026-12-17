import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Image, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useRouter, type Href } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

interface ToolkitModalProps {
  visible: boolean;
  onClose: () => void;
  registration: string | undefined;
}

export const ToolkitModal = ({ visible, onClose, registration }: ToolkitModalProps) => {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const navigationInProgress = useRef(false);
  const [failedIcons, setFailedIcons] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (visible) navigationInProgress.current = false;
  }, [visible]);

  // Absolute URLs remain valid after reorganizing Expo Router route groups.
  const toolkitItems = [
    { name: 'Grounding', icon: require('@/assets/images/grounding.png'), route: '/student/toolkit-grounding' },
    { name: 'Breathing', icon: require('@/assets/images/breathing.png'), route: '/student/toolkit-breathing' },
    { name: 'Mandala', icon: require('@/assets/images/mandala.png'), route: '/student/mandala-editor' },
    { name: 'Movement', icon: require('@/assets/images/movement.png'), route: '/student/toolkit-movement' },
    { name: 'Focus', icon: require('@/assets/images/focus.png'), route: '/student/toolkit-focus' },
  ];

  const openToolkit = (route: string) => {
    if (navigationInProgress.current) return;
    navigationInProgress.current = true;
    onClose();
    const href = registration ? `${route}?registration=${encodeURIComponent(registration)}` : route;
    router.push(href as Href);
  };

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close self-help toolkit"
        />
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={2}>Self-help Toolkit</Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel="Close self-help toolkit"
            >
              <Text style={{ fontWeight: 'bold' }}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.grid}>
            {toolkitItems.map((item) => (
              <TouchableOpacity
                key={item.route}
                style={styles.item}
                onPress={() => openToolkit(item.route)}
                accessibilityRole="button"
                accessibilityLabel={item.name}
              >
                {!failedIcons.has(item.route) ? (
                  <Image
                    source={item.icon}
                    style={styles.icon}
                    accessible={false}
                    onError={() => setFailedIcons(prev => new Set(prev).add(item.route))}
                  />
                ) : (
                  <View style={[styles.icon, styles.iconFallback]} accessible={false}>
                    <Text style={styles.iconFallbackText}>{item.name.charAt(0)}</Text>
                  </View>
                )}
                <Text style={styles.itemText} numberOfLines={2}>{item.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
  container: { backgroundColor: Colors.background, borderRadius: 25, padding: 20, width: '90%', maxWidth: 400, maxHeight: '90%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  title: { fontSize: 20, fontWeight: 'bold', color: Colors.text, flex: 1, minWidth: 0, marginRight: 10 },
  closeButton: { padding: 10, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0, backgroundColor: Colors.white, borderRadius: 15, borderWidth: 1, borderColor: Colors.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  item: { width: '45%', minHeight: 100, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 20, justifyContent: 'center', alignItems: 'center', margin: 5, backgroundColor: Colors.white, borderWidth: 2, borderColor: Colors.primary },
  icon: { width: 50, height: 50, marginBottom: 5, resizeMode: 'contain' },
  itemText: { fontSize: 12, fontWeight: 'bold', color: Colors.primary, textAlign: 'center' },
  iconFallback: { borderRadius: 25, backgroundColor: Colors.backgroundLight, alignItems: 'center', justifyContent: 'center' },
  iconFallbackText: { fontSize: 22, fontWeight: 'bold', color: Colors.primary }
});
