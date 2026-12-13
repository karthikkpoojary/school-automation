import React, { useState } from 'react';
import { FlatList, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../src/api/client';
import { SelectedInstitution, useAuth } from '../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../src/components/ui/Primitives';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { spacing } from '../../src/theme/tokens';

export default function InstitutionSelectScreen() {
  const { palette } = useAppTheme();
  const { setSelectedInstitution } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['institutions-directory', search],
    queryFn: () =>
      apiFetch<SelectedInstitution[]>(
        `/institutions/directory${search ? `?q=${encodeURIComponent(search)}` : ''}`,
        { skipAuth: true },
      ),
  });

  const handleSelect = (inst: SelectedInstitution) => {
    setSelectedInstitution(inst);
    router.push('/(auth)/login');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <View style={styles.container}>
        <Text style={[styles.heading, { color: palette.text }]}>Select Your Institution</Text>
        <Text style={[styles.sub, { color: palette.textMuted }]}>
          Choose your school or college, or continue as Platform Super Admin.
        </Text>

        <FormField
          label="Search school, college or city"
          value={search}
          onChangeText={setSearch}
          placeholder="e.g. Vidya Bharati or Navodaya"
          autoCapitalize="none"
        />

        <AsyncStateView
          isLoading={isLoading}
          isError={isError}
          errorMessage={error instanceof Error ? error.message : undefined}
          data={data}
          isEmpty={data?.length === 0}
          emptyTitle="No matching institutions"
          emptySubtitle="Try another name, code or city."
          onRetry={refetch}
        >
          {(institutions) => (
            <FlatList
              data={institutions}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}
              renderItem={({ item }) => (
                <Pressable onPress={() => handleSelect(item)}>
                  <AppCard>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.instName, { color: palette.text }]}>{item.name}</Text>
                      <StatusBadge label={item.institutionType} tone="info" />
                    </View>
                    <Text style={[styles.instMeta, { color: palette.textMuted }]}>
                      {item.city}, {item.state} • Code: {item.code}
                    </Text>
                  </AppCard>
                </Pressable>
              )}
            />
          )}
        </AsyncStateView>

        <AppButton
          title="Platform Super Admin Login"
          variant="outline"
          onPress={() => {
            setSelectedInstitution(null);
            router.push('/(auth)/login');
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: spacing.lg },
  heading: { fontSize: 24, fontWeight: '800', marginBottom: 4 },
  sub: { fontSize: 14, marginBottom: spacing.lg },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  instName: { fontSize: 16, fontWeight: '700', flex: 1 },
  instMeta: { fontSize: 13, marginTop: 6 },
});
