import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { apiFetch } from '../api/client';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function usePushRegistration(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    let active = true;
    (async () => {
      try {
        const { status: existing } = await Notifications.getPermissionsAsync();
        let finalStatus = existing;
        if (existing !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== 'granted' || !active) return;

        const tokenRes = await Notifications.getExpoPushTokenAsync();
        if (tokenRes?.data && active) {
          await apiFetch('/auth/devices', {
            method: 'POST',
            body: JSON.stringify({
              expoToken: tokenRes.data,
              platform: Platform.OS === 'ios' ? 'ios' : 'android',
            }),
          });
        }
      } catch {
        // Device simulators or offline runs gracefully skip token registration
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled]);
}
