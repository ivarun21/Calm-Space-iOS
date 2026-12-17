import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, TouchableOpacity, Text, Modal, TextInput, FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import { supabase, SUPABASE_URL } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { mergePages, nextPageParam, pageRange } from '@/lib/pagination';
import { CommunityPost, PostComment } from '@/types/Community';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { filterBlockedContent } from '@/lib/userSafety';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { CommunityVideoPlayer } from '@/components/community/CommunityVideoPlayer';
import {
  friendlyCommunityMediaError,
  pickCommunityMedia,
  uploadCommunityMedia,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import {
  confirmOptimisticPost,
  makeOptimisticPost,
  makeOptimisticPostId,
  prependOptimisticPost,
  removeOptimisticPost,
  type CommunityPages,
} from '@/lib/communityOptimistic';
import { CommunityMediaPreview } from '@/components/community/CommunityMediaPreview';
import { isMatchingCommunityAccount, isOwnedCommunityPost, isConfirmedCommunityPostInsert, isConfirmedCommunityCommentInsert, isConfirmedCommunityPostDelete, getOwnedCommunityMediaPath, normalizeJoinedProfile } from '@/lib/communitySafety';
import { FIELD_LIMITS, validateCommunityComment, validateCommunityPost } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { BackButton } from '@/components/BackButton';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);


export default function BuddyConnect() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const viewerId = session?.user?.id ?? null;
  const accountRef = useRef(viewerId);
  accountRef.current = viewerId;
  const selectedPostRef = useRef<string | null>(null);
  const commentsRequest = useRef(0);
  const postingLock = useRef(false);
  const commentingLock = useRef(false);
  const deletingPosts = useRef(new Set<string>());
  const studentRegNo = profile?.id === viewerId && Number.isSafeInteger(profile.registration_number) &&
    profile.registration_number > 0 ? String(profile.registration_number) : '';

  const verifiedViewer = async (id: string): Promise<boolean> => {
    if (accountRef.current !== id) return false;
    try {
      const { data, error } = await supabase.auth.getUser();
      return !error && accountRef.current === id && isMatchingCommunityAccount(id, data.user?.id);
    } catch {
      return false;
    }
  };
  const [modalVisible, setModalVisible] = useState(false);
  const [draftOwnerId, setDraftOwnerId] = useState<string | null>(null);
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<CommunityMediaSelection | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [commentsOwnerId, setCommentsOwnerId] = useState<string | null>(null);

