export interface AppPalette {
  mode: 'light' | 'dark';
  primary: string;
  primarySoft: string;
  accent: string;
  accentSoft: string;
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  textOnPrimary: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
}

export const lightPalette: AppPalette = {
  mode: 'light',
  primary: '#0B1F3A',
  primarySoft: '#E2E8F0',
  accent: '#0D9488',
  accentSoft: '#CCFBF1',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
  textOnPrimary: '#FFFFFF',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  info: '#2563EB',
  infoSoft: '#DBEAFE',
};

export const darkPalette: AppPalette = {
  mode: 'dark',
  primary: '#1E3A5F',
  primarySoft: '#172554',
  accent: '#14B8A6',
  accentSoft: '#134E4A',
  background: '#090F1A',
  surface: '#111C2E',
  surfaceElevated: '#16243B',
  border: '#1E293B',
  text: '#F8FAFC',
  textMuted: '#94A3B8',
  textOnPrimary: '#FFFFFF',
  success: '#22C55E',
  successSoft: '#14532D',
  warning: '#F59E0B',
  warningSoft: '#451A03',
  danger: '#EF4444',
  dangerSoft: '#450A0A',
  info: '#60A5FA',
  infoSoft: '#1E3A8A',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 9999,
} as const;
