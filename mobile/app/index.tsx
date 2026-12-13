import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/auth/AuthContext';
import { useAppTheme } from '../src/theme/ThemeProvider';

export default function SplashScreen() {
  const { isHydrating, session } = useAuth();
  const { palette } = useAppTheme();
  const router = useRouter();

  useEffect(() => {
    if (isHydrating) return;
    if (session) {
      router.replace('/(app)/(tabs)/home');
    } else {
      router.replace('/(auth)/institution-select');
    }
  }, [isHydrating, session, router]);

  return (
    <View style={[styles.container, { backgroundColor: palette.primary }]}>
      <Text style={styles.logo}>EduOps India</Text>
      <Text style={styles.tagline}>Unified School & College Automation</Text>
      <ActivityIndicator size="large" color={palette.accent} style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  logo: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  tagline: {
    color: '#CBD5E1',
    fontSize: 14,
    marginTop: 8,
  },
  spinner: {
    marginTop: 32,
  },
});