// ... inside BuddyConnect component
  const [selectedPostForComments, setSelectedPostForComments] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState('');

  const { blockedIds, block } = useBlockedUsers(viewerId);
  const { data: postPages, isLoading: loadingPosts, isError: postsError, refetch: refetchPosts, fetchNextPage, hasNextPage } = useInfiniteQuery({
    queryKey: ['community_posts', viewerId],
    enabled: Boolean(viewerId),
    initialPageParam: 0,
    getNextPageParam: (lastPage: CommunityPost[], allPages: CommunityPost[][]) => nextPageParam(lastPage.length, allPages.length),
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const id = viewerId;
      if (!id || !await verifiedViewer(id)) throw new Error('Community login required');
      const [from, to] = pageRange(pageParam);
      const { data, error } = await supabase.from('community_feed')
        .select('*').order('created_at', { ascending: false }).range(from, to);
      let rows: CommunityPost[];
      if (error) {
        const { data: legacy, error: fallbackError } = await supabase.from('community_post')
          .select('id, profile_id, user_id, content, media_url, media_type, created_at, profiles(profile_picture_index, type)')
          .order('created_at', { ascending: false }).range(from, to);
        if (fallbackError) throw new Error('Feed unavailable');
        rows = (legacy ?? []).map(p => {
          const author = normalizeJoinedProfile(p.profiles);
          return {
          id: p.id, author_id: p.profile_id || p.user_id,
          author_name: '',
          author_username: '',
          author_profile_pic: author?.profile_picture_index || 0,
          author_type: author?.type || 'STUDENT',
          content: p.content, media_url: p.media_url, media_type: p.media_type, created_at: p.created_at,
          };
        });
      } else {
        // Anonymous for students/peers: author name/username never
        // enter state here, even if the feed view returns them.
        rows = ((data ?? []) as CommunityPost[]).map(row => ({
          ...row, author_name: '', author_username: '',
        }));
      }
      if (!await verifiedViewer(id)) throw new Error('Community account changed');
      return rows;
    },
    staleTime: 1000 * 60 * 5,
  });

  const posts = mergePages(postPages?.pages ?? []);

  useEffect(() => {
    // Avoid keeping another signed-in user's drafts and comments.
    commentsRequest.current++;
    selectedPostRef.current = null;
    setModalVisible(false);
    setDraftOwnerId(null);
    setCommentsModalVisible(false);
    setCommentsOwnerId(null);
    setSelectedPostForComments(null);
    setComments([]);
    setNewComment('');
    setPostText('');
    setSelectedMedia(null);
  }, [viewerId]);

  useEffect(() => {
    if (!viewerId) return;
    const id = viewerId;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase.channel(uniqueChannelName('community_posts_' + id))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_post' },
        () => {
          if (accountRef.current !== id) return;
          if (refreshTimer) clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => {
            if (accountRef.current === id) {
              void queryClient.invalidateQueries({ queryKey: ['community_posts', id] });
            }
          }, 800);
        }).subscribe();
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [viewerId, queryClient]);

  const pickMedia = async () => {
    const id = viewerId;
    if (!id) return;
    try {
      const media = await pickCommunityMedia();
      if (media && await verifiedViewer(id)) setSelectedMedia(media);
    } catch (error) {
      if (accountRef.current === id) {
        Alert.alert('Media not added', friendlyCommunityMediaError(error));
      }
    }
  };

  const createPost = async () => {
    if (postingLock.current) return;
    const owner = viewerId;
    const media = selectedMedia;
    if (!owner || profile?.id !== owner || !studentRegNo) {
      Alert.alert('Account required', 'Please sign in again before creating a post.');
      return;
    }
    const checked = validateCommunityPost(postText);
    if (!checked.ok) {
      Alert.alert('Invalid post', checked.error);
      return;
    }
    const draft = checked.value;
    if (!draft && !media) {
      Alert.alert('Invalid post', 'Add text or media to your post.');
      return;
    }
    postingLock.current = true;
    // Close the composer immediately and show the post at the top of
    // the feed. The old flow kept the centred box on screen during
    // the 2-3s upload while the keyboard/layout resized around it,
    // which is what made it shake up and down.
    const tempId = makeOptimisticPostId();
    const optimistic = makeOptimisticPost({
      id: tempId,
      authorId: owner,
      // Anonymous for student/peer: no name ever enters the row.
      authorName: '',
      authorUsername: '',
      authorProfilePic: profile?.profile_picture_index ?? 0,
      authorType: profile?.type || 'STUDENT',
      content: draft,
      media,
    });
    queryClient.setQueryData<CommunityPages>(
      ['community_posts', owner],
      (data) => prependOptimisticPost(data, optimistic),
    );
    // Pehle box band (bina animation), phir keyboard aur draft saaf:
    // band hote box ka content badle to wo hilta dikhta hai.
    setModalVisible(false);
    Keyboard.dismiss();
    setIsPosting(true);
    setDraftOwnerId(null);
    setPostText('');
    setSelectedMedia(null);
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const mediaUrl = media
        ? await uploadCommunityMedia(media.uri, media.type, owner, verifiedViewer, media)
        : null;
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const createdAt = new Date().toISOString();
      const { data, error } = await supabase.from('community_post').insert([{
        profile_id: owner, user_id: studentRegNo,
        content: draft, media_url: mediaUrl, media_type: media?.type || null,
        created_at: createdAt,
      }]).select('id, profile_id').maybeSingle();
      if (error || !data || !isConfirmedCommunityPostInsert(data, owner)) {
        throw new Error('Post save not confirmed');
      }
      queryClient.setQueryData<CommunityPages>(
        ['community_posts', owner],
        (pages) => confirmOptimisticPost(pages, tempId, {
          ...optimistic, id: data.id, media_url: mediaUrl, created_at: createdAt,
        }),
      );
    } catch (error) {
      queryClient.setQueryData<CommunityPages>(
        ['community_posts', owner],
        (pages) => removeOptimisticPost(pages, tempId),
      );
      if (accountRef.current === owner) {
        // Draft restored in the composer, with the clear reason.
        setPostText(draft);
        setSelectedMedia(media);
        setDraftOwnerId(owner);
        setModalVisible(true);
        Alert.alert(
          'Post not saved',
          media
            ? `${friendlyCommunityMediaError(error)} Your draft is still available.`
            : 'Could not confirm the post was saved. Your draft is still available.',
        );
      }
    } finally {
      postingLock.current = false;
      if (accountRef.current === owner) setIsPosting(false);
    }
  };



  const fetchComments = async (postId: string) => {
    const owner = viewerId;
    const request = ++commentsRequest.current;
    setComments([]);
    if (!owner || selectedPostRef.current !== postId) return;
    try {
      if (!await verifiedViewer(owner)) return;
      // Latest 200 comments only, reversed back to oldest-first: a
      // viral post must not load and render thousands of rows.
      const { data, error } = await supabase.from('community_comments')
        .select('*').eq('post_id', postId)
        .order('created_at', { ascending: false }).limit(200);
      let next: PostComment[];
      if (error) {
        const { data: fallback, error: fbError } = await supabase.from('post_comment')
          .select('id, post_id, profile_id, content, created_at, profiles(profile_picture_index, type)')
          .eq('post_id', postId)
          .order('created_at', { ascending: false }).limit(200);
        if (fbError) throw new Error('Comments unavailable');
        next = [...(fallback ?? [])].reverse().map(c => {
          const author = normalizeJoinedProfile(c.profiles);
          return {
          id: c.id, post_id: c.post_id, author_id: c.profile_id,
          author_name: '',
          author_username: '',
          author_profile_pic: author?.profile_picture_index || 0,
          author_type: author?.type || 'STUDENT',
          content: c.content, created_at: c.created_at,
          isExpert: author?.type === 'EXPERT',
          };
        });
      } else {
        next = [...(data ?? [])].reverse().map(c => ({
          ...c, author_name: '', author_username: '',
          isExpert: c.author_type === 'EXPERT',
        }));
      }
      if (accountRef.current !== owner || commentsRequest.current !== request ||
          selectedPostRef.current !== postId || !await verifiedViewer(owner)) return;
      setComments(next);
    } catch {
      if (accountRef.current === owner && commentsRequest.current === request) {
        Alert.alert('Comments unavailable', 'Please try again.');
      }
    }
  };

  const addComment = async () => {
    if (commentingLock.current) return;
    const owner = viewerId;
    const postId = selectedPostRef.current;
    const draft = newComment;
    if (!owner || !postId || !studentRegNo || profile?.id !== owner) {
      Alert.alert('Account required', 'Please sign in again before commenting.');
      return;
    }
    const checked = validateCommunityComment(draft);
    if (!checked.ok) {
      Alert.alert('Invalid comment', checked.error);
      return;
    }
    commentingLock.current = true;
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const { data, error } = await supabase.from('post_comment').insert([{
        post_id: postId, profile_id: owner, user_id: studentRegNo,
        content: checked.value, created_at: new Date().toISOString(),
      }]).select('id, profile_id, post_id').maybeSingle();
      if (error || !isConfirmedCommunityCommentInsert(data, owner, postId)) {
        throw new Error('Comment save not confirmed');
      }
      if (accountRef.current !== owner || selectedPostRef.current !== postId) return;
      setNewComment(current => current === draft ? '' : current);
      void fetchComments(postId);
      void queryClient.invalidateQueries({ queryKey: ['community_posts', owner] });
    } catch {
      if (accountRef.current === owner) {
        Alert.alert('Comment not confirmed', 'Your draft is still available. Please try again.');
      }
    } finally {
      commentingLock.current = false;
    }
  };

  const deletePost = async (post: CommunityPost) => {
    const owner = viewerId;
    if (!isOwnedCommunityPost(post, owner)) {
      Alert.alert('Not permitted', 'You can only delete your own posts.');
      return;
    }
    Alert.alert('Delete Post', 'Are you sure you want to delete this post?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (!owner || deletingPosts.current.has(post.id)) return;
        deletingPosts.current.add(post.id);
        try {
          if (!await verifiedViewer(owner)) throw new Error('Account changed');
          // Delete an authenticated, owner-scoped post before media cleanup.
          // Server-side FK cascade and RLS must handle its associated comments.
          const { data, error } = await supabase.from('community_post')
            .delete().eq('id', post.id).eq('profile_id', owner)
            .select('id').maybeSingle();
          if (error || !isConfirmedCommunityPostDelete(data, post.id)) {
            throw new Error('Delete not confirmed');
          }
          let mediaCleaned = true;
          if (post.media_url) {
            const mediaPath = getOwnedCommunityMediaPath(post.media_url, owner, SUPABASE_URL);
            if (!mediaPath) {
              mediaCleaned = false;
            } else {
              try {
                const { error: cleanupError } = await supabase.storage.from('media').remove([mediaPath]);
                if (cleanupError) mediaCleaned = false;
              } catch {
                mediaCleaned = false;
              }
            }
          }
          if (accountRef.current === owner) {
            void queryClient.invalidateQueries({ queryKey: ['community_posts', owner] });
            Alert.alert('Post deleted', mediaCleaned
              ? 'Your post was deleted.'
              : 'Post deleted, but media cleanup could not be confirmed.');
          }
        } catch {
          if (accountRef.current === owner) {
            Alert.alert('Delete failed', 'Could not confirm that the post was deleted.');
          }
        } finally {
          deletingPosts.current.delete(post.id);
        }
      }},
    ]);
  };

  const openComments = (post: CommunityPost) => {
    if (!viewerId) return;
    setCommentsOwnerId(viewerId);
    selectedPostRef.current = post.id;
    commentsRequest.current++;
    setComments([]);
    setNewComment('');
    setSelectedPostForComments(post);
    setCommentsModalVisible(true);
    void fetchComments(post.id);
  };

  const closeComments = () => {
    setCommentsOwnerId(null);
    commentsRequest.current++;
    selectedPostRef.current = null;
    setCommentsModalVisible(false);
    setSelectedPostForComments(null);
    setComments([]);
    setNewComment('');
  };

  const visiblePosts = useMemo(
    () => filterBlockedContent(posts, blockedIds, viewerId),
    [posts, blockedIds, viewerId],
  );
  const visibleComments = filterBlockedContent(comments, blockedIds, viewerId);

  const [menuTarget, setMenuTarget] = useState<
    | { kind: 'post'; post: CommunityPost }
    | { kind: 'comment'; comment: PostComment }
    | null
  >(null);
  const openPostMenu = (post: CommunityPost) => {
    if (!viewerId) return;
    setMenuTarget({ kind: 'post', post });
  };
  const openCommentMenu = (comment: PostComment) => {
    if (!viewerId) return;
    setMenuTarget({ kind: 'comment', comment });
  };

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <View style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        backgroundColor: Colors.primary,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
      }}>
        <BackButton onPress={() => router.back()} style={{
            flexDirection: 'row',
            alignItems: 'center',
            padding: 8,
          }} accessibilityLabel="Go back" />
        
        <Text style={{
          fontSize: 20,
          fontWeight: 'bold',
          color: Colors.white,
          textAlign: 'center',
        }}>
          Community
        </Text>
        
        <TouchableOpacity
          style={{
            padding: 8,
          }}
          onPress={() => {
            if (!viewerId) return;
            setDraftOwnerId(viewerId);
            setModalVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Create new post"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="add" size={24} color={Colors.white} />
        </TouchableOpacity>
      </View>

      {/* Posts List */}
      <FlatList
        data={visiblePosts}
        onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
        onEndReachedThreshold={0.5}
        keyExtractor={(item) => item.id}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        renderItem={({ item }) => (
          <View style={{
            backgroundColor: Colors.surface,
            margin: 10,
            borderRadius: 15,
            padding: 15,
            shadowColor: Colors.shadow,
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 4,
            elevation: 3,
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginBottom: 10,
            }}>
              <Image
                source={profilePics[item.author_profile_pic || 0] ?? profilePics[0]}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  marginRight: 10,
                  borderWidth: 2,
                  borderColor: Colors.primary,
                }}
              />
              <View style={{ flex: 1 }}>
                <Text style={{
                  fontSize: 12,
                  color: Colors.textSecondary,
                }} numberOfLines={1}>
                  {new Date(item.created_at).toLocaleDateString()} • {new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </View>
              {item.pending ? null : item.author_id === session?.user?.id ? (
                <TouchableOpacity
                  style={{
                    padding: 8,
                    borderRadius: 20,
                    backgroundColor: Colors.error,
                  }}
                  onPress={() => deletePost(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete your post"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="trash" size={16} color={Colors.white} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={{ padding: 8, borderRadius: 20 }}
                  onPress={() => openPostMenu(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Report or block this post's author"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {item.pending && (
              <Text style={{
                alignSelf: 'flex-start',
                backgroundColor: Colors.sunGlowSoft,
                color: Colors.primaryDeep,
                fontSize: 12,
                fontWeight: '700',
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
                overflow: 'hidden',
                marginBottom: 8,
              }}>
                Posting...
              </Text>
            )}

            {item.content && (
              <Text style={{
                fontSize: 16,
                color: Colors.text,
                marginBottom: 10,
                lineHeight: 22,
              }}>
                {item.content}
              </Text>
            )}

            {item.media_url && (
              <View style={{ marginBottom: 10 }}>
                {item.media_type === 'image' ? (
                  <Image
                    source={{ uri: item.media_url }}
                    style={{
                      width: '100%',
                      height: 200,
                      borderRadius: 10,
                    }}
                    resizeMode="cover"
                  />
                ) : (
                  <CommunityVideoPlayer uri={item.media_url} />
                )}
              </View>
            )}

            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: 8,
                backgroundColor: Colors.background,
                borderRadius: 8,
                alignSelf: 'flex-start',
              }}
              onPress={() => openComments(item)}
              accessibilityRole="button"
              accessibilityLabel="View comments"
            >
              <Ionicons name="chatbubble-outline" size={16} color={Colors.primary} />
              <Text style={{
                marginLeft: 5,
                color: Colors.primary,
                fontSize: 14,
                fontWeight: '600',
              }}>
                Comments
              </Text>
            </TouchableOpacity>
          </View>
        )}
        ListEmptyComponent={
          postsError && !loadingPosts ? (
            <View style={{
              alignItems: 'center',
              padding: 50,
            }}>
              <Text style={{
                color: Colors.textSecondary,
                fontSize: 16,
                textAlign: 'center',
                marginBottom: 16,
              }}>
                Could not load posts. Check your connection and try again.
              </Text>
              <TouchableOpacity
                style={{
                  backgroundColor: Colors.primary,
                  paddingHorizontal: 24,
                  paddingVertical: 12,
                  borderRadius: 10,
                }}
                onPress={() => void refetchPosts()}
                accessibilityRole="button"
                accessibilityLabel="Retry loading posts"
              >
                <Text style={{ color: Colors.white, fontSize: 16, fontWeight: '600' }}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : loadingPosts ? (
            <View style={{
              alignItems: 'center',
              padding: 50,
            }}>
              <Text style={{
                color: Colors.textSecondary,
                fontSize: 16,
              }}>
                Loading posts...
              </Text>
            </View>
          ) : (
            <View style={{
              alignItems: 'center',
              padding: 50,
            }}>
              <Text style={{
                color: Colors.textSecondary,
                fontSize: 16,
              }}>
                No posts yet. Be the first to share!
              </Text>
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: 20 }}
      />

      <Modal
        animationType="none"
        transparent={true}
        visible={modalVisible && Boolean(viewerId) && draftOwnerId === viewerId}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: Colors.surface,
            borderRadius: 20,
            padding: 20,
            width: '90%',
            maxWidth: 500,
          }}>
            <Text style={{
              fontSize: 18,
              fontWeight: 'bold',
              color: Colors.text,
              marginBottom: 20,
              textAlign: 'center',
            }}>
              Create New Post
            </Text>
            
            <TextInput
              style={{
                borderWidth: 1,
                borderColor: Colors.border,
                borderRadius: 10,
                padding: 15,
                fontSize: 16,
                color: Colors.text,
                minHeight: 100,
                textAlignVertical: 'top',
                marginBottom: 20,
              }}
              placeholder="Share your thoughts..."
              placeholderTextColor={Colors.textSecondary}
              multiline
              value={postText}
              onChangeText={setPostText}
              maxLength={FIELD_LIMITS.communityPost}
            />
            
            {selectedMedia && (
              <CommunityMediaPreview
                media={selectedMedia}
                onRemove={() => setSelectedMedia(null)}
                disabled={isPosting}
              />
            )}
            
            <View style={{
              alignItems: 'center',
              marginBottom: 30,
            }}>
              <TouchableOpacity
                style={{
                  alignItems: 'center',
                  padding: 20,
                  backgroundColor: Colors.background,
                  borderRadius: 15,
                  width: '60%',
                }}
                onPress={() => pickMedia()}
              >
                <Ionicons name="images" size={32} color={Colors.primary} />
                <Text style={{
                  color: Colors.primary,
                  fontSize: 16,
                  fontWeight: '600',
                  marginTop: 8,
                }}>
                  Add Photo/Video
                </Text>
                <Text style={{
                  color: Colors.textSecondary,
                  fontSize: 12,
                  marginTop: 3,
                  textAlign: 'center',
                }}>
                  Photo up to 10 MB • Video up to 50 MB, 3 minutes
                </Text>
              </TouchableOpacity>
            </View>
            
            <View style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}>
              <TouchableOpacity
                style={{
                  backgroundColor: Colors.background,
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 10,
                  flex: 1,
                  marginRight: 10,
                  alignItems: 'center',
                }}
                onPress={() => setModalVisible(false)}
              >
                <Text style={{
                  color: Colors.text,
                  fontSize: 16,
                  fontWeight: '600',
                }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={{
                  backgroundColor: Colors.primary,
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 10,
                  flex: 1,
                  marginLeft: 10,
                  alignItems: 'center',
                  opacity: isPosting ? 0.6 : 1,
                }}
                onPress={createPost}
                disabled={isPosting}
              >
                <Text style={{
                  color: Colors.white,
                  fontSize: 16,
                  fontWeight: '600',
                }}>
                  {isPosting ? 'Posting...' : 'Post'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Comments Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={commentsModalVisible && Boolean(viewerId) && commentsOwnerId === viewerId}
        onRequestClose={closeComments}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(53,33,94,0.45)' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={{
            flex: 1,
            marginTop: HEADER_TOP_PADDING,
            backgroundColor: Colors.surface,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 20,
              borderBottomWidth: 1,
              borderBottomColor: Colors.border,
            }}>
              <Text style={{
                fontSize: 18,
                fontWeight: 'bold',
                color: Colors.text,
              }}>
                Comments
              </Text>
              <TouchableOpacity
                onPress={closeComments}
                style={{ padding: 5 }}
                accessibilityRole="button"
                accessibilityLabel="Close comments"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={24} color={Colors.text} />
              </TouchableOpacity>
            </View>

            {selectedPostForComments && (
              <View style={{
                padding: 20,
                borderBottomWidth: 1,
                borderBottomColor: Colors.border,
              }}>
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 10,
                }}>
                  <Image
                    source={profilePics[selectedPostForComments.author_profile_pic || 0] ?? profilePics[0]}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 15,
                      marginRight: 10,
                      borderWidth: 1,
                      borderColor: Colors.primary,
                    }}
                  />
                  <Text style={{
                    fontSize: 12,
                    color: Colors.textSecondary,
                  }}>
                    {new Date(selectedPostForComments.created_at).toLocaleDateString()} • {new Date(selectedPostForComments.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
                {selectedPostForComments.content && (
                  <Text style={{
                    fontSize: 14,
                    color: Colors.text,
                    lineHeight: 20,
                  }}>
                    {selectedPostForComments.content}
                  </Text>
                )}
              </View>
            )}

            <FlatList
              data={visibleComments}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <View style={{
                  padding: 15,
                  borderBottomWidth: 1,
                  borderBottomColor: Colors.background,
                  backgroundColor: item.isExpert ? '#F3ECFB' : Colors.surface,
                }}>
                  <View style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginBottom: 5,
                  }}>
                    <Image
                      source={profilePics[item.author_profile_pic || 0] ?? profilePics[0]}
                      style={{
                        width: 25,
                        height: 25,
                        borderRadius: 12.5,
                        marginRight: 8,
                        borderWidth: 1,
                        borderColor: item.isExpert ? '#8A72D6' : Colors.secondary,
                      }}
                    />
                    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                      <Text style={{
                        fontSize: 12,
                        color: Colors.textSecondary,
                      }} numberOfLines={1}>
                        {new Date(item.created_at).toLocaleDateString()} • {new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <Text style={{
                      fontSize: 14,
                      color: Colors.text,
                      lineHeight: 18,
                      marginLeft: 33,
                      flex: 1,
                    }}>
                      {item.content}
                    </Text>
                    {item.author_id !== viewerId && (
                      <TouchableOpacity
                        style={{ padding: 6 }}
                        onPress={() => openCommentMenu(item)}
                        accessibilityRole="button"
                        accessibilityLabel="Report or block this comment's author"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="ellipsis-horizontal" size={18} color={Colors.textSecondary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
              ListEmptyComponent={
                <View style={{
                  padding: 20,
                  alignItems: 'center',
                }}>
                  <Text style={{
                    color: Colors.textSecondary,
                    fontSize: 14,
                  }}>
                    No comments yet. Be the first to comment!
                  </Text>
                </View>
              }
              contentContainerStyle={{ flexGrow: 1 }}
            />

            <View style={{
              flexDirection: 'row',
              padding: 15,
              borderTopWidth: 1,
              borderTopColor: Colors.border,
              backgroundColor: Colors.surface,
            }}>
              <TextInput
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  borderRadius: 20,
                  paddingHorizontal: 15,
                  paddingVertical: 10,
                  fontSize: 14,
                  color: Colors.text,
                  marginRight: 10,
                  maxHeight: 80,
                }}
                placeholder="Write a comment..."
                placeholderTextColor={Colors.textSecondary}
                value={newComment}
                onChangeText={setNewComment}
                maxLength={FIELD_LIMITS.communityComment}
                multiline
              />
              <TouchableOpacity
                style={{
                  backgroundColor: Colors.primary,
                  borderRadius: 20,
                  paddingHorizontal: 20,
                  paddingVertical: 10,
                  minHeight: 44,
                  minWidth: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                onPress={addComment}
                accessibilityRole="button"
                accessibilityLabel="Send comment"
              >
                <Ionicons name="send" size={16} color={Colors.white} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <PostMenuSheet
        visible={menuTarget !== null}
        title={menuTarget?.kind === 'comment' ? 'Comment options' : 'Post options'}
        onClose={() => setMenuTarget(null)}
        actions={menuTarget && viewerId ? [
          {
            key: 'report',
            label: menuTarget.kind === 'comment' ? 'Report comment' : 'Report post',
            icon: 'flag-outline',
            onPress: () => promptReport(menuTarget.kind === 'comment'
              ? { reporterId: viewerId, targetType: 'comment', targetId: menuTarget.comment.id, reportedUserId: menuTarget.comment.author_id }
              : { reporterId: viewerId, targetType: 'post', targetId: menuTarget.post.id, reportedUserId: menuTarget.post.author_id }),
          },
          {
            key: 'block', label: 'Block author', icon: 'ban-outline', destructive: true,
            onPress: () => promptBlock(
              'this user',
              () => { void block(menuTarget.kind === 'comment' ? menuTarget.comment.author_id : menuTarget.post.author_id); },
            ),
          },
        ] : []}
      />
      <ReportReasonHost />
    </View>
  );
}
