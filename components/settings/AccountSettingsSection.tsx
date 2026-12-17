// Profile edit, notification/reminder prefs, blocked users, data export.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useState } from 'react';
import { Platform, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useUpdateBio, useUpdateProfileDetails } from '@/api/Profile';
import { supabase } from '@/lib/supabase';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { exportMyData } from '@/lib/dataExport';
import {
  normalizePhone,
  notificationsPrefKey, REMINDER_HOURS, reminderHourKey, reminderNotificationIdKey,
} from '@/lib/accountSettings';
import { validatePhone, validateText } from '@/lib/validation';
import {
  cancelDailyMoodReminder, ensureDailyMoodReminder, registerForPushNotificationsAsync,
  revokeCurrentDevicePushToken, waitForPushRegistration,
} from '@/lib/notificationService';
import type { Profile } from '@/types/Profile';
import { Alert } from '@/lib/appAlert';

const inputStyle = {
  borderWidth: 1, borderColor: Colors.border, borderRadius: 16, paddingHorizontal: 16,
  minHeight: 56, color: Colors.text, backgroundColor: Colors.white, marginBottom: 10,
} as const;
const labelStyle = { color: Colors.text, fontWeight: '600' as const, marginBottom: 6 };
const buttonStyle = {
  backgroundColor: Colors.buttonPrimary, borderRadius: 16, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 16, paddingHorizontal: 12,
};

