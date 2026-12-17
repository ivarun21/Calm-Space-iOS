import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatUnreadBadge } from '@/lib/unreadMessages';

/**
 * Red dot with the unread message count, pinned to the top-right
 * corner of its (position: relative) parent. Hidden at zero.
 */
export function UnreadBadge({ count }: { count: number }) {
  const label = formatUnreadBadge(count);
  if (!label) return null;
  return (
    <View
      style={styles.badge}
      accessibilityLabel={`${count} unread messages`}
      pointerEvents="none"
    >
      <Text style={styles.text} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: '#E53935',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
    elevation: 6,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
    lineHeight: 14,
  },
});
