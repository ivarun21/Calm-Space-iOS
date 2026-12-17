import { logger } from '@/lib/logger';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {  ActivityIndicator,  FlatList,  Image,   Modal,  SafeAreaView,  ScrollView,  StatusBar,  StyleSheet,  Text,  TextInput,  TouchableOpacity,  useWindowDimensions,  View} from 'react-native';

import { supabase } from '@/lib/supabase';
import { LearningResource } from '@/types/LearningResource';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { downloadResource, previewResource, useLibraryResources } from '@/api/Resources';
import { BackButton } from '@/components/BackButton';
import * as DocumentPicker from 'expo-document-picker';
import { Alert } from '@/lib/appAlert';
import { ResourceUploadError, uploadLearningResource, validateResourceInput } from '@/lib/resourceUpload';
import { uniqueChannelName } from '@/lib/realtimeChannel';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function LearningSupport({ canUpload = false }: { canUpload?: boolean }) {
  const router = useRouter();
  const {session} = useAuth();
  const {data:profile } = useProfile(session?.user.id);
  const { data: resources, refetch: refetchResources, isLoading, isError, isRefetching, fetchNextPage, hasNextPage } = useLibraryResources(session?.user.id);
  const { width: windowWidth } = useWindowDimensions();
  const modalWidth = Math.min(windowWidth * 0.9, 560);

  const [selectedResource, setSelectedResource] = useState<LearningResource | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const downloadInFlight = useRef(false);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [previewImageLoading, setPreviewImageLoading] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadCategory, setUploadCategory] = useState('');
  const [uploadFile, setUploadFile] = useState<{ uri: string; name: string; mimeType: string; size?: number } | null>(null);
  const [uploading, setUploading] = useState(false);

  const pickResourceFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/jpeg', 'image/png'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setUploadFile({
      uri: asset.uri,
      name: asset.name || 'resource.pdf',
      mimeType: asset.mimeType || '',
      size: asset.size,
    });
    if (!uploadTitle.trim()) setUploadTitle((asset.name || '').replace(/\.[^.]+$/, ''));
  };

  const handleUpload = async () => {
    if (uploading || !session?.user.id) return;
    if (!uploadFile) {
      Alert.alert('Choose a file', 'Pick a PDF, JPG or PNG file first.');
      return;
    }
    const checked = validateResourceInput({
      title: uploadTitle, mimeType: uploadFile.mimeType, fileName: uploadFile.name, size: uploadFile.size,
    });
    if (!checked.ok) {
      Alert.alert('Check the resource', checked.error);
      return;
    }
    setUploading(true);
    try {
      await uploadLearningResource({
        userId: session.user.id,
        title: checked.title,
        description: uploadDescription,
        category: uploadCategory,
        uri: uploadFile.uri,
        fileName: uploadFile.name,
        mimeType: checked.mimeType,
      });
      setUploadOpen(false);
      setUploadTitle(''); setUploadDescription(''); setUploadCategory(''); setUploadFile(null);
      await refetchResources();
      Alert.alert('Uploaded', 'Students can now see this resource.');
    } catch (error) {
      Alert.alert('Upload failed',
        error instanceof ResourceUploadError
          ? error.message
          : 'The resource could not be uploaded. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  // Reset the preview image state whenever a different resource is opened.
  useEffect(() => {
    setPreviewImageError(false);
    setPreviewImageLoading(false);
  }, [selectedResource?.id, selectedResource?.file_url]);

  // One guarded download path for both the list and the preview modal:
  // the ref flips synchronously, so a double-tap cannot open two
  // downloads before state re-renders.
  const handleDownload = async (resource: LearningResource) => {
    if (downloadInFlight.current) return;
    downloadInFlight.current = true;
    setDownloadingId(resource.id);
    try {
      await downloadResource(resource);
    } finally {
      downloadInFlight.current = false;
      setDownloadingId(null);
    }
  };

  const handleModalDownload = async () => {
    if (!selectedResource || downloadInFlight.current) return;
    setShowPreviewModal(false);
    await handleDownload(selectedResource);
  };

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return undefined;
    // Channel scoped to this user: a shared name collides when the
    // student and expert screens (or a remount) overlap, and
    // removeChannel fully releases it instead of leaving a zombie.
    const channel = supabase
      .channel(uniqueChannelName(`library_changes_${userId}`))
      .on('postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'library'
        },
        () => {
          logger.debug('Library resource change detected');
          // Reload resources when changes occur
          refetchResources();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, refetchResources]);


  const renderResourceItem = ({ item }: { item: LearningResource }) => (
    <View style={styles.resourceCard}>
      <View style={styles.resourceHeader}>
        <View style={styles.resourceIcon}>
          <Text style={styles.resourceIconText}>📄</Text>
        </View>
        <View style={styles.resourceInfo}>
          <Text style={styles.resourceTitle} numberOfLines={2}>{item.resource_title}</Text>
          <Text style={styles.resourceDescription} numberOfLines={2}>
            {item.description}
          </Text>
        </View>
      </View>

      <View style={styles.resourceMeta}>
        <Text style={styles.resourceMetaText} numberOfLines={1}>📁 {item.category}</Text>
      </View>

      <View style={styles.resourceActions}>
        <TouchableOpacity
          style={styles.previewButton}
          onPress={() => previewResource(item, { setSelectedResource, setShowPreviewModal })}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Preview ${item.resource_title}`}
        >
          <Text style={styles.previewButtonText} numberOfLines={1}>👁️ Preview</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.downloadButton}
          onPress={() => handleDownload(item)}
          disabled={downloadingId !== null}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Download ${item.resource_title}`}
          accessibilityState={{ disabled: downloadingId !== null, busy: downloadingId === item.id }}
        >
          <Text style={styles.downloadButtonText} numberOfLines={1}>{downloadingId === item.id ? '⬇️ Opening...' : '⬇️ Download'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Learning Support</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>Academic Resources{profile?.name ? ` for ${profile.name}` : ''}</Text>
        </View>
      </View>

      {canUpload && (
        <TouchableOpacity
          style={styles.uploadButton}
          onPress={() => setUploadOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Upload resource"
        >
          <Text style={styles.uploadButtonText}>＋ Upload Resource</Text>
        </TouchableOpacity>
      )}

      {/* Resources List */}
      <View style={styles.resourcesContainer}>
        {isLoading || !session?.user.id ? (
  <View style={styles.loadingContainer}>
    <ActivityIndicator size="large" color="#8A72D6" />
    <Text style={styles.loadingText}>📚 Loading resources...</Text>
  </View>
) : isError ? (
  <View style={styles.emptyContainer}>
    <Text style={styles.emptyIcon}>⚠️</Text>
    <Text style={styles.emptyTitle}>Could Not Load Resources</Text>
    <Text style={styles.emptyText}>
      Something went wrong while loading learning resources.
    </Text>
    <TouchableOpacity
      style={styles.retryButton}
      onPress={() => refetchResources()}
      accessibilityRole="button"
      accessibilityLabel="Retry loading resources"
    >
      <Text style={styles.retryButtonText} numberOfLines={1}>Retry</Text>
    </TouchableOpacity>
  </View>
) : !resources || resources.length === 0 ? (
  <View style={styles.emptyContainer}>
    <Text style={styles.emptyIcon}>📭</Text>
    <Text style={styles.emptyTitle}>No Resources Found</Text>
    <Text style={styles.emptyText}>
      No learning resources have been uploaded yet.
    </Text>
  </View>
) : (
  <FlatList
    data={resources}
    renderItem={renderResourceItem}
    keyExtractor={(item) => item.id}
    initialNumToRender={10}
    maxToRenderPerBatch={8}
    windowSize={7}
    removeClippedSubviews
    contentContainerStyle={styles.resourcesList}
    refreshing={isRefetching}
    onRefresh={refetchResources}
    onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
    onEndReachedThreshold={0.5}
  />
)}

      </View>

      {/* Preview Modal */}
      <Modal
        visible={showPreviewModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowPreviewModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { width: modalWidth }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit>Resource Preview</Text>
              <TouchableOpacity
                onPress={() => setShowPreviewModal(false)}
                style={styles.modalCloseButton}
                activeOpacity={0.3}
                delayPressIn={0}
                accessibilityRole="button"
                accessibilityLabel="Close preview"
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {selectedResource && (
              <ScrollView style={styles.modalBody}>
                <Text style={styles.modalResourceTitle} numberOfLines={2}>{selectedResource.resource_title}</Text>
                <Text style={styles.modalResourceDescription}>
                  {selectedResource.description}
                </Text>

                {/* Preview Content - Only for images */}
                {selectedResource.file_type.startsWith('image/') && (
                  <View style={styles.previewContainer}>
                    {previewImageError ? (
                      <Text style={styles.previewFallbackText}>🖼️ Preview image could not be loaded.</Text>
                    ) : (
                      <>
                        <Image
                          source={{ uri: selectedResource.file_url }}
                          style={styles.previewImage}
                          resizeMode="contain"
                          onLoadStart={() => setPreviewImageLoading(true)}
                          onLoadEnd={() => setPreviewImageLoading(false)}
                          onError={() => { setPreviewImageLoading(false); setPreviewImageError(true); }}
                          accessibilityLabel={`Preview of ${selectedResource.resource_title}`}
                        />
                        {previewImageLoading && (
                          <ActivityIndicator size="small" color="#8A72D6" style={styles.previewSpinner} />
                        )}
                      </>
                    )}
                  </View>
                )}

                <View style={styles.modalResourceDetails}>
                  <Text style={styles.modalDetailText}>
                    📁 Category: {selectedResource.category}
                  </Text>
                  <Text style={styles.modalDetailText}>
                    📄 Type: {selectedResource.file_type}
                  </Text>
                </View>

                <View style={styles.modalActions}>
                  {downloadingId !== null ? (
                    <View style={styles.downloadingContainer}>
                      <ActivityIndicator size="small" color="#8A72D6" />
                      <Text style={styles.downloadingText}>Downloading...</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.modalDownloadButton}
                      onPress={handleModalDownload}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Download ${selectedResource.resource_title}`}
                    >
                      <Text style={styles.modalDownloadButtonText} numberOfLines={1}>⬇️ Download to Device</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={uploadOpen} transparent animationType="slide" onRequestClose={() => setUploadOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { width: modalWidth }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>Upload Resource</Text>
              <TouchableOpacity onPress={() => setUploadOpen(false)} style={styles.modalCloseButton} accessibilityRole="button" accessibilityLabel="Close upload">
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              <TextInput style={styles.uploadInput} placeholder="Title" placeholderTextColor="#999" value={uploadTitle} onChangeText={setUploadTitle} maxLength={120} accessibilityLabel="Resource title" />
              <TextInput style={styles.uploadInput} placeholder="Description (optional)" placeholderTextColor="#999" value={uploadDescription} onChangeText={setUploadDescription} maxLength={300} multiline accessibilityLabel="Resource description" />
              <TextInput style={styles.uploadInput} placeholder="Category (optional)" placeholderTextColor="#999" value={uploadCategory} onChangeText={setUploadCategory} maxLength={60} accessibilityLabel="Resource category" />
              <TouchableOpacity style={styles.retryButton} onPress={() => { void pickResourceFile(); }} accessibilityRole="button" accessibilityLabel="Choose file">
                <Text style={styles.retryButtonText} numberOfLines={1}>{uploadFile ? uploadFile.name : 'Choose PDF / JPG / PNG'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.uploadButton, uploading && { opacity: 0.6 }]}
                onPress={() => { void handleUpload(); }}
                disabled={uploading}
                accessibilityRole="button"
                accessibilityLabel="Upload"
                accessibilityState={{ disabled: uploading, busy: uploading }}
              >
                {uploading
                  ? <ActivityIndicator color="#fff" accessibilityLabel="Uploading resource" />
                  : <Text style={styles.uploadButtonText}>Upload</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <MedicalDisclaimer />
      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText} numberOfLines={1}>
          {resources?.length ?? 0} resources available • Pull to refresh
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  uploadButton: { backgroundColor: '#7452C2', marginHorizontal: 20, marginTop: 14, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  uploadButtonText: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  uploadInput: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E6DEF2', borderRadius: 12, padding: 12, marginBottom: 10, fontSize: 16, color: '#35215E', minHeight: 48 },
  container: {
    flex: 1,
    backgroundColor: '#FBF8FE',
  },
  header: {
    backgroundColor: '#8A72D6',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  backButtonText: {
    color: '#FBF8FE',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    color: '#FBF8FE',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  headerSubtitle: {
    color: '#E2D5F0',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 4,
  },
  categoriesContainer: {
    backgroundColor: '#FBF8FE',
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E6DEF2',
  },
  categoriesList: {
    paddingHorizontal: 20,
  },
  categoryButton: {
    backgroundColor: '#FBF8FE',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E6DEF2',
  },
  selectedCategoryButton: {
    backgroundColor: '#8A72D6',
    borderColor: '#8A72D6',
  },
  categoryButtonText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  selectedCategoryButtonText: {
    color: '#FBF8FE',
    fontWeight: 'bold',
  },
  resourcesContainer: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 18,
    color: '#666',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyIcon: {
    fontSize: 60,
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 10,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    lineHeight: 24,
  },
  resourcesList: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  resourceCard: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    elevation: 2,
    shadowColor: '#C3A6E8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  resourceHeader: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  resourceIcon: {
    width: 50,
    height: 50,
    backgroundColor: '#FBF8FE',
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  resourceIconText: {
    fontSize: 24,
  },
  resourceInfo: {
    flex: 1,
    minWidth: 0,
  },
  resourceTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 4,
  },
  resourceDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  resourceMeta: {
    marginBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  resourceMetaText: {
    fontSize: 12,
    color: '#888',
  },
  resourceActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#A589E8',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    flex: 0.48,
    alignItems: 'center',
  },
  previewButtonText: {
    color: '#FBF8FE',
    fontSize: 14,
    fontWeight: 'bold',
  },
  downloadButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#7FB894',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    flex: 0.48,
    alignItems: 'center',
  },
  downloadButtonText: {
    color: '#FBF8FE',
    fontSize: 14,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E6DEF2',
  },
  modalTitle: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#35215E',
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FBF8FE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCloseText: {
    fontSize: 16,
    color: '#666',
  },
  modalBody: {
    padding: 20,
  },
  modalResourceTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#35215E',
    marginBottom: 10,
  },
  modalResourceDescription: {
    fontSize: 16,
    color: '#666',
    lineHeight: 24,
    marginBottom: 20,
  },
  modalResourceDetails: {
    marginBottom: 20,
  },
  modalDetailText: {
    fontSize: 14,
    color: '#888',
    marginBottom: 8,
  },
  modalActions: {
    alignItems: 'center',
  },
  modalDownloadButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#8A72D6',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 25,
    width: '100%',
    alignItems: 'center',
  },
  modalDownloadButtonText: {
    color: '#FBF8FE',
    fontSize: 16,
    fontWeight: 'bold',
  },
  previewContainer: {
    marginVertical: 15,
    backgroundColor: '#FBF8FE',
    borderRadius: 12,
    overflow: 'hidden',
    minHeight: 200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewImage: {
    width: '100%',
    height: 300,
    maxHeight: 360,
  },
  previewSpinner: {
    position: 'absolute',
  },
  previewFallbackText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    padding: 20,
  },
  retryButton: {
    marginTop: 20,
    backgroundColor: '#8A72D6',
    paddingHorizontal: 24,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
  },
  retryButtonText: {
    color: '#FBF8FE',
    fontSize: 16,
    fontWeight: 'bold',
  },
  downloadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  downloadingText: {
    marginLeft: 10,
    fontSize: 16,
    color: '#8A72D6',
    fontWeight: '600',
  },
  footer: {
    backgroundColor: '#FBF8FE',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#E6DEF2',
  },
  footerText: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
  },
});
