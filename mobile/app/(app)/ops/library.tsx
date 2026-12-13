import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface Book {
  id: string;
  title: string;
  author: string;
  category: string;
  totalCopies: number;
  availableCopies: number;
}

interface LibTxn {
  id: string;
  status: string;
  dueAt: string;
  finePaise: string;
  book: { title: string };
  student?: { firstName: string; lastName: string } | null;
}

export default function LibraryScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canManage = Boolean(session?.permissions?.includes('library:manage'));
  const [q, setQ] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const booksQuery = useQuery({
    queryKey: ['library-books', q],
    queryFn: () => apiFetch<Book[]>(`/library/books${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });

  const txnsQuery = useQuery({
    queryKey: ['library-txns'],
    queryFn: () => apiFetch<LibTxn[]>('/library/transactions?status=ISSUED'),
    enabled: canManage,
  });

  const returnMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ fineInr: number }>(`/library/transactions/${id}/return`, { method: 'POST' }),
    onSuccess: (res) => {
      setNotice(`Book returned. Fine assessed: ₹${res.fineInr}.`);
      queryClient.invalidateQueries({ queryKey: ['library-books'] });
      queryClient.invalidateQueries({ queryKey: ['library-txns'] });
    },
  });

  const overdueMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ remindersQueued: number }>('/library/overdue-reminders/send', { method: 'POST' }),
    onSuccess: (res) => setNotice(`Sent ${res.remindersQueued} overdue book reminder(s).`),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={booksQuery.isRefetching} onRefresh={() => { void booksQuery.refetch(); }} />
      }
    >
      {notice ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{notice}</Text>
        </AppCard>
      ) : null}

      <FormField label="Search Books" value={q} onChangeText={setQ} placeholder="Title, Author or ISBN" />

      {canManage ? (
        <AppButton
          title="Send Overdue Book Reminders"
          variant="outline"
          loading={overdueMutation.isPending}
          onPress={() => overdueMutation.mutate()}
        />
      ) : null}

      <AsyncStateView
        isLoading={booksQuery.isLoading}
        isError={booksQuery.isError}
        errorMessage={booksQuery.error instanceof Error ? booksQuery.error.message : undefined}
        data={booksQuery.data}
        isEmpty={booksQuery.data?.length === 0}
        emptyTitle="No books found"
        emptySubtitle="Library catalog records will appear here."
        onRetry={booksQuery.refetch}
      >
        {(books) => (
          <View style={{ gap: spacing.sm }}>
            {books.map((b) => (
              <AppCard key={b.id} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>{b.title}</Text>
                  <StatusBadge
                    label={`${b.availableCopies}/${b.totalCopies} avail`}
                    tone={b.availableCopies > 0 ? 'success' : 'danger'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {b.author} • {b.category}
                </Text>
              </AppCard>
            ))}
          </View>
        )}
      </AsyncStateView>

      {canManage && txnsQuery.data?.length ? (
        <AppCard style={{ gap: spacing.sm }}>
          <Text style={[styles.heading, { color: palette.text }]}>Active Loans</Text>
          {txnsQuery.data.map((t) => (
            <View key={t.id} style={styles.between}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.text, fontWeight: '600' }}>{t.book.title}</Text>
                <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                  Due: {t.dueAt.slice(0, 10)}
                </Text>
              </View>
              <AppButton title="Return" variant="accent" onPress={() => returnMutation.mutate(t.id)} />
            </View>
          ))}
        </AppCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 17, fontWeight: '700' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
