import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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

interface TelemetryPing {
  id: string;
  vehicleId: string;
  latitude: number;
  longitude: number;
  speedKmph: number;
  etaMinutes: number | null;
  geofenceEvent: string | null;
  recordedAt: string;
}

interface ChildAssignment {
  id: string;
  stopName: string;
  student: { firstName: string; lastName: string };
  route: { routeName: string; vehicle: { id: string; registrationNo: string; driverName: string } };
}

interface FleetVehicle {
  id: string;
  registrationNo: string;
  capacity: number;
  driverName: string;
  latestPing: TelemetryPing | null;
}

export default function TransportTrackingScreen() {
  const { session } = useAuth();
  const { palette } = useAppTheme();
  const qc = useQueryClient();

  const isManager = session?.role === 'TRANSPORT_MANAGER' || session?.role === 'PRINCIPAL_ADMIN';

  const [latInput, setLatInput] = useState('12.9784');
  const [lngInput, setLngInput] = useState('77.6408');
  const [speedInput, setSpeedInput] = useState('28');

  const childBusQuery = useQuery({
    queryKey: ['l3-my-child-bus'],
    queryFn: () =>
      apiFetch<{ assignments: ChildAssignment[]; latestTelemetry: TelemetryPing[] }>('/l3/transport/my-child-bus'),
    enabled: !isManager,
  });

  const fleetQuery = useQuery({
    queryKey: ['l3-fleet-live'],
    queryFn: () => apiFetch<FleetVehicle[]>('/l3/transport/fleet-live'),
    enabled: isManager,
  });

  const pingMutation = useMutation({
    mutationFn: (vehicleId: string) =>
      apiFetch('/l3/transport/telemetry', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId,
          latitude: Number(latInput) || 12.9716,
          longitude: Number(lngInput) || 77.5946,
          speedKmph: Number(speedInput) || 25,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['l3-fleet-live'] }),
  });

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.heading, { color: palette.text }]}>
        {isManager ? 'Live Transport Fleet & Route Ops' : 'My Child School Bus Tracker'}
      </Text>
      <Text style={{ color: palette.textMuted, fontSize: 13 }}>
        {isManager
          ? 'L2-34 & L3-19 Fleet telemetry, geofence triggers and GPS ingestion.'
          : 'L3-19 Privacy-isolated tracking showing only the bus assigned to your child.'}
      </Text>

      {isManager ? (
        <AsyncStateView
          isLoading={fleetQuery.isLoading}
          isError={fleetQuery.isError}
          errorMessage={fleetQuery.error instanceof Error ? fleetQuery.error.message : undefined}
          data={fleetQuery.data}
          isEmpty={fleetQuery.data?.length === 0}
          emptyTitle="No vehicles configured"
          emptySubtitle="Register campus buses to track telemetry."
          onRetry={fleetQuery.refetch}
        >
          {(fleet) => (
            <View style={{ gap: spacing.md }}>
              <AppCard style={{ gap: spacing.xs }}>
                <Text style={{ color: palette.text, fontWeight: '700', fontSize: 14 }}>Simulate GPS Telemetry Ping</Text>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <FormField label="Latitude" value={latInput} onChangeText={setLatInput} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField label="Longitude" value={lngInput} onChangeText={setLngInput} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField label="km/h" value={speedInput} onChangeText={setSpeedInput} keyboardType="numeric" />
                  </View>
                </View>
              </AppCard>

              {fleet.map((v) => (
                <AppCard key={v.id} style={{ gap: 6 }}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: palette.text, fontWeight: '800', fontSize: 16 }}>{v.registrationNo}</Text>
                    <StatusBadge
                      label={v.latestPing?.geofenceEvent || 'NO_PING_YET'}
                      tone={v.latestPing ? 'success' : 'warning'}
                    />
                  </View>
                  <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                    Driver: {v.driverName} • Capacity: {v.capacity}
                  </Text>
                  {v.latestPing ? (
                    <Text style={{ color: palette.text, fontSize: 12 }}>
                      Last GPS: {v.latestPing.latitude.toFixed(4)}, {v.latestPing.longitude.toFixed(4)} •{' '}
                      {v.latestPing.speedKmph} km/h • ETA {v.latestPing.etaMinutes ?? '--'} min
                    </Text>
                  ) : null}
                  <AppButton
                    title="Send GPS Ping"
                    variant="outline"
                    onPress={() => pingMutation.mutate(v.id)}
                    loading={pingMutation.isPending}
                  />
                </AppCard>
              ))}
            </View>
          )}
        </AsyncStateView>
      ) : (
        <AsyncStateView
          isLoading={childBusQuery.isLoading}
          isError={childBusQuery.isError}
          errorMessage={childBusQuery.error instanceof Error ? childBusQuery.error.message : undefined}
          data={childBusQuery.data}
          isEmpty={childBusQuery.data?.assignments.length === 0}
          emptyTitle="No bus route assigned"
          emptySubtitle="Contact transport administration to assign a pickup stop."
          onRetry={childBusQuery.refetch}
        >
          {(payload) => (
            <View style={{ gap: spacing.sm }}>
              {payload.assignments.map((a) => {
                const ping = payload.latestTelemetry.find((p) => p.vehicleId === a.route.vehicle.id);
                return (
                  <AppCard key={a.id} style={{ gap: 6 }}>
                    <View style={styles.rowBetween}>
                      <StatusBadge label={`Bus ${a.route.vehicle.registrationNo}`} tone="info" />
                      <StatusBadge
                        label={ping?.geofenceEvent || 'SCHEDULED'}
                        tone={ping?.geofenceEvent === 'APPROACHING_STOP' ? 'warning' : 'success'}
                      />
                    </View>
                    <Text style={{ color: palette.text, fontWeight: '700', fontSize: 15 }}>
                      {a.student.firstName} {a.student.lastName} — {a.route.routeName}
                    </Text>
                    <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                      Pickup Stop: {a.stopName} • Driver: {a.route.vehicle.driverName}
                    </Text>
                    {ping ? (
                      <Text style={{ color: palette.text, fontSize: 13 }}>
                        Live Speed: {ping.speedKmph} km/h • Estimated Arrival: {ping.etaMinutes ?? 0} mins
                      </Text>
                    ) : (
                      <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                        Waiting for live driver GPS telemetry signal.
                      </Text>
                    )}
                  </AppCard>
                );
              })}
            </View>
          )}
        </AsyncStateView>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '800' },
  rowGap: { flexDirection: 'row', gap: spacing.xs },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
