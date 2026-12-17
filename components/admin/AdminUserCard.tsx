import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { AdminUser } from '@/types/Admin';

interface AdminUserCardProps {
  user: AdminUser;
  onChangeTypePress: (user: AdminUser) => void;
  onRemoveAuthenticatorPress?: (user: AdminUser) => void;
  removingAuthenticator?: boolean;
  /** Sirf tabhi button dikhe jab is user ne authenticator setup kiya ho. */
  hasAuthenticator?: boolean;
  blocked?: boolean;
  onToggleBlockPress?: (user: AdminUser) => void;
}

export const AdminUserCard: React.FC<AdminUserCardProps> = ({
  user, onChangeTypePress, onRemoveAuthenticatorPress, removingAuthenticator, hasAuthenticator, blocked, onToggleBlockPress,
}) => {
  const getTypeColor = (type: string) => {
    switch (type) {
      case 'STUDENT': return '#7452C2';
      case 'EXPERT': return '#8A72D6';
      case 'PEER': return '#A589E8';
      default: return '#A589E8';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return '#7FB894';
      case 'pending': return '#CB933A';
      default: return '#C94F6D';
    }
  };

  return (
    <View style={[styles.card, { borderLeftColor: user.request_status ? getStatusColor(user.request_status) : getTypeColor(user.type) }]}>
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
          <Text style={styles.userName} numberOfLines={2}>{user.name}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <View style={[styles.badge, { backgroundColor: getTypeColor(user.type) }]}>
            <Text style={styles.badgeText}>{user.type}</Text>
          </View>
          {user.request_status && (
            <View style={[styles.statusBadge, { backgroundColor: getStatusColor(user.request_status) }]}>
              <Text style={styles.statusText}>{user.request_status.toUpperCase()}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.detailsSection}>
        <Text style={styles.sectionTitle}>Registration</Text>
        <View style={styles.row}>
          <View style={styles.col}>
            <Text style={styles.label}>REG. NUMBER</Text>
            <Text style={styles.value} numberOfLines={2}>{user.reg_no || 'N/A'}</Text>
          </View>
          <View style={styles.col}>
            <Text style={styles.label}>PHONE</Text>
            <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{user.phone || 'N/A'}</Text>
          </View>
        </View>

        <View style={{ marginTop: 12 }}>
            <Text style={styles.sectionTitle}>Contact</Text>
            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.label}>EMAIL</Text>
                <Text style={styles.value} numberOfLines={2}>{user.email || 'N/A'}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>COURSE</Text>
                <Text style={styles.value} numberOfLines={2}>{user.course || 'N/A'}</Text>
              </View>
            </View>
        </View>

        <TouchableOpacity
          style={styles.changeTypeButton}
          onPress={() => onChangeTypePress(user)}
          accessibilityRole="button"
          accessibilityLabel={`Change user type for ${user.name}, currently ${user.type}`}
        >
          <Text style={styles.changeTypeText}>Change User Type</Text>
          <View style={styles.currentTypeBadge}>
            <Text style={styles.currentTypeText}>Current: {user.type}</Text>
          </View>
        </TouchableOpacity>

        {onToggleBlockPress && user.type !== 'ADMIN' && (
          <TouchableOpacity
            style={styles.blockButton}
            onPress={() => onToggleBlockPress(user)}
            accessibilityRole="button"
            accessibilityLabel={blocked ? `Unblock ${user.name}` : `Block ${user.name}`}
          >
            <Text style={styles.blockText}>{blocked ? 'Unblock User' : 'Block User'}</Text>
          </TouchableOpacity>
        )}

        {onRemoveAuthenticatorPress && hasAuthenticator && user.type !== 'ADMIN' && (
          <TouchableOpacity
            style={[styles.removeAuthenticatorButton, removingAuthenticator && { opacity: 0.6 }]}
            onPress={() => onRemoveAuthenticatorPress(user)}
            disabled={removingAuthenticator}
            accessibilityRole="button"
            accessibilityLabel={`Remove authenticator for ${user.name}`}
            accessibilityState={{ disabled: Boolean(removingAuthenticator), busy: Boolean(removingAuthenticator) }}
          >
            <Text style={styles.removeAuthenticatorText}>
              {removingAuthenticator ? 'Removing...' : 'Remove Authenticator'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 4,
    elevation: 3,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  userName: {
    color: '#35215E',
    fontWeight: 'bold',
    fontSize: 20,
    marginBottom: 2,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 8,
  },
  badgeText: {
    color: 'white',
    fontSize: 13,
    fontWeight: 'bold',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    color: 'white',
    fontSize: 11,
    fontWeight: 'bold',
  },
  detailsSection: {
    backgroundColor: '#F7F2FC',
    borderRadius: 10,
    padding: 14,
  },
  sectionTitle: {
    color: '#5C389E',
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  col: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  label: {
    color: '#5F4B8B',
    fontSize: 11,
    marginBottom: 2,
  },
  value: {
    color: '#35215E',
    fontSize: 14,
    fontWeight: 'bold',
  },
  changeTypeButton: {
    backgroundColor: '#7452C2',
    minHeight: 48,
    flexWrap: 'wrap',
    rowGap: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeTypeText: {
    color: 'white',
    fontSize: 14,
    fontWeight: 'bold',
    marginRight: 8,
    flexShrink: 1,
  },
  currentTypeBadge: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  currentTypeText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  blockButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#C94F6D',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockText: {
    color: '#C94F6D',
    fontSize: 14,
    fontWeight: 'bold',
  },
  removeAuthenticatorButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#C94F6D',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeAuthenticatorText: {
    color: '#C94F6D',
    fontSize: 14,
    fontWeight: 'bold',
  },
});
