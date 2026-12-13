import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/auth/AuthContext';
import { usePushRegistration } from '../../src/notifications/usePushRegistration';

export default function AppGroupLayout() {
  const { session, isHydrating } = useAuth();
  usePushRegistration(Boolean(session));

  if (!isHydrating && !session) {
    return <Redirect href="/(auth)/institution-select" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="common/notifications" options={{ headerShown: true, title: 'Notifications' }} />
      <Stack.Screen name="common/profile" options={{ headerShown: true, title: 'Profile & Privacy' }} />
      <Stack.Screen name="common/settings" options={{ headerShown: true, title: 'Settings' }} />
      <Stack.Screen name="ops/admissions" options={{ headerShown: true, title: 'Admissions' }} />
      <Stack.Screen name="ops/students" options={{ headerShown: true, title: 'Students' }} />
      <Stack.Screen name="ops/attendance" options={{ headerShown: true, title: 'Attendance' }} />
      <Stack.Screen name="ops/finance" options={{ headerShown: true, title: 'Fees & Receipts' }} />
      <Stack.Screen name="ops/certificates" options={{ headerShown: true, title: 'Certificates & No-Dues' }} />
      <Stack.Screen name="ops/leave" options={{ headerShown: true, title: 'Leave Management' }} />
      <Stack.Screen name="ops/circulars" options={{ headerShown: true, title: 'Circulars & Notices' }} />
      <Stack.Screen name="ops/admin-reports" options={{ headerShown: true, title: 'Daily Reports' }} />
      <Stack.Screen name="ops/library" options={{ headerShown: true, title: 'Library Management' }} />
      <Stack.Screen name="ops/front-office" options={{ headerShown: true, title: 'Front Office' }} />
      <Stack.Screen name="ops/hr" options={{ headerShown: true, title: 'HR & Employees' }} />
      <Stack.Screen name="ops/inventory-procurement" options={{ headerShown: true, title: 'Inventory & Procurement' }} />
      <Stack.Screen name="ops/maintenance" options={{ headerShown: true, title: 'Maintenance Complaints' }} />
      <Stack.Screen name="ops/events" options={{ headerShown: true, title: 'Campus Events' }} />
      <Stack.Screen name="ops/timetable-exams" options={{ headerShown: true, title: 'Timetable & Exams' }} />
      <Stack.Screen name="ops/grievances" options={{ headerShown: true, title: 'Grievance Redressal' }} />
      <Stack.Screen name="ops/smart-search" options={{ headerShown: true, title: 'Document Search' }} />
      <Stack.Screen name="ops/transport" options={{ headerShown: true, title: 'Transport Tracking' }} />
      <Stack.Screen name="ai/chat" options={{ headerShown: true, title: 'AI Assistant' }} />
      <Stack.Screen name="ai/voice" options={{ headerShown: true, title: 'Voice Assistant' }} />
      <Stack.Screen name="ai/analytics" options={{ headerShown: true, title: 'Predictive Analytics' }} />
      <Stack.Screen name="ai/document-verify" options={{ headerShown: true, title: 'Document OCR Verification' }} />
    </Stack>
  );
}
