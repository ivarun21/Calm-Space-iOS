import React, { useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import type { CommunityPost as CommunityPostType } from '@/types/Community';
import { CommunityVideoPlayer } from '@/components/community/CommunityVideoPlayer';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { authorRoleLabel } from '@/lib/expertCommunityAuthor';

const CommunityPost = React.memo(({ item, isOwnPost, onDeletePost, onOpenComments, onOpenPostMenu, onOpenAuthor }: {
  item: CommunityPostType;
  isOwnPost: boolean;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onOpenAuthor: (post: CommunityPostType) => void;
  onEndReached?: () => void;
}) => {
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!item.media_url && failedMediaUri === item.media_url;
  const isVideo = item.media_type === 'video' ||
    (!item.media_type && /\.(mp4|mov|webm)(\?|$)/i.test(item.media_url ?? ''));
  // Expert community shows who posted: name, user type and date/time.
  // Student/peer community stays anonymous.
  const when = new Date(item.created_at);
  const dateTime = Number.isNaN(when.getTime()) ? '' :
    `${when.toLocaleDateString()} • ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return (
    <View style={styles.postCard}>
      <View style={styles.postHeader}>
        <TouchableOpacity
          style={styles.authorPress}
          onPress={() => onOpenAuthor(item)}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${item.author_name || 'this user'}`}
        >
          <Image source={profilePics[item.author_profile_pic ?? 0] ?? profilePics[0]} style={styles.avatar} accessible={false} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.authorName} numberOfLines={1}>{item.author_name || 'User'}</Text>
            <Text style={styles.time} numberOfLines={1}>
              {authorRoleLabel(item.author_type)}{dateTime ? ` • ${dateTime}` : ''}
            </Text>
          </View>
        </TouchableOpacity>
        {item.pending ? null : isOwnPost ? (
          <TouchableOpacity
            onPress={() => onDeletePost(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Delete your post"
          >
            <Ionicons name="trash" size={20} color={Colors.error} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => onOpenPostMenu(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Post options"
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {!!item.pending && <Text style={styles.pendingChip}>Posting...</Text>}
      {!!item.content && <Text style={styles.content}>{item.content}</Text>}

      {!!item.media_url && isVideo && (
        <CommunityVideoPlayer uri={item.media_url} style={styles.video} />
      )}
      {!!item.media_url && !isVideo && !mediaFailed && (
        <Image
          source={{ uri: item.media_url }}
          style={styles.media}
          resizeMode="cover"
          onError={() => setFailedMediaUri(item.media_url)}
          accessibilityLabel="Post image"
        />
      )}
      {!!item.media_url && !isVideo && mediaFailed && (
        <View style={styles.mediaFallback} accessibilityLabel="Post image could not be loaded">
          <Ionicons name="image-outline" size={40} color={Colors.textSecondary} />
          <Text style={styles.mediaFallbackText}>Image unavailable</Text>
        </View>
      )}

      <TouchableOpacity
        style={styles.commentButton}
        onPress={() => onOpenComments(item)}
        accessibilityRole="button"
        accessibilityLabel="View comments on this post"
      >
        <Ionicons name="chatbubble-outline" size={16} color={Colors.primary} />
        <Text style={styles.commentText}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
});

interface ExpertCommunityTabProps {
  posts: CommunityPostType[];
  loadingPosts: boolean;
  currentUserId: string | null;
  onAddPost: () => void;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onOpenAuthor: (post: CommunityPostType) => void;
  onEndReached?: () => void;
}

export const ExpertCommunityTab = ({
  posts,
  loadingPosts,
  currentUserId,
  onAddPost,
  onDeletePost,
  onOpenComments,
  onOpenPostMenu,
  onOpenAuthor,
  onEndReached
}: ExpertCommunityTabProps) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <View style={[styles.header, { paddingTop: Math.max(50, insets.top + 15) }]}>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Expert Community</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={onAddPost}
          accessibilityRole="button"
          accessibilityLabel="Create post"
        >
          <Ionicons name="add" size={28} color={Colors.white} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={posts}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        keyExtractor={(item, index) => String(item.id ?? index)}
        renderItem={({ item }) => (
          <CommunityPost
            item={item}
            isOwnPost={Boolean(currentUserId) && item.author_id === currentUserId}
            onDeletePost={onDeletePost}
            onOpenComments={onOpenComments}
            onOpenPostMenu={onOpenPostMenu}
            onOpenAuthor={onOpenAuthor}
          />
        )}
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE + insets.bottom, flexGrow: 1 }}
        ListEmptyComponent={
          loadingPosts ? (
            <View style={styles.emptyWrap}>
              <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading posts" />
              <Text style={styles.emptyText}>Loading...</Text>
            </View>
          ) : (
            <Text style={styles.emptyText}>No posts yet</Text>
          )
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 50, paddingBottom: 15, backgroundColor: Colors.primary },
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: Colors.white, flex: 1, minWidth: 0, marginRight: 8 },
  addButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', padding: 8 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  postCard: { backgroundColor: Colors.surface, marginHorizontal: 16, marginTop: 12, borderRadius: 16, padding: 16, elevation: 2, borderWidth: 1, borderColor: Colors.border, shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 6 },
  postHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  authorPress: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 0 },
  authorName: { fontSize: 15, fontWeight: 'bold', color: Colors.text },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10, borderWidth: 2, borderColor: Colors.primary },
  time: { fontSize: 12, color: Colors.textSecondary },
  content: { fontSize: 15, color: Colors.text, lineHeight: 21, marginBottom: 12 },
  pendingChip: { alignSelf: 'flex-start', backgroundColor: Colors.sunGlowSoft, color: Colors.primaryDeep, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', marginBottom: 8 },
  media: { width: '100%', aspectRatio: 16 / 10, maxHeight: 320, borderRadius: 10, marginBottom: 10 },
  video: { aspectRatio: 16 / 10, height: undefined, maxHeight: 320, marginBottom: 10 },
  mediaFallback: { width: '100%', aspectRatio: 16 / 10, maxHeight: 320, borderRadius: 10, marginBottom: 10, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' },
  mediaFallbackText: { color: Colors.textSecondary, marginTop: 8, fontSize: 14 },
  commentButton: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: Colors.background, borderRadius: 12, alignSelf: 'flex-start' },
  commentText: { marginLeft: 5, color: Colors.primary, fontSize: 14, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 50, gap: 10 },
  emptyText: { textAlign: 'center', marginTop: 50, color: Colors.textSecondary, paddingHorizontal: 20 }
});
