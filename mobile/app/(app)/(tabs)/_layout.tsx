import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthContext';
import { ROLE_TAB_CONFIG, TabRouteName } from '../../../src/auth/role-config';
import { useAppTheme } from '../../../src/theme/ThemeProvider';

const ALL_TABS: TabRouteName[] = ['home', 'operations', 'workflows', 'ai-hub', 'more'];

export default function RoleTabsLayout() {
  const { session } = useAuth();
  const { palette } = useAppTheme();

  const roleTabs = session ? ROLE_TAB_CONFIG[session.role] : ROLE_TAB_CONFIG.STUDENT;
  const tabMap = new Map(roleTabs.map((t) => [t.route, t]));

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: palette.primary },
        headerTintColor: '#FFFFFF',
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.textMuted,
      }}
    >
      {ALL_TABS.map((routeName) => {
        const descriptor = tabMap.get(routeName);
        return (
          <Tabs.Screen
            key={routeName}
            name={routeName}
            options={{
              title: descriptor?.title ?? routeName,
              href: descriptor ? undefined : null,
              tabBarIcon: ({ color, size }) => (
                <Ionicons
                  name={(descriptor?.icon || 'ellipse') as keyof typeof Ionicons.glyphMap}
                  size={size}
                  color={typeof color === 'string' ? color : palette.text}
                />
              ),
            }}
          />
        );
      })}
    </Tabs>
  );
}
