import React, { useState, useSyncExternalStore } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Colors } from '@/constants/Colors';
import { REPORT_REASONS } from '@/lib/userSafety';
import {
  getPendingReport,
  resolveReportPrompt,
  subscribeReportPrompt,
} from '@/lib/reportPrompt';

/**
 * Renders the report-reason picker for promptReport() calls.
 * Mount once on any screen that can start a report. Style matches
 * PermissionRationaleModal (white card, primary actions).
 */
export const ReportReasonHost: React.FC = () => {
  const reducedMotion = useReducedMotion();
  const pending = useSyncExternalStore(subscribeReportPrompt, getPendingReport);
  const [submitting, setSubmitting] = useState(false);

  const choose = (reason: (typeof REPORT_REASONS)[number] | null) => {
    if (submitting) return;
    if (!reason) {
      void resolveReportPrompt(null);
      return;
    }
    setSubmitting(true);
    void resolveReportPrompt(reason).finally(() => setSubmitting(false));
  };

  return (
    <Modal
      visible={pending !== null}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={() => choose(null)}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.title}>Report</Text>
            <Text style={styles.description}>
              Why are you reporting this? Our team will review it. The other
              user will not be told who reported them.
            </Text>

            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason}
                style={[styles.reasonButton, submitting && styles.disabledButton]}
                onPress={() => choose(reason)}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={`Report for ${reason}`}
                accessibilityState={{ disabled: submitting, busy: submitting }}
              >
                <Text style={styles.reasonButtonText}>{reason}</Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => choose(null)}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Cancel report"
              accessibilityState={{ disabled: submitting }}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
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
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContainer: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.white,
    borderRadius: 20,
    maxHeight: '80%',
    overflow: 'hidden',
  },
  content: {
    padding: 24,
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: Colors.text,
    textAlign: 'center',
    marginBottom: 12,
  },
  description: {
    fontSize: 16,
    color: Colors.textSecondary || '#666',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  reasonButton: {
    width: '100%',
    minHeight: 50,
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  disabledButton: {
    opacity: 0.6,
  },
  reasonButtonText: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  cancelButton: {
    width: '100%',
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: Colors.textSecondary || '#666',
    fontSize: 16,
  },
});
