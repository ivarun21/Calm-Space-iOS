import React, { useRef } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { quotePreview, type ReplyTarget } from '@/lib/chatReply';

// Reply ka quote block: bubble ke andar upar asal message.
// Apne (purple) bubble par halka safed, saamne wale par halka purple.
export function QuotedBlock({
  target,
  onMine,
}: {
  target: ReplyTarget;
  onMine: boolean;
}) {
  return (
    <View
      style={[
        styles.quote,
        onMine ? styles.quoteOnMine : styles.quoteOnTheirs,
      ]}
      accessibilityLabel={`Reply to ${target.senderName}: ${quotePreview(target.text)}`}
    >
      <Text
        style={[styles.quoteName, onMine ? styles.quoteNameOnMine : styles.quoteNameOnTheirs]}
        numberOfLines={1}
      >
        {target.senderName}
      </Text>
      <Text
        style={[styles.quoteText, onMine ? styles.quoteTextOnMine : styles.quoteTextOnTheirs]}
        numberOfLines={2}
      >
        {quotePreview(target.text)}
      </Text>
    </View>
  );
}

// Input ke upar wali patti: kis message ka jawab ja raha hai, X se hatao.
export function ReplyBar({
  target,
  onCancel,
}: {
  target: ReplyTarget;
  onCancel: () => void;
}) {
  return (
    <View style={styles.bar}>
      <View style={styles.barText}>
        <Text style={styles.barName} numberOfLines={1}>
          Reply to {target.senderName}
        </Text>
        <Text style={styles.barPreview} numberOfLines={1}>
          {quotePreview(target.text)}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel reply"
        style={styles.barClose}
        activeOpacity={0.6}
      >
        <Text style={styles.barCloseText}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

const REPLY_TRIGGER = 56;

// Message ko dayein swipe karo to reply khul jata hai (WhatsApp jaisa).
// Sirf saaf horizontal swipe pakadta hai, list ka upar-neeche scroll
// kabhi nahi rukta. Long-press bhi yahin se milta hai.
export function SwipeToReply({
  onReply,
  children,
}: {
  onReply: () => void;
  children: React.ReactNode;
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        gesture.dx > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
      onPanResponderMove: (_event, gesture) => {
        translateX.setValue(Math.max(0, Math.min(gesture.dx, 84)));
      },
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dx >= REPLY_TRIGGER) onReplyRef.current();
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          bounciness: 0,
          speed: 24,
        }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          bounciness: 0,
          speed: 24,
        }).start();
      },
    }),
  ).current;

  return (
    <Animated.View
      style={{ transform: [{ translateX }] }}
      {...panResponder.panHandlers}
    >
      <Pressable
        onLongPress={() => onReplyRef.current()}
        delayLongPress={350}
        accessibilityHint="Long press or swipe right to reply"
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  quote: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  quoteOnMine: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderLeftColor: '#E2D5F0',
  },
  quoteOnTheirs: {
    backgroundColor: '#F3ECFB',
    borderLeftColor: '#7452C2',
  },
  quoteName: {
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 1,
  },
  quoteNameOnMine: { color: '#E2D5F0' },
  quoteNameOnTheirs: { color: '#7452C2' },
  quoteText: {
    fontSize: 13,
    lineHeight: 17,
  },
  quoteTextOnMine: { color: 'rgba(255, 255, 255, 0.85)' },
  quoteTextOnTheirs: { color: '#5C4A86' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3ECFB',
    borderTopWidth: 1,
    borderTopColor: '#E2D5F0',
    borderLeftWidth: 3,
    borderLeftColor: '#7452C2',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 8,
  },
  barText: {
    flex: 1,
    minWidth: 0,
  },
  barName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#7452C2',
  },
  barPreview: {
    fontSize: 13,
    color: '#5C4A86',
  },
  barClose: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barCloseText: {
    fontSize: 16,
    color: '#7452C2',
    fontWeight: 'bold',
  },
});
