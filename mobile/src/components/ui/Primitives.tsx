import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing } from '../../theme/tokens';

export function AppCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const { palette, isDark } = useAppTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          shadowOpacity: isDark ? 0 : 0.05,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function StatusBadge({
  label,
  tone = 'info',
}: {
  label: string;
  tone?: 'success' | 'warning' | 'danger' | 'info';
}) {
  const { palette } = useAppTheme();
  const colorMap = {
    success: { fg: palette.success, bg: palette.successSoft },
    warning: { fg: palette.warning, bg: palette.warningSoft },
    danger: { fg: palette.danger, bg: palette.dangerSoft },
    info: { fg: palette.info, bg: palette.infoSoft },
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: colorMap.bg }]}>
      <Text style={[styles.badgeText, { color: colorMap.fg }]}>{label}</Text>
    </View>
  );
}

export function KpiMetricTile({
  label,
  value,
  sublabel,
  accentTone = 'accent',
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  accentTone?: 'accent' | 'primary' | 'warning' | 'danger';
}) {
  const { palette } = useAppTheme();
  const barColor = {
    accent: palette.accent,
    primary: palette.primary,
    warning: palette.warning,
    danger: palette.danger,
  }[accentTone];

  return (
    <AppCard style={styles.kpiTile}>
      <View style={[styles.kpiStrip, { backgroundColor: barColor }]} />
      <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.kpiValue, { color: palette.text }]}>{value}</Text>
      {sublabel ? (
        <Text style={[styles.kpiSub, { color: palette.textMuted }]} numberOfLines={1}>
          {sublabel}
        </Text>
      ) : null}
    </AppCard>
  );
}

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'accent' | 'outline';
  loading?: boolean;
  disabled?: boolean;
}) {
  const { palette } = useAppTheme();
  const bg =
    variant === 'primary'
      ? palette.primary
      : variant === 'accent'
        ? palette.accent
        : 'transparent';
  const textColor = variant === 'outline' ? palette.primary : palette.textOnPrimary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? palette.border : bg,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled || loading ? 0.55 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <Text style={[styles.buttonText, { color: textColor }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function FormField({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const { palette } = useAppTheme();
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: palette.text }]}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.textMuted}
        {...props}
        style={[
          styles.input,
          {
            color: palette.text,
            backgroundColor: palette.surface,
            borderColor: error ? palette.danger : palette.border,
          },
          props.style,
        ]}
      />
      {error ? <Text style={[styles.fieldError, { color: palette.danger }]}>{error}</Text> : null}
    </View>
  );
}

export function AsyncStateView<T>({
  isLoading,
  isError,
  errorMessage,
  data,
  isEmpty,
  emptyTitle = 'Nothing here yet',
  emptySubtitle = 'Records will appear once added.',
  onRetry,
  children,
}: {
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  data: T | undefined;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptySubtitle?: string;
  onRetry?: () => void;
  children: (resolved: T) => React.ReactNode;
}) {
  const { palette } = useAppTheme();

  if (isLoading) {
    return (
      <View style={styles.stateBox}>
        <ActivityIndicator size="large" color={palette.accent} />
        <Text style={[styles.stateText, { color: palette.textMuted }]}>Loading live data...</Text>
      </View>
    );
  }

  if (isError || data === undefined) {
    return (
      <AppCard style={styles.stateCard}>
        <Text style={[styles.stateHeading, { color: palette.danger }]}>Unable to load</Text>
        <Text style={[styles.stateText, { color: palette.textMuted }]}>
          {errorMessage || 'Check your connection and try again.'}
        </Text>
        {onRetry ? <AppButton title="Retry" onPress={onRetry} variant="accent" /> : null}
      </AppCard>
    );
  }

  if (isEmpty) {
    return (
      <AppCard style={styles.stateCard}>
        <Text style={[styles.stateHeading, { color: palette.text }]}>{emptyTitle}</Text>
        <Text style={[styles.stateText, { color: palette.textMuted }]}>{emptySubtitle}</Text>
      </AppCard>
    );
  }

  return <>{children(data)}</>;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.lg,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    elevation: 2,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  kpiTile: {
    flex: 1,
    minWidth: '46%',
    overflow: 'hidden',
  },
  kpiStrip: {
    height: 3,
    width: 28,
    borderRadius: 2,
    marginBottom: spacing.sm,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
  },
  kpiSub: {
    fontSize: 11,
    marginTop: 4,
  },
  button: {
    minHeight: 46,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  fieldWrap: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    fontSize: 15,
  },
  fieldError: {
    fontSize: 12,
    marginTop: 4,
  },
  stateBox: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.md,
  },
  stateCard: {
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.md,
  },
  stateHeading: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateText: {
    fontSize: 14,
    textAlign: 'center',
  },
});
