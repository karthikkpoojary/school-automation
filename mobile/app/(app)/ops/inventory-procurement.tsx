import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../../src/api/client';
import {
  AppButton,
  AppCard,
  AsyncStateView,
  FormField,
  StatusBadge,
} from '../../../src/components/ui/Primitives';
import { useAppTheme } from '../../../src/theme/ThemeProvider';
import { spacing } from '../../../src/theme/tokens';

interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
}

export default function InventoryProcurementScreen() {
  const { palette } = useAppTheme();
  const queryClient = useQueryClient();
  const [dept, setDept] = useState('');
  const [itemName, setItemName] = useState('');
  const [qty, setQty] = useState('10');
  const [unitPrice, setUnitPrice] = useState('500');
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['inventory-items'],
    queryFn: () => apiFetch<InventoryItem[]>('/inventory/items'),
  });

  const prMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ requestNumber: string }>('/procurement/requests', {
        method: 'POST',
        body: JSON.stringify({
          departmentName: dept,
          items: [{ name: itemName, quantity: Number(qty) || 1, unitPriceInr: Number(unitPrice) || 100 }],
        }),
      }),
    onSuccess: (res) => {
      setDept('');
      setItemName('');
      setNotice(`Purchase Request ${res.requestNumber} submitted.`);
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
    },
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

      <AppCard style={{ gap: spacing.xs }}>
        <Text style={[styles.heading, { color: palette.text }]}>Submit Purchase Request</Text>
        <FormField label="Department" value={dept} onChangeText={setDept} placeholder="Science Lab" />
        <FormField label="Item Description" value={itemName} onChangeText={setItemName} />
        <FormField label="Quantity" value={qty} onChangeText={setQty} keyboardType="number-pad" />
        <FormField label="Estimated Unit Price (INR)" value={unitPrice} onChangeText={setUnitPrice} keyboardType="number-pad" />
        <AppButton title="Submit Request" loading={prMutation.isPending} onPress={() => prMutation.mutate()} />
      </AppCard>

      <Text style={[styles.heading, { color: palette.text }]}>Current Inventory Stock</Text>
      <AsyncStateView
        isLoading={isLoading}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : undefined}
        data={data}
        isEmpty={data?.length === 0}
        emptyTitle="No inventory items"
        emptySubtitle="Added store items and stock counts appear here."
        onRetry={refetch}
      >
        {(items) => (
          <View style={{ gap: spacing.sm }}>
            {items.map((item) => (
              <AppCard key={item.id} style={{ gap: 4 }}>
                <View style={styles.between}>
                  <Text style={{ color: palette.text, fontWeight: '700' }}>{item.name}</Text>
                  <StatusBadge
                    label={`${item.quantityOnHand} ${item.unit}`}
                    tone={item.quantityOnHand <= item.reorderLevel ? 'danger' : 'success'}
                  />
                </View>
                <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                  SKU: {item.sku} • Reorder Level: {item.reorderLevel}
                </Text>
              </AppCard>
            ))}
          </View>
        )}
      </AsyncStateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 17, fontWeight: '700' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
