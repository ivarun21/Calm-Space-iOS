import { logger } from '@/lib/logger';
import { supabase } from "@/lib/supabase";
import { Session } from "@supabase/supabase-js";
import { createContext, PropsWithChildren, useContext, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { registerForPushNotificationsAsync } from "@/lib/notificationService";
import { ADMIN_BLOCKED_NOTICE_KEY, fetchAdminBlockedStatus } from "@/lib/adminUpdates";
import { uniqueChannelName } from "@/lib/realtimeChannel";

type AuthData = {
    session: Session | null;
    loading: boolean;
};
const AuthContext = createContext<AuthData>({
    session: null,
    loading: true,
});

const ADMIN_EMAIL = 'calmspaces.admin@sgtuniversity.org';

export default function AuthProvider({ children }: PropsWithChildren) {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const sessionKeyRef = useRef<string | null>(null);

    // Supabase fires INITIAL_SESSION, getSession() and TOKEN_REFRESHED with
    // equivalent sessions. Replacing state for each one re-renders the whole
    // tree and makes the login screen blink, so keep the existing object
    // unless the user or access token actually changed.
    const applySession = (nextSession: Session | null) => {
        const key = nextSession ? `${nextSession.user.id}:${nextSession.access_token}` : null;
        if (key !== sessionKeyRef.current) {
            sessionKeyRef.current = key;
            setSession(nextSession);
        }
        setLoading(false);
    };

    useEffect(() => {
        let mounted = true;
        let authEventReceived = false;

        // Subscribe first: an earlier getSession() result must not overwrite a
        // newer SIGNED_IN / SIGNED_OUT / TOKEN_REFRESHED event.
        const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            if (!mounted) return;
            authEventReceived = true;
            applySession(nextSession);
        });

        void supabase.auth.getSession()
            .then(({ data, error }) => {
                if (!mounted || authEventReceived) return;
                if (error) logger.warn('Unable to restore auth session');
                applySession(data.session);
            })
            .catch(() => {
                if (mounted) logger.warn('Unable to restore auth session');
            })
            .finally(() => {
                if (mounted && !authEventReceived) setLoading(false);
            });

        return () => {
            mounted = false;
            authListener.subscription.unsubscribe();
        };
    }, []);

    // Only register once when the signed-in user changes, not on every
    // TOKEN_REFRESHED or repeated auth callback.
    useEffect(() => {
        if (session?.user.id) {
            void registerForPushNotificationsAsync(session.user.id).catch(() => undefined);
        }
    }, [session?.user.id]);

    // Admin block: chalu session mein block lage to turant bahar.
    // Jaanch session aate hi, profile badalte hi (realtime), aur
    // har 30 second mein — realtime band ho tab bhi pakda jaye.
    // Database taraf session pehle hi khatm ho chuka hota hai; ye
    // app taraf ki pakki jaanch hai. Admin account kabhi block
    // nahi hota, isliye use jaanch se bahar rakha hai.
    const sessionUserId = session?.user.id ?? null;
    const sessionEmail = session?.user.email?.toLowerCase() ?? null;
    useEffect(() => {
        if (!sessionUserId || sessionEmail === ADMIN_EMAIL) return;
        let active = true;
        let signingOut = false;
        const checkBlocked = async () => {
            if (!active || signingOut) return;
            const blocked = await fetchAdminBlockedStatus(sessionUserId);
            if (!active || !blocked || signingOut) return;
            signingOut = true;
            try {
                await AsyncStorage.setItem(ADMIN_BLOCKED_NOTICE_KEY, '1');
            } catch {
                // Notice na save ho to bhi logout rukna nahi chahiye.
            }
            await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        };
        void checkBlocked();
        const timer = setInterval(() => { void checkBlocked(); }, 30_000);
        const channel = supabase
            .channel(uniqueChannelName(`admin_block_watch_${sessionUserId}`))
            .on('postgres_changes', {
                event: 'UPDATE', schema: 'public', table: 'profiles',
                filter: `id=eq.${sessionUserId}`,
            }, () => { void checkBlocked(); })
            .subscribe();
        return () => {
            active = false;
            clearInterval(timer);
            void supabase.removeChannel(channel);
        };
    }, [sessionUserId, sessionEmail]);

    return <AuthContext.Provider value={{ session, loading }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