export function AccountSettingsSection({ profile, userId }: { profile: Profile | null; userId: string | null }) {
  const updateDetails = useUpdateProfileDetails();
  const updateBio = useUpdateBio();
  const { blockedIds, unblock } = useBlockedUsers(userId);
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [notificationsOn, setNotificationsOn] = useState(true);
  const [reminderHour, setReminderHour] = useState<number>(18);
  const [blockedNames, setBlockedNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile) { setPhone(String(profile.phone_number ?? '')); }
  }, [profile?.id, profile?.phone_number]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (profile) { setBio(profile.bio ?? ''); }
  }, [profile?.id, profile?.bio]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const [pref, hour] = await AsyncStorage.multiGet([notificationsPrefKey(userId), reminderHourKey(userId)])
        .then((rows) => rows.map(([, v]) => v));
      setNotificationsOn(pref !== 'false');
      const parsed = Number(hour);
      if (REMINDER_HOURS.includes(parsed as typeof REMINDER_HOURS[number])) setReminderHour(parsed);
    })();
  }, [userId]);

  useEffect(() => {
    const ids = [...blockedIds];
    if (!ids.length) { setBlockedNames({}); return; }
    void (async () => {
      const { data } = await supabase.from('public_profiles').select('id, name').in('id', ids);
      const names: Record<string, string> = {};
      (data ?? []).forEach((row: { id: string; name: string }) => { names[row.id] = row.name; });
      setBlockedNames(names);
    })();
  }, [blockedIds]);

  if (!userId || !profile) return null;

  const saveDetails = async () => {
    if (busy) return;
    // Registration accepted any 10 digits, so an unchanged registered
    // number must not be re-validated (or re-saved) here — that used to
    // block saving the bio. Only a changed phone is validated strictly,
    // and an invalid changed phone blocks only the phone, not the bio.
    // Central validators: a changed phone must be a real Indian mobile
    // (letters/symbols/short numbers rejected, +91/91 prefixes
    // normalized to the 10 digits that get stored); the bio is capped
    // and stripped of control characters. An empty bio is allowed --
    // it clears the bio.
    const phoneCheck = validatePhone(phone);
    const existingPhone = normalizePhone(String(profile.phone_number ?? ''));
    const phoneChanged = phoneCheck.ok
      ? phoneCheck.value !== existingPhone
      : normalizePhone(phone) !== existingPhone;
    const bioCheck = validateText(bio, { label: 'Bio', maxLength: 300, required: false });
    const bioChanged = bio.trim() !== (profile.bio ?? '').trim();
    const phoneInvalid = phoneChanged && !phoneCheck.ok;
    const bioInvalid = bioChanged && !bioCheck.ok;
    if (!phoneChanged && !bioChanged) {
      Alert.alert('No changes', 'Your profile details are already up to date.');
      return;
    }
    if (phoneInvalid && !bioChanged) {
      Alert.alert('Check phone', 'Phone was not saved. Enter a valid 10-digit mobile number starting with 6-9.');
      return;
    }
    if (bioInvalid && !phoneChanged) {
      Alert.alert('Check bio', bioCheck.ok ? 'Bio was not saved.' : bioCheck.error);
      return;
    }
    setBusy(true);
    let phoneSaved = false;
    let phoneFailed = false;
    let bioSaved = false;
    let bioFailed = false;
    try {
      if (phoneChanged && !phoneInvalid) {
        try {
          await updateDetails.mutateAsync({ id: userId, phoneNumber: phoneCheck.ok ? phoneCheck.value : normalizePhone(phone) });
          phoneSaved = true;
        } catch { phoneFailed = true; }
      }
      if (bioChanged && !bioInvalid) {
        try {
          await updateBio.mutateAsync({ id: userId, bio: bioCheck.ok ? bioCheck.value : '' });
          bioSaved = true;
        } catch { bioFailed = true; }
      }
    } finally { setBusy(false); }

    const saved = [
      ...(phoneSaved ? ['Phone saved.'] : []),
      ...(bioSaved ? ['Bio saved.'] : []),
    ];
    const notSaved = [
      ...(phoneInvalid ? ['Phone was not saved. Enter a valid 10-digit mobile number starting with 6-9.'] : []),
      ...(phoneFailed ? ['Phone could not be saved. Please try again.'] : []),
      ...(bioInvalid && !bioCheck.ok ? [`Bio was not saved. ${bioCheck.error}`] : []),
      ...(bioFailed ? ['Bio could not be saved yet. Please try again.'] : []),
    ];
    if (!notSaved.length) {
      Alert.alert('Saved', saved.join(' ') || 'Your profile details were updated.');
    } else if (saved.length) {
      Alert.alert('Partly saved', [...saved, ...notSaved].join(' '));
    } else {
      Alert.alert('Save failed', notSaved.join(' '));
    }
  };

  const toggleNotifications = async (value: boolean) => {
    if (busy) return;
    setNotificationsOn(value);
    setBusy(true);
    let prefSaved = false;
    try {
      // Save the preference first: registration checks it before
      // persisting a token, so an in-flight registration cannot undo
      // turning notifications off.
      await AsyncStorage.setItem(notificationsPrefKey(userId), String(value));
      prefSaved = true;
      if (!value) {
        await waitForPushRegistration(userId).catch(() => {});
        const revoked = await revokeCurrentDevicePushToken(userId);
        const reminderCancelled = await cancelDailyMoodReminder(userId);
        const failures = [
          ...(revoked ? [] : ['removal of this device\'s push token could not be confirmed']),
          ...(reminderCancelled ? [] : ['the daily reminder could not be cancelled']),
        ];
        if (failures.length) {
          Alert.alert('Notifications off',
            `Notifications are off, but ${failures.join(' and ')}. Please turn notifications on and off again to retry.`);
        }
      } else {
        // Let any registration started while off settle first, otherwise
        // the deduplicated in-flight job would swallow this re-register.
        await waitForPushRegistration(userId).catch(() => {});
        const token = await registerForPushNotificationsAsync(userId);
        await ensureDailyMoodReminder(userId);
        if (!token) {
          Alert.alert('Notifications on',
            'Notifications are on, but this device could not be registered for push yet. Check notification permission in your phone settings, then turn notifications off and on again.');
        }
      }
    } catch {
      if (!prefSaved) setNotificationsOn(!value);
      Alert.alert('Notifications',
        prefSaved
          ? 'Your notification setting was saved, but it could not be fully applied. Please turn notifications off and on again to retry.'
          : 'Your notification setting could not be saved. Please try again.');
    } finally { setBusy(false); }
  };

  const chooseReminder = async (hour: number) => {
    if (busy) return;
    if (!(REMINDER_HOURS as readonly number[]).includes(hour)) return;
    const previousHour = reminderHour;
    setBusy(true);
    try {
      if (notificationsOn) {
        // Check permission before touching the existing reminder or the
        // saved hour, so a denied permission leaves both as they were.
        const permission = await Notifications.getPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Notifications off', 'Allow notifications in your phone settings to get the daily reminder.');
          return;
        }
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('reminders', {
            name: 'Reminders',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#7452C2',
          });
        }
        // Schedule the replacement before cancelling the old reminder, so
        // a scheduling failure never leaves the user with no reminder.
        const id = await Notifications.scheduleNotificationAsync({
          content: { title: '😊 Mood check-in', body: 'How are you feeling right now?', data: { type: 'mood_reminder' }, sound: true },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: 'reminders' },
        });
        const oldId = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
        try {
          await AsyncStorage.multiSet([
            [reminderHourKey(userId), String(hour)],
            [reminderNotificationIdKey(userId), id],
          ]);
        } catch (error) {
          // Roll back the new reminder; the old one is still scheduled
          // and its stored ID/hour still describe it.
          await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
          throw error;
        }
        setReminderHour(hour);
        if (oldId && oldId !== id) {
          await Notifications.cancelScheduledNotificationAsync(oldId).catch(() => {});
        }
      } else {
        // Notifications are off: just remember the hour for when they
        // are turned back on; ensureDailyMoodReminder will use it.
        await AsyncStorage.setItem(reminderHourKey(userId), String(hour));
        setReminderHour(hour);
      }
    } catch {
      setReminderHour(previousHour);
      Alert.alert('Reminder not updated', 'Your daily reminder could not be updated. Please try again.');
    } finally { setBusy(false); }
  };

  const exportData = async () => {
    setBusy(true);
    try { await exportMyData(userId, profile); }
    catch { Alert.alert('Export failed', 'Your data could not be exported. Please try again.'); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ width: '100%', marginTop: 8 }}>
      <Text style={{ fontSize: 17, fontWeight: 'bold', color: Colors.primary, marginBottom: 10 }}>Profile & Preferences</Text>
      <Text style={labelStyle}>Bio</Text>
      <TextInput value={bio} onChangeText={setBio} multiline maxLength={300}
        placeholder="Write a short bio about yourself"
        accessibilityLabel="Bio" style={[inputStyle, { minHeight: 84, paddingTop: 14, textAlignVertical: 'top' }]} />
      <Text style={labelStyle}>Phone number</Text>
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={15}
        accessibilityLabel="Phone number" style={inputStyle} />
      <TouchableOpacity onPress={() => { void saveDetails(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Save profile details" style={buttonStyle}>
        <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Save details</Text>
      </TouchableOpacity>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 8 }}>
        <Text style={{ color: Colors.text, fontWeight: '600', flex: 1 }}>Notifications</Text>
        <Switch value={notificationsOn} onValueChange={(v) => { void toggleNotifications(v); }}
          disabled={busy} accessibilityLabel="Notifications"
          trackColor={{ false: '#D9CDEE', true: Colors.primary }} thumbColor="#FFFFFF" />
      </View>
      <Text style={labelStyle}>Daily mood reminder</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16 }}>
        {REMINDER_HOURS.map((hour) => (
          <TouchableOpacity key={hour} onPress={() => { void chooseReminder(hour); }} disabled={busy}
            accessibilityRole="button" accessibilityLabel={`Reminder at ${hour}:00`}
            accessibilityState={{ selected: reminderHour === hour }}
            style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 16, minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 8, backgroundColor: reminderHour === hour ? Colors.accentLight : Colors.white }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>{hour}:00</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={labelStyle}>Blocked users</Text>
      {blockedIds.size === 0 ? (
        <Text style={{ color: Colors.textSecondary, marginBottom: 16 }}>You have not blocked anyone.</Text>
      ) : [...blockedIds].map((id) => (
        <View key={id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 6 }}>
          <Text style={{ color: Colors.text, flex: 1 }} numberOfLines={1}>{blockedNames[id] ?? 'Blocked user'}</Text>
          <TouchableOpacity onPress={() => { void unblock(id); }} accessibilityRole="button"
            accessibilityLabel={`Unblock ${blockedNames[id] ?? 'user'}`} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Unblock</Text>
          </TouchableOpacity>
        </View>
      ))}

      <TouchableOpacity onPress={() => { void exportData(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Export my data" style={buttonStyle}>
        <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Export my data</Text>
      </TouchableOpacity>
    </View>
  );
}
