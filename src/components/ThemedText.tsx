import React from 'react';
import { StyleSheet, Text, TextProps } from 'react-native';

interface ThemedTextProps extends TextProps {
  type?: 'default' | 'title' | 'defaultSemiBold' | 'subtitle' | 'link';
}

export function ThemedText({ style, type = 'default', ...rest }: ThemedTextProps) {
  return (
    <Text
      style={[
        { fontFamily: 'Tinos' }, // Default font for all text
        type === 'default' ? styles.default : undefined,
        type === 'title' ? styles.title : undefined,
        type === 'defaultSemiBold' ? styles.defaultSemiBold : undefined,
        type === 'subtitle' ? styles.subtitle : undefined,
        type === 'link' ? styles.link : undefined,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  default: {
    fontSize: 16,
    lineHeight: 24,
    fontFamily: 'Tinos',
  },
  defaultSemiBold: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    fontFamily: 'Tinos',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    // lineHeight equal to fontSize clips descenders at larger font scales.
    lineHeight: 38,
    fontFamily: 'Tinos',
  },
  subtitle: {
    fontSize: 20,
    fontWeight: 'bold',
    lineHeight: 26,
    fontFamily: 'Tinos',
  },
  link: {
    lineHeight: 30,
    fontSize: 16,
    color: '#6338CA',
    fontFamily: 'Tinos',
  },
});
