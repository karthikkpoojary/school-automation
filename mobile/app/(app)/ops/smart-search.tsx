import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { AppCard, AsyncStateView, FormField, StatusBadge } from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface SearchChunk {
  id: string;
  documentId: string;
  content: string;
}

export default function SmartSearchScreen() {
  const { palette } = useAppTheme();
  const [query, setQuery] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['doc-search', query],
    queryFn: () => apiFetch<SearchChunk[]>(`/l2/ops/documents/search?q=${encodeURIComponent(query)}`),
    enabled: query.trim().length >= 2,
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>Institutional Document Search</Text>
      <FormField
        label="Search approved circulars, handbooks & policies"
        value={query}
        onChangeText={setQuery}
        placeholder="Type at least 2 characters..."
      />

      {query.trim().length < 2 ? (
        <AppCard>
          <Text style={{ color: palette.textMuted }}>
            Results are automatically filtered by your institution and role permissions.
          </Text>
        </AppCard>
      ) : (
        <AsyncStateView
          isLoading={isLoading}
          isError={isError}
          errorMessage={error instanceof Error ? error.message : undefined}
          data={data}
          isEmpty={data?.length === 0}
          emptyTitle="No matching passages"
          emptySubtitle="Try another keyword or check with administration."
          onRetry={refetch}
        >
          {(chunks) => (
            <View style={{ gap: spacing.sm }}>
              {chunks.map((c) => (
                <AppCard key={c.id} style={{ gap: 6 }}>
                  <StatusBadge label="Approved Document" tone="success" />
                  <Text style={{ color: palette.text, fontSize: 13 }}>{c.content}</Text>
                </AppCard>
              ))}
            </View>
          )}
        </AsyncStateView>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 20, fontWeight: '800' },
});
