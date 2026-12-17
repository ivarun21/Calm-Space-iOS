import React from 'react';
import { useRouter } from 'expo-router';
import { GlassTabBar, type GlassTabItem } from '@/components/GlassTabBar';
import { useUnreadMessageCount } from '@/lib/unreadMessages';

export type Panel = 'student' | 'expert' | 'admin';

interface PanelTabBarProps {
  panel: Panel;
  /** Current section key, e.g. 'sos' or 'settings'. */
  active: string;
  /** Peer student ke bar mein Peer tab bhi hota hai. */
  isPeer?: boolean;
  registration?: string;
}

/**
 * SOS aur Settings page par bhi wahi neeche wala tab bar jo home par
 * hai, taaki ye page alag screen na lagein aur back button ki zaroorat
 * na pade. Home ke andar wale tab (Mood, Community, Logs) home page
 * ko tab param ke saath kholte hain.
 */
export function PanelTabBar({ panel, active, isPeer, registration }: PanelTabBarProps) {
  const router = useRouter();
  const unreadMessages = useUnreadMessageCount();
  const go = (href: string) => () => {
    if (href) router.replace(href as never);
  };

  let items: GlassTabItem[] = [];
  if (panel === 'student') {
    const reg = registration ? `&registration=${registration}` : '';
    const regOnly = registration ? `?registration=${registration}` : '';
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: go(`/student/student-home?tab=home${reg}`) },
      { key: 'mood', label: 'Mood', icon: 'happy', active: active === 'mood', onPress: go(`/student/student-home?tab=mood${reg}`) },
      ...(isPeer
        ? [{ key: 'peer', label: 'Peer', icon: 'people' as const, active: active === 'peer', onPress: go(`/student/student-home?tab=peer${reg}`) }]
        : []),
      { key: 'sos', label: 'SOS', icon: 'alert-circle', active: active === 'sos', onPress: active === 'sos' ? () => {} : go('/student/emergency') },
      { key: 'setting', label: 'Settings', icon: 'settings', active: active === 'setting' || active === 'settings', onPress: active === 'setting' || active === 'settings' ? () => {} : go(`/student/student-setting${regOnly}`) },
    ];
  } else if (panel === 'expert') {
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: go('/expert/expert-home?tab=home') },
      { key: 'mood', label: 'Mood', icon: 'happy', active: active === 'mood', onPress: go('/expert/expert-home?tab=mood') },
      { key: 'community', label: 'Community', icon: 'people', active: active === 'community', onPress: go('/expert/expert-home?tab=community') },
      { key: 'settings', label: 'Settings', icon: 'settings', active: active === 'settings', onPress: active === 'settings' ? () => {} : go('/expert/expert-setting') },
    ];
  } else {
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: go('/admin/admin-home?tab=home') },
      { key: 'community', label: 'Community', icon: 'people', active: active === 'community', onPress: go('/admin/admin-home?tab=community') },
      { key: 'logs', label: 'Logs', icon: 'list', active: active === 'logs', onPress: go('/admin/admin-home?tab=logs') },
      { key: 'messages', label: 'Messages', icon: 'chatbubbles', active: false, badge: unreadMessages, onPress: go('/admin/message') },
      { key: 'settings', label: 'Settings', icon: 'settings', active: active === 'settings', onPress: active === 'settings' ? () => {} : go('/admin/admin-setting') },
    ];
  }

  return <GlassTabBar items={items} />;
}
