import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CommunityPost } from '@/types/Community';
import { formatRelativeTime } from '@/lib/utils';
import { profilePics } from '@/constants/ProfilePhotos';
import { CommunityVideoPlayer } from '@/components/community/CommunityVideoPlayer';

interface CommunityPostCardProps {
  post: CommunityPost;
  onCommentsPress: (post: CommunityPost) => void;
  onDeletePress: (post: CommunityPost) => void;
  /** Expert community jaisa: author tap par detail popup. */
  onAuthorPress?: (post: CommunityPost) => void;
  onMessagePress?: (post: CommunityPost) => void;
  blocked?: boolean;
  onToggleBlockPress?: (post: CommunityPost) => void;
}

export const CommunityPostCard: React.FC<CommunityPostCardProps> = React.memo(({
  post,
  onCommentsPress,
  onDeletePress,
  onAuthorPress,
  onMessagePress,
  blocked,
  onToggleBlockPress,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  // Broken/expired media URLs fall back to a placeholder instead of a blank box.
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!post.media_url && failedMediaUri === post.media_url;
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.authorBtn}
          onPress={() => onAuthorPress?.(post)}
          disabled={!onAuthorPress}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${post.author_username}`}
        >
          <Image
            source={profilePics[post.author_profile_pic ?? 0] ?? profilePics[0]}
            style={styles.avatar}
            accessible={false}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.username} numberOfLines={1}>{post.author_username}</Text>
            <Text style={styles.time} numberOfLines={1}>
              {post.author_type ? `${post.author_type} \u00b7 ` : ''}{formatRelativeTime(post.created_at)}
            </Text>
          </View>
        </TouchableOpacity>
        {!post.pending && (
        <TouchableOpacity
          onPress={() => setMenuOpen((open) => !open)}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={`Post options for ${post.author_username}`}
          accessibilityState={{ expanded: menuOpen }}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#7452C2" />
        </TouchableOpacity>
        )}
      </View>

      {menuOpen && (
        <View style={styles.menu}>
          {onMessagePress && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => { setMenuOpen(false); onMessagePress(post); }}
              accessibilityRole="button"
              accessibilityLabel={`Message ${post.author_username}`}
            >
              <Ionicons name="chatbubble-outline" size={18} color="#7452C2" />
              <Text style={styles.menuText}>Message</Text>
            </TouchableOpacity>
          )}
          {onToggleBlockPress && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => { setMenuOpen(false); onToggleBlockPress(post); }}
              accessibilityRole="button"
              accessibilityLabel={blocked ? `Unblock ${post.author_username}` : `Block ${post.author_username}`}
            >
              <Ionicons name={blocked ? 'checkmark-circle-outline' : 'ban-outline'} size={18} color="#C94F6D" />
              <Text style={[styles.menuText, { color: '#C94F6D' }]}>{blocked ? 'Unblock User' : 'Block User'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => { setMenuOpen(false); onDeletePress(post); }}
            accessibilityRole="button"
            accessibilityLabel={`Delete post by ${post.author_username}`}
          >
            <Ionicons name="trash-outline" size={18} color="#C94F6D" />
            <Text style={[styles.menuText, { color: '#C94F6D' }]}>Delete Post</Text>
          </TouchableOpacity>
        </View>
      )}

      {post.pending && <Text style={styles.pendingChip}>Posting...</Text>}

      {post.content && (
        <Text style={styles.content}>{post.content}</Text>
      )}

      {post.media_url && (
        <View style={styles.mediaContainer}>
          {post.media_type === 'image' && !mediaFailed ? (
            <Image
              source={{ uri: post.media_url }}
              style={styles.media}
              resizeMode="cover"
              onError={() => setFailedMediaUri(post.media_url ?? null)}
              accessibilityLabel="Post image"
            />
          ) : post.media_type === 'image' ? (
            <View style={styles.videoPlaceholder} accessibilityLabel="Post image could not be loaded">
              <Ionicons name="image-outline" size={48} color="white" />
              <Text style={styles.videoText}>Image unavailable</Text>
            </View>
          ) : (
            <CommunityVideoPlayer uri={post.media_url} style={styles.video} />
          )}
        </View>
      )}

      <TouchableOpacity
        style={styles.commentsBtn}
        onPress={() => onCommentsPress(post)}
        accessibilityRole="button"
        accessibilityLabel={`View comments on post by ${post.author_username}`}
      >
        <Ionicons name="chatbubble-outline" size={16} color="#A589E8" />
        <Text style={styles.commentsText}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    margin: 10,
    borderRadius: 15,
    padding: 15,
  },
  authorBtn: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', minHeight: 44,
  },
  menu: {
    backgroundColor: '#F7F2FC', borderRadius: 12, padding: 6, marginBottom: 10,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48,
    paddingHorizontal: 12, borderRadius: 8,
  },
  menuText: { color: '#35215E', fontSize: 15, fontWeight: '600' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
    borderWidth: 2,
    borderColor: '#A589E8',
  },
  username: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#35215E',
  },
  time: {
    fontSize: 12,
    color: '#5F4B8B',
  },
  deleteBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  content: {
    fontSize: 16,
    color: '#35215E',
    marginBottom: 10,
    lineHeight: 22,
  },
  mediaContainer: {
    marginBottom: 10,
  },
  media: {
    width: '100%',
    aspectRatio: 16 / 10,
    maxHeight: 320,
    borderRadius: 10,
  },
  videoPlaceholder: {
    width: '100%',
    aspectRatio: 16 / 10,
    maxHeight: 320,
    backgroundColor: '#000',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoText: {
    color: 'white',
    marginTop: 10,
    fontSize: 14,
  },
  pendingChip: {
    alignSelf: 'flex-start', backgroundColor: '#FBEFC4', color: '#5C389E',
    fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999, overflow: 'hidden', marginBottom: 8,
  },
  video: { aspectRatio: 16 / 10, height: undefined, maxHeight: 320, borderRadius: 10 },
  commentsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#F3EEFF',
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 5,
  },
  commentsText: {
    marginLeft: 5,
    color: '#A589E8',
    fontSize: 14,
    fontWeight: '600',
  },
});
