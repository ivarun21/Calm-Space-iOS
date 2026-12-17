import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import { CommunityPost, PostComment } from '@/types/Community';
import {
  friendlyCommunityMediaError,
  uploadCommunityMedia,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import {
  confirmPostInList,
  makeOptimisticPost,
  makeOptimisticPostId,
  prependPostToList,
  removePostFromList,
} from '@/lib/communityOptimistic';
import { Alert } from '@/lib/appAlert';
import { mergePages, pageRange, PAGE_SIZE } from '@/lib/pagination';
import {
  isValidAdminCommunityPost,
  isValidAdminCommunityComment,
  isConfirmedCommunityWrite,
  isConfirmedCommunityDelete,
  isActiveAdminCommunityViewer,
} from '@/lib/adminCommunitySafety';

type PostMedia = CommunityMediaSelection | null;

export const useAdminCommunity = (activeTab: string = 'BuddyConnect') => {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const currentAccount = useRef<string | null>(accountId);
  currentAccount.current = accountId;
  const currentTab = useRef(activeTab);
  currentTab.current = activeTab;

  const mutationLocks = useRef(new Set<string>());
  const selectedPostId = useRef<string | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsOwner, setPostsOwner] = useState<string | null>(null);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsPage, setPostsPage] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsOwner, setCommentsOwner] = useState<string | null>(null);
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);

  const activeFor = (viewer: string | null): viewer is string =>
    isActiveAdminCommunityViewer(viewer, currentAccount.current);

  const verifyViewer = async (viewer: string | null) =>
    activeFor(viewer) && await verifyActiveAdminAccount(viewer);

  const lock = (key: string) => {
    if (mutationLocks.current.has(key)) return false;
    mutationLocks.current.add(key);
    return true;
  };
  const unlock = (key: string) => { mutationLocks.current.delete(key); };

  const clearComments = useCallback(() => {
    selectedPostId.current = null;
    setComments([]);
    setCommentsOwner(null);
    setCommentsPostId(null);
  }, []);

  const fetchPosts = useCallback(async (page = 0) => {
    const viewer = accountId;
    if (!viewer || currentTab.current !== 'BuddyConnect') return;
    setLoadingPosts(true);
    try {
      if (!await verifyViewer(viewer)) return;
      const [from, to] = pageRange(page);
      const { data, error } = await supabase
        .from('community_feed')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to);

      let nextPosts: CommunityPost[];
      if (error) {
        // Legacy database fallback, still gated by the same admin identity.
        const { data: legacy, error: legacyError } = await supabase
          .from('community_post')
          .select('*, profiles(name, username, profile_picture_index, type)')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (legacyError) throw new Error('Community posts unavailable');
        nextPosts = (legacy || []).map(post => ({
          ...post,
          author_name: post.profiles?.name || post.profiles?.username || 'User',
          author_username: post.profiles?.username || post.profiles?.name || 'User',
          author_profile_pic: post.profiles?.profile_picture_index || 0,
          author_type: post.profiles?.type || 'STUDENT',
          author_id: post.profile_id || post.user_id,
        }));
      } else {
        nextPosts = data || [];
      }

      if (!activeFor(viewer) || currentTab.current !== 'BuddyConnect' ||
          !await verifyViewer(viewer)) return;
      setPosts((prev) => page === 0 ? nextPosts : mergePages([prev, nextPosts]));
      setPostsPage(page);
      setHasMorePosts(nextPosts.length >= PAGE_SIZE);
      setPostsOwner(viewer);
    } catch {
      if (activeFor(viewer)) {
        setPosts([]);
        setPostsOwner(null);
      }
    } finally {
      if (activeFor(viewer)) setLoadingPosts(false);
    }
  }, [accountId]);

  const fetchComments = useCallback(async (postId: string) => {
    const viewer = accountId;
    selectedPostId.current = postId;
    setComments([]);
    setCommentsOwner(null);
    setCommentsPostId(null);
    if (!viewer || !postId) return;
    setLoadingComments(true);
    try {
      if (!await verifyViewer(viewer)) return;
      const { data, error } = await supabase
        .from('community_comments')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      let nextComments: PostComment[];
      if (error) {
        const { data: legacy, error: legacyError } = await supabase
          .from('post_comment')
          .select('*, profiles(name, username, profile_picture_index, type)')
          .eq('post_id', postId)
          .order('created_at', { ascending: true });
        if (legacyError) throw new Error('Community comments unavailable');
        nextComments = (legacy || []).map(comment => ({
          ...comment,
          author_name: comment.profiles?.name || comment.profiles?.username || 'User',
          author_username: comment.profiles?.username || comment.profiles?.name || 'User',
          author_profile_pic: comment.profiles?.profile_picture_index || 0,
          author_type: comment.profiles?.type || 'STUDENT',
          isExpert: comment.profiles?.type === 'EXPERT',
          author_id: comment.profile_id || comment.user_id,
        }));
      } else {
        nextComments = (data || []).map(comment => ({
          ...comment,
          isExpert: comment.author_type === 'EXPERT',
        }));
      }
      if (!activeFor(viewer) || selectedPostId.current !== postId ||
          !await verifyViewer(viewer)) return;
      setComments(nextComments);
      setCommentsOwner(viewer);
      setCommentsPostId(postId);
    } catch {
      if (activeFor(viewer) && selectedPostId.current === postId) {
        setComments([]);
        setCommentsOwner(null);
      }
    } finally {
      if (activeFor(viewer) && selectedPostId.current === postId) setLoadingComments(false);
    }
  }, [accountId]);

  /** Optimistic like the other roles: the post appears at once and
   * the caller closes the composer immediately; the temporary row is
   * swapped for the confirmed one, or removed on failure so the
   * caller can restore the draft. Admin author detail stays visible. */
  const createPost = async (
    text: string,
    media: PostMedia,
    adminId: string,
    author?: { name?: string; profilePic?: number },
  ): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !isActiveAdminCommunityViewer(adminId, viewer) ||
        !isValidAdminCommunityPost(text, Boolean(media))) return false;
    const key = 'post:create';
    if (!lock(key)) return false;
    setIsPosting(true);
    const tempId = makeOptimisticPostId();
    const optimistic = makeOptimisticPost({
      id: tempId,
      authorId: viewer,
      authorName: author?.name || 'Admin',
      authorUsername: author?.name || 'Admin',
      authorProfilePic: author?.profilePic ?? 0,
      authorType: 'ADMIN',
      content: text.trim(),
      media,
    });
    setPosts((prev) => prependPostToList(prev, optimistic));
    setPostsOwner(viewer);
    try {
      if (!await verifyViewer(viewer)) throw new Error('Account changed');
      const mediaUrl = media
        ? await uploadCommunityMedia(media.uri, media.type, viewer, verifyViewer, media)
        : null;
      if (!await verifyViewer(viewer)) throw new Error('Account changed');
      const createdAt = new Date().toISOString();
      const { data, error } = await supabase.from('community_post').insert([{
        profile_id: viewer,
        content: text.trim(),
        media_url: mediaUrl,
        media_type: media?.type || null,
        created_at: createdAt,
      }]).select('id').maybeSingle();
      if (error || !data || !isConfirmedCommunityWrite(data)) {
        throw new Error('Post save not confirmed');
      }
      if (!activeFor(viewer)) return false;
      setPosts((prev) => confirmPostInList(prev, tempId, {
        ...optimistic, id: data.id, media_url: mediaUrl, created_at: createdAt,
      }));
      return true;
    } catch (error) {
      if (activeFor(viewer)) {
        setPosts((prev) => removePostFromList(prev, tempId));
        Alert.alert(
          'Post not saved',
          media
            ? `${friendlyCommunityMediaError(error)} Your draft is still available.`
            : 'Your post could not be published. Your draft is still available.',
        );
      }
      return false;
    } finally {
      unlock(key);
      if (activeFor(viewer)) setIsPosting(false);
    }
  };

  const deletePost = async (postId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !postId) return false;
    const key = 'post:delete:' + postId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('community_post')
        .delete().eq('id', postId).select('id').maybeSingle();
      if (error || !isConfirmedCommunityDelete(data, postId) || !activeFor(viewer)) return false;
      setPosts(prev => prev.filter(post => post.id !== postId));
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  const updatePost = async (
    postId: string, text: string, media: PostMedia, existingMediaUrl: string | null,
  ): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !postId || !isValidAdminCommunityPost(text, Boolean(media))) return false;
    const key = 'post:update:' + postId;
    if (!lock(key)) return false;
    setIsPosting(true);
    try {
      if (!await verifyViewer(viewer)) return false;
      let mediaUrl = existingMediaUrl;
      let mediaType: 'image' | 'video' | null = media?.type ?? null;
      if (media && media.uri !== existingMediaUrl) {
        if (!viewer) return false;
        mediaUrl = await uploadCommunityMedia(media.uri, media.type, viewer, verifyViewer, media);
      } else if (!media) {
        mediaUrl = null;
        mediaType = null;
      }
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('community_post').update({
        content: text.trim(),
        media_url: mediaUrl,
        media_type: mediaType,
      }).eq('id', postId).select('id').maybeSingle();
      if (error || !isConfirmedCommunityWrite(data)) return false;
      if (!activeFor(viewer)) return false;
      void fetchPosts();
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
      if (activeFor(viewer)) setIsPosting(false);
    }
  };

  const addComment = async (postId: string, text: string, adminId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!postId || !isActiveAdminCommunityViewer(adminId, viewer) ||
        !isValidAdminCommunityComment(text)) return false;
    const key = 'comment:add:' + postId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('post_comment').insert([{
        post_id: postId,
        profile_id: viewer,
        content: text.trim(),
        created_at: new Date().toISOString(),
      }]).select('id, post_id').maybeSingle();
      if (error || !isConfirmedCommunityWrite(data, postId) || !activeFor(viewer)) return false;
      if (selectedPostId.current === postId) void fetchComments(postId);
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  const deleteComment = async (commentId: string, postId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !commentId || !postId) return false;
    const key = 'comment:delete:' + commentId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('post_comment')
        .delete().eq('id', commentId).eq('post_id', postId)
        .select('id').maybeSingle();
      if (error || !isConfirmedCommunityDelete(data, commentId) || !activeFor(viewer)) return false;
      if (selectedPostId.current === postId) void fetchComments(postId);
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  useEffect(() => {
    setPosts([]);
    setPostsOwner(null);
    clearComments();
    setLoadingComments(false);
    if (activeTab === 'BuddyConnect' && accountId) {
      void fetchPosts();
    } else {
      setLoadingPosts(false);
    }
  }, [activeTab, accountId, clearComments, fetchPosts]);

  return {
    posts: postsOwner === accountId && activeTab === 'BuddyConnect' ? posts : [],
    loadingPosts,
    isPosting,
    comments: commentsOwner === accountId && commentsPostId === selectedPostId.current ? comments : [],
    loadingComments,
    fetchPosts,
    loadMorePosts: () => { if (hasMorePosts && !loadingPosts) void fetchPosts(postsPage + 1); },
    hasMorePosts,
    createPost,
    deletePost,
    updatePost,
    fetchComments,
    clearComments,
    addComment,
    deleteComment,
  };
};
