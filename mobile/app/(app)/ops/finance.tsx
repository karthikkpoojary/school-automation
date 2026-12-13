import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/auth/AuthContext';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface InvoiceItem {
  id: string;
  invoiceNo: string;
  title: string;
  amountPaise: string;
  paidPaise: string;
  dueDate: string;
  status: string;
  student: { firstName: string; lastName: string; admissionNumber: string };
  transactions: Array<{ id: string; receiptNumber: string; amountPaise: string; paymentMode: string }>;
}

export default function FinanceScreen() {
  const { palette } = useAppTheme();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const canManage = Boolean(session?.permissions?.includes('finance:manage'));
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['finance-invoices'],
    queryFn: () => apiFetch<InvoiceItem[]>('/finance/invoices'),
  });

  const payMutation = useMutation({
    mutationFn: (vars: { invoiceId: string; amountPaise: number }) =>
      apiFetch<{ receiptNumber: string }>('/finance/payments/record', {
        method: 'POST',
        idempotencyKey: `mob-pay-${vars.invoiceId}-${Date.now()}`,
        body: JSON.stringify({
          invoiceId: vars.invoiceId,
          amountPaise: vars.amountPaise,
          paymentMode: 'UPI_MANUAL',
        }),
      }),
    onSuccess: (txn) => {
      setNotice(`Payment captured! Receipt: ${txn.receiptNumber}`);
      queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
    },
  });

  const reminderMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ remindersQueued: number }>('/finance/reminders/send', { method: 'POST' }),
    onSuccess: (res) => setNotice(`Queued ${res.remindersQueued} fee reminder notification(s).`),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />}
    >
      {notice ? (
        <AppCard style={{ backgroundColor: palette.successSoft }}>
          <Text style={{ color: palette.success, fontWeight: '600' }}>{notice}</Text>
        </AppCard>
      ) : null}

      {canManage ? (
        <AppButton
          title="Send Overdue & Due Fee Reminders"
          variant="outline"
          loading={reminderMutation.isPending}
          onPress={() => reminderMutation.mutate()}
        />
      ) : null}

      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No fee invoices"
        emptySubtitle="Invoices and digital payment receipts appear here."
        onRetry={refetch}
      >
        {(invoices) => (
          <View style={{ gap: spacing.md }}>
            {invoices.map((inv) => {
              const balancePaise = Number(inv.amountPaise) - Number(inv.paidPaise);
              return (
                <AppCard key={inv.id} style={{ gap: 6 }}>
                  <View style={styles.between}>
                    <Text style={{ color: palette.text, fontWeight: '700', flex: 1 }}>
                      {inv.title}
                    </Text>
                    <StatusBadge
                      label={inv.status}
                      tone={inv.status === 'PAID' ? 'success' : 'warning'}
                    />
                  </View>
                  <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                    {inv.student.firstName} {inv.student.lastName} ({inv.invoiceNo})
                  </Text>
                  <Text style={{ color: palette.text, fontWeight: '600' }}>
                    Balance Due: ₹{(balancePaise / 100).toFixed(2)} • Due {inv.dueDate.slice(0, 10)}
                  </Text>
                  {balancePaise > 0 ? (
                    <AppButton
                      title="Record / Pay Balance"
                      variant="accent"
                      loading={payMutation.isPending}
                      onPress={() =>
                        payMutation.mutate({ invoiceId: inv.id, amountPaise: balancePaise })
                      }
                    />
                  ) : null}
                  {inv.transactions.map((t) => (
                    <Text key={t.id} style={{ color: palette.accent, fontSize: 12 }}>
                      Receipt {t.receiptNumber} • ₹{(Number(t.amountPaise) / 100).toFixed(2)} ({t.paymentMode})
                    </Text>
                  ))}
                </AppCard>
              );
            })}
          </View>
        )}
      </AsyncStateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
