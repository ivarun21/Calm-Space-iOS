import { supabase } from "@/lib/supabase";
import { Profile } from "@/types/Profile";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Toast from "react-native-toast-message";
import { logger } from "@/lib/logger";
import { storageService } from "@/lib/storageService";
import { isConfirmedProfilePhotoUpdate } from "@/lib/profilePhotoStorage";
import { isAuthenticatedProfileOwner, isConfirmedProfileDetailsUpdate } from "@/lib/profileSafety";
import { PUBLIC_PROFILE_COLUMNS } from "@/lib/publicProfiles";
import { deletionFailureMessage, isAccountGoneAfterDelete, isDeletionServiceMissing } from "@/lib/accountDeletion";

export const useGetProfileList = (user_type: string) => {
  return useQuery({
    queryKey: ["profiles", user_type],
    queryFn: async () => {
      logger.debug(`Fetching profiles with type: ${user_type}`);
      // Directory listing: limited public columns only, never email/phone/DOB.
      // Capped: the picker renders this as one mapped list, so an
      // unbounded directory (every peer in the university) would
      // make the modal crawl.
      let { data, error } = await supabase
        .from("public_profiles")
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq("type", user_type)
        .limit(200);
      if (error) {
        ({ data, error } = await supabase
          .from("profiles")
          .select(PUBLIC_PROFILE_COLUMNS)
          .eq("type", user_type)
          .limit(200));
      }
      if (error) {
        logger.error("Error fetching profiles", error);
        throw new Error("Error fetching profiles");
      }
      return (data ?? []) as Profile[];
    }
  });
};

export const useProfile = (userId: string | null | undefined) => {
  return useQuery<Profile | null>({
    queryKey: ["profile", userId],
    queryFn: async () => {
      if (!userId) return null;

      // Own full profile via RPC once the migration is applied;
      // fall back to the direct own-row read until then.
      const rpc = await supabase.rpc("get_my_profile");
      if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0
          && rpc.data[0]?.id === userId) {
        return rpc.data[0] as Profile;
      }
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        logger.error('Error fetching profile', error);
        throw new Error(error.message);
      }
      return data as Profile;
    },
    enabled: !!userId,
  });
};

export const useSaveProfileChanges = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { id: string; username: string; name: string }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }

      const { error, data: updatedProfile } = await supabase
        .from("profiles")
        .update({
          username: data.username,
          name: data.name,
        })
        .eq("id", data.id)
        .select()
        .maybeSingle();

      if (error) throw new Error('Profile changes could not be saved');
      if (!isConfirmedProfileDetailsUpdate(updatedProfile, data)) {
        throw new Error('Profile changes were not confirmed');
      }
      return updatedProfile;
    },

    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', variables.id],
      });
      Toast.show({
        type: 'success',
        text1: 'Changes saved',
        text2: 'Your profile was updated successfully.',
        position: 'bottom',
      });
    },
  });
};

export const useUpdateProfilePicture = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { id: string; profilePictureIndex: number }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      if (!Number.isInteger(data.profilePictureIndex) || data.profilePictureIndex < 0) {
        throw new Error('Invalid profile photo selection');
      }

      const { error, data: updatedProfile } = await supabase
        .from("profiles")
        .update({
          profile_picture_index: data.profilePictureIndex,
        })
        .eq("id", data.id)
        .select()
        .maybeSingle();

      if (error) throw new Error('Profile photo update failed');
      if (!isConfirmedProfilePhotoUpdate(updatedProfile, data.id, data.profilePictureIndex)) {
        throw new Error('Profile photo update was not confirmed');
      }
      return updatedProfile;
    },

    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', variables.id],
      });
      logger.info('Profile picture updated successfully');
    },

    onError: (error) => {
      logger.error('Error updating profile picture', error);
    },
  });
};

