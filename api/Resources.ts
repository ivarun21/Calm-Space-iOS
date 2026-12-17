import { useInfiniteQuery } from "@tanstack/react-query";
import { mergePages, nextPageParam, pageRange } from "@/lib/pagination";
import { supabase } from "@/lib/supabase";
import { LearningResource } from "@/types/LearningResource";
import { Alert, Linking } from "react-native";
import { logger } from "@/lib/logger";
import { isSafeExternalUrl, openExternalUrl } from "@/lib/externalLinkSafety";
import { mapLibraryResources } from "@/lib/learningResources";


interface PreviewHandlers {
  setSelectedResource: React.Dispatch<React.SetStateAction<LearningResource | null>>;
  setShowPreviewModal: React.Dispatch<React.SetStateAction<boolean>>;
}


export const useLibraryResources = (userId?: string | null) => {
  const query = useInfiniteQuery({
    // User-scoped so one account's cached list is never served to the
    // next account on the same device.
    queryKey: ["libraryResources", userId ?? "anonymous"],
    enabled: !!userId,
    initialPageParam: 0,
    getNextPageParam: (lastPage: LearningResource[], allPages: LearningResource[][]) => nextPageParam(lastPage.length, allPages.length),
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const [from, to] = pageRange(pageParam);
      const { data: libraryData, error } = await supabase
        .from("library")
        .select("*")
        .range(from, to);

      if (error) {
        if (error.code === "42P01") {
          logger.info("Library table not found (Expected if schema is restricted)");
          return [];
        }
        throw new Error(`Failed to load library resources: ${error.message}`);
      }

      // Stable ids + deterministic order (see lib/learningResources).
      const mappedResources = mapLibraryResources(libraryData);

      logger.debug(`Loaded ${mappedResources.length} resources from library`);
      return mappedResources;
    },
    staleTime: 1000 * 60 * 5,
  });
  return { ...query, data: mergePages(query.data?.pages ?? []) };
};

export const downloadResource = async (
  resource: LearningResource
) => {
  try {
    Alert.alert(
      "Open Resource",
      `Open "${resource.resource_title}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Open",
          onPress: async () => {
            try {
              let fileUrl = resource.file_url;

              if (!fileUrl.startsWith("http")) {
                const { data } = supabase.storage
                  .from("library_pdfs")
                  .getPublicUrl(fileUrl);

                fileUrl = data.publicUrl;
              }

              const supported = isSafeExternalUrl(fileUrl) && await Linking.canOpenURL(fileUrl);
              if (supported) {
                await openExternalUrl(fileUrl);
              } else {
                Alert.alert("Error", "Unable to open this file type.");
              }
            } catch (err) {
              logger.error("Failed to open resource URL", err);
              Alert.alert("Error", "Failed to open the file. Please try again.");
            }
          },
        },
      ]
    );
  } catch (error) {
    logger.error("Download resource error", error);
    Alert.alert("Error", "Failed to open resource");
  }
};



export const previewResource = async (
  resource: LearningResource,
  { setSelectedResource, setShowPreviewModal }: PreviewHandlers
) => {
  try {
    let fileUrl = resource.file_url;

    if (!fileUrl.startsWith("http")) {
      const { data } = supabase.storage
        .from("library_pdfs")
        .getPublicUrl(fileUrl);

      fileUrl = data.publicUrl;
    }

    if (resource.file_type === "application/pdf") {
      await openExternalUrl(fileUrl);
    }
    else if (resource.file_type.startsWith("image/")) {
      setSelectedResource({ ...resource, file_url: fileUrl });
      setShowPreviewModal(true);
    }
    else if (resource.file_type.startsWith("video/")) {
      await openExternalUrl(fileUrl);
    }
    else {
      await openExternalUrl(fileUrl);
    }
  } catch (error) {
    logger.error("Resource preview failed", error);
    Alert.alert(
      "Preview Error",
      "Unable to preview this file. You can try downloading it instead."
    );
  }
};
