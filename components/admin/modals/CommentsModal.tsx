import React, { useRef } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, TextInput, StyleSheet, KeyboardAvoidingView, Platform, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PostComment, CommunityPost } from '@/types/Community';
import { formatRelativeTime } from '@/lib/utils';
import { FIELD_LIMITS, validateCommunityComment } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { profilePics } from '@/constants/ProfilePhotos';

interface CommentsModalProps {
  visible: boolean;
  post: CommunityPost | null;
  comments: PostComment[];
  newComment: string;
  onClose: () => void;
  onNewCommentChange: (text: string) => void;
  onAddComment: () => void;
  onDeleteComment: (id: string) => void;
  /** When set, the delete action shows only on this user's comments.
   * Omitted for admin moderation, where every comment can be removed. */
  currentUserId?: string | null;
  /** Expert view: hide commenter name/role, show only photo and date/time. */
  anonymous?: boolean;
}

export const CommentsModal: React.FC<CommentsModalProps> = ({
  visible,
  post,
  comments,
  newComment,
  onClose,
  onNewCommentChange,
  onAddComment,
  onDeleteComment,
  currentUserId,
  anonymous = false
}) => {
  const insets = useSafeAreaInsets();
  // A fast double-tap must not post/delete the same comment twice.
  const sendingRef = useRef(false);
  const deletingRef = useRef<Set<string>>(new Set());
  if (!post) return null;

  const handleAddComment = () => {
    if (sendingRef.current) return;
    const checked = validateCommunityComment(newComment);
    if (!checked.ok) {
      Alert.alert('Invalid comment', checked.error);
      return;
    }
    sendingRef.current = true;
    onAddComment();
    setTimeout(() => { sendingRef.current = false; }, 1000);
  };
  const handleDeleteComment = (id: string) => {
    if (deletingRef.current.has(id)) return;
    deletingRef.current.add(id);
    onDeleteComment(id);
    setTimeout(() => deletingRef.current.delete(id), 1500);
  };

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.container, { paddingBottom: 20 + insets.bottom }]}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>Comments</Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Close comments"
            >
              <Ionicons name="close" size={28} color="#7452C2" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            {comments.length === 0 ? (
              <Text style={styles.emptyText}>No comments yet</Text>
            ) : (
              comments.map((comment) => (
                <View key={comment.id} style={styles.commentItem}>
                  <View style={styles.commentHeader}>
                    {anonymous && (
                      <Image source={profilePics[comment.author_profile_pic ?? 0] ?? profilePics[0]} style={styles.commentAvatar} accessible={false} />
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {anonymous ? (
                        <Text style={styles.commentTime}>
                          {new Date(comment.created_at).toLocaleDateString()} • {new Date(comment.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </Text>
                      ) : (
                        <>
                          <Text style={styles.commentUser} numberOfLines={1}>{comment.author_username}</Text>
                          <Text style={styles.commentLabel}>{comment.author_type}</Text>
                          <Text style={styles.commentTime}>{formatRelativeTime(comment.created_at)}</Text>
                        </>
                      )}
                    </View>
                    {(currentUserId === undefined || comment.author_id === currentUserId) && (
                    <TouchableOpacity
                      onPress={() => handleDeleteComment(comment.id)}
                      style={styles.trashBtn}
                      accessibilityRole="button"
                      accessibilityLabel={anonymous ? 'Delete comment' : `Delete comment by ${comment.author_username}`}
                    >
                      <Ionicons name="trash" size={16} color="#C94F6D" />
                    </TouchableOpacity>
                    )}
                  </View>
                  <Text style={styles.commentContent}>{comment.content}</Text>
                </View>
              ))
            )}
          </ScrollView>

          <View style={styles.inputContainer}>
            <TextInput
              style={styles.input}
              placeholder="Add a comment..."
              placeholderTextColor="#8B7BB5"
              value={newComment}
              onChangeText={onNewCommentChange}
              maxLength={FIELD_LIMITS.communityComment}
              multiline
              accessibilityLabel="Add a comment"
            />
            <TouchableOpacity
              onPress={handleAddComment}
              disabled={!newComment.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send comment"
              accessibilityState={{ disabled: !newComment.trim() }}
              style={[
                styles.sendBtn,
                !newComment.trim() && styles.disabledSendBtn
              ]}
            >
              <Ionicons name="send" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(53,33,94,0.45)',
  },
  container: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '85%',
  },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
  },
  scroll: {
    flexShrink: 1,
    marginBottom: 15,
  },
  emptyText: {
    color: '#5F4B8B',
    textAlign: 'center',
    paddingVertical: 20,
  },
  commentItem: {
    backgroundColor: '#F7F2FC',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  commentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  commentAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10 },
  commentUser: {
    color: '#35215E',
    fontWeight: 'bold',
    fontSize: 14,
  },
  commentLabel: {
    color: '#7452C2',
    fontSize: 11,
    fontWeight: '600',
  },
  commentTime: {
    color: '#8B7BB5',
    fontSize: 11,
  },
  trashBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 5,
  },
  commentContent: {
    color: '#35215E',
    marginTop: 8,
    lineHeight: 20,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2D5F0',
    padding: 8,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 120,
    textAlignVertical: 'center',
    color: '#35215E',
    padding: 10,
    fontSize: 14,
  },
  sendBtn: {
    backgroundColor: '#7452C2',
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 8,
    marginLeft: 8,
  },
  disabledSendBtn: {
    backgroundColor: '#E2D5F0',
  },
  trashIcon: {
    padding: 5,
  }
});