// Account deletion: storage first, then server deletes rows + auth user.
// Staged, not a transaction; earlier steps cannot roll back.
export const useDeleteAccount = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (userId: string) => {
      // Verify the active account before a destructive action.
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !identity.user || identity.user.id !== userId) {
        throw new Error('Authenticated account does not match deletion request');
      }

      // Remove owned uploads first, but never let a media-cleanup
      // failure block deleting the account itself: the server RPC
      // also removes storage objects owned by the account. (This
      // hard stop was one reason deletion kept failing.)
      try {
        await storageService.cleanupUserStorage(userId);
      } catch {
        logger.warn('Storage cleanup incomplete; continuing account deletion');
      }

      // An account switch during Storage cleanup must never delete the old
      // account's profile using another active session.
      const { data: freshIdentity, error: freshIdentityError } = await supabase.auth.getUser();
      if (freshIdentityError || freshIdentity.user?.id !== userId) {
        throw new Error('Account changed during deletion');
      }

      // Server deletes rows + auth user in retry-safe order; the
      // client must not delete the profile first. The RPC is live
      // and own-account-only, so it goes first; the Edge Function
      // (not deployed yet) is only a timed fallback, never a hang.
      const { data: rpcDeleted, error: rpcError } =
        await supabase.rpc('delete_my_account');
      if (rpcError || rpcDeleted !== true) {
        // The delete may have committed while its response was lost:
        // if the server now says this session's user is gone, the
        // account really is deleted — never report failure (the user
        // would retry against a gone account and login would fail).
        const { data: after, error: afterError } = await supabase.auth.getUser();
        if (isAccountGoneAfterDelete(afterError?.status, !!after?.user)) {
          const { error: signOutError } =
            await supabase.auth.signOut({ scope: 'local' });
          return { success: true, signOutFailed: !!signOutError };
        }
        logger.warn('delete_my_account RPC failed, trying Edge Function',
          rpcError?.code ?? 'not-confirmed');
        let status: number | null | undefined;
        let edgeOk = false;
        try {
          const invoke = supabase.functions.invoke('delete-user-auth', {
            body: { confirm: 'DELETE_MY_ACCOUNT' },
          });
          const timeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 15000));
          const { data: authDeletion, error: authDeletionError } =
            await Promise.race([invoke, timeout]);
          status = (authDeletionError as { context?: { status?: number } } | null)
            ?.context?.status;
          edgeOk = !authDeletionError && authDeletion?.success === true;
        } catch {
          edgeOk = false;
        }
        if (!edgeOk) {
          throw new Error(deletionFailureMessage(
            isDeletionServiceMissing(status, rpcError?.code)
              ? 'service-unavailable' : 'unknown',
          ));
        }
      }

      // Clear device credentials without depending on a now-deleted
      // server user. The account is already deleted at this point, so a
      // sign-out failure is a warning on a successful deletion, never a
      // failed deletion the user might retry against a gone account.
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      return { success: true, signOutFailed: !!signOutError };
    },
    // No success toast/navigation here: the caller first removes local
    // account data, then reports success (with a warning when sign-out
    // failed) and navigates. Reporting success before local cleanup
    // would leave private drafts behind on a "deleted" account.
    onSuccess: () => {
      queryClient.clear();
    },
    onError: (error: any) => {
      logger.error('Error deleting account', error);
    }
  });
};

/**
 * checkUsernameExists - Securely check if a username is taken
 */
export const checkUsernameExists = async (username: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase.rpc('check_username_exists', {
      username_to_check: username
    });

    if (error) {
      // No direct-table fallback: anonymous profile reads are an
      // enumeration hole. Fail closed until the RPC is reachable.
      logger.error('Error checking username', error);
      return true;
    }

    return !!data;
  } catch (err) {
    logger.error('Exception checking username', err);
    return true; // Safe fallback: assume taken
  }
};

/**
 * checkRegistrationNumberExists - Securely check if a registration number is taken
 */
export const checkRegistrationNumberExists = async (regNo: string): Promise<boolean> => {
  try {
    // Reject malformed/overflowing registration numbers before any lookup.
    if (!/^\d+$/.test(regNo)) return true;
    const regNum = Number(regNo);
    if (!Number.isSafeInteger(regNum)) return true;

    const { data, error } = await supabase.rpc('check_registration_exists', {
      reg_to_check: regNum
    });

    if (error) {
      logger.error('Error checking registration number', error);
      return true; // Fail closed; no anonymous direct-table fallback.
    }

    return !!data;
  } catch (err) {
    logger.error('Exception checking registration number', err);
    return true; // Safe fallback
  }
};


/** Edit own phone with owner check and confirmed write. Course is not editable. */
export const useUpdateProfileDetails = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { id: string; phoneNumber: string }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      const { data: updated, error } = await supabase
        .from("profiles")
        .update({ phone_number: Number(data.phoneNumber) })
        .eq("id", data.id)
        .select()
        .maybeSingle();
      if (error || !updated || String(updated.phone_number) !== data.phoneNumber) {
        throw new Error('Profile details could not be saved');
      }
      return updated;
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['profile', variables.id] });
    },
  });
};

/** Phone duplicate check; best-effort until the RPC migration is applied. */
export const checkPhoneExists = async (phone: string): Promise<boolean> => {
  try {
    if (!/^\d{10}$/.test(phone)) return true;
    const { data, error } = await supabase.rpc('check_phone_exists', {
      phone_to_check: Number(phone),
    });
    if (error) return false; // migration pending: do not block registration
    return !!data;
  } catch {
    return false;
  }
};

/** Edit own bio (max 300 chars) with owner check and confirmed write. */
export const useUpdateBio = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { id: string; bio: string }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      const bio = data.bio.trim().slice(0, 300);
      const { data: updated, error } = await supabase
        .from("profiles")
        .update({ bio: bio || null })
        .eq("id", data.id)
        .select()
        .maybeSingle();
      if (error || !updated || (updated.bio ?? '') !== bio) {
        throw new Error('Bio could not be saved');
      }
      return updated;
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['profile', variables.id] });
    },
  });
};
