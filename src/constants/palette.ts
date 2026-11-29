import { useColorScheme } from 'react-native';

export const AppPalette = {
  light: {
    primary: '#0D9488',
    primaryDark: '#0F766E',
    primarySoft: '#CCFBF1',
    primarySurface: '#F0FDFA',
    background: '#F8FAFC',
    card: '#FFFFFF',
    cardAlt: '#F1F5F9',
    border: '#E2E8F0',
    text: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#94A3B8',
    normal: '#10B981',
    normalSoft: '#ECFDF5',
    high: '#EF4444',
    highSoft: '#FEF2F2',
    low: '#D97706',
    lowSoft: '#FFFBEB',
    info: '#0284C7',
    infoSoft: '#E0F2FE',
  },
  dark: {
    primary: '#14B8A6',
    primaryDark: '#0D9488',
    primarySoft: '#134E4A',
    primarySurface: '#0F2928',
    background: '#0F172A',
    card: '#1E293B',
    cardAlt: '#263348',
    border: '#334155',
    text: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#64748B',
    normal: '#34D399',
    normalSoft: '#064E3B',
    high: '#F87171',
    highSoft: '#450A0A',
    low: '#FBBF24',
    lowSoft: '#451A03',
    info: '#38BDF8',
    infoSoft: '#0C4A6E',
  },
} as const;

export type PaletteColors = (typeof AppPalette)['light'] | (typeof AppPalette)['dark'];

export function useAppPalette(): PaletteColors {
  const scheme = useColorScheme();
  return scheme === 'dark' ? AppPalette.dark : AppPalette.light;
}
