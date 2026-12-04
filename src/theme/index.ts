/**
 * Kinko design tokens: the Kumo style of the RaijinHub apps (雲, the clouds
 * Raijin lives in). Soft: no outlines, filled cards and pills, Space Grotesk.
 * Colors are role-based so every theme maps them freely.
 */

export type ThemeColors = {
  bg: string;
  surface: string;
  /** A second, slightly raised surface (rows inside cards, inputs). */
  raised: string;
  border: string;
  text: string;
  textDim: string;
  textFaint: string;
  primary: string;
  accent: string;
  danger: string;
  success: string;
  warning: string;
  /** Text and icons on `primary`. */
  onPrimary: string;
};

export type ThemeName = 'kinko' | 'nostr' | 'mono' | 'oled' | 'cyberpunk' | 'bitcoin' | 'light' | 'paper' | 'monoLight';

export type Theme = { name: ThemeName; label: string; dark: boolean; colors: ThemeColors };

export const themes: Record<ThemeName, Theme> = {
  kinko: {
    name: 'kinko',
    label: 'Kinko',
    dark: true,
    colors: {
      bg: '#0E0B07',
      surface: '#1A150D',
      raised: '#251E13',
      border: '#3A2F1D',
      text: '#F6EBD6',
      textDim: '#B09A76',
      textFaint: '#6B5C44',
      primary: '#F2B544',
      accent: '#B98CFF',
      danger: '#FF5C6C',
      success: '#5EE29A',
      warning: '#FF9F43',
      onPrimary: '#1A1206',
    },
  },
  nostr: {
    name: 'nostr',
    label: 'Nostr',
    dark: true,
    colors: {
      bg: '#0B0812',
      surface: '#140F1F',
      raised: '#1D162C',
      border: '#2A2140',
      text: '#E8E0F5',
      textDim: '#8C7DAA',
      textFaint: '#4B4066',
      primary: '#9B4DFF',
      accent: '#F7931A',
      danger: '#FF3B6B',
      success: '#3DFF8B',
      warning: '#FFB000',
      onPrimary: '#FFFFFF',
    },
  },
  mono: {
    name: 'mono',
    label: 'Mono',
    dark: true,
    colors: {
      bg: '#000000',
      surface: '#121212',
      raised: '#1C1C1C',
      border: '#262626',
      text: '#FFFFFF',
      textDim: '#A3A3A3',
      textFaint: '#5C5C5C',
      primary: '#FFFFFF',
      accent: '#F2B544',
      danger: '#FF453A',
      success: '#32D74B',
      warning: '#FF9F0A',
      onPrimary: '#000000',
    },
  },
  oled: {
    name: 'oled',
    label: 'OLED',
    dark: true,
    colors: {
      bg: '#000000',
      surface: '#0B0B0B',
      raised: '#151515',
      border: '#1C1C1C',
      text: '#E6E6E6',
      textDim: '#7A7A7A',
      textFaint: '#3D3D3D',
      primary: '#F2B544',
      accent: '#9B4DFF',
      danger: '#FF3B6B',
      success: '#3DFF8B',
      warning: '#FF9F43',
      onPrimary: '#000000',
    },
  },
  cyberpunk: {
    name: 'cyberpunk',
    label: 'Cyberpunk',
    dark: true,
    colors: {
      bg: '#0A0014',
      surface: '#140726',
      raised: '#1E0D38',
      border: '#2E1350',
      text: '#F2E9FF',
      textDim: '#A07CC8',
      textFaint: '#55377A',
      primary: '#FF2E97',
      accent: '#00F0FF',
      danger: '#FF4D4D',
      success: '#B6FF3D',
      warning: '#FFD60A',
      onPrimary: '#0A0014',
    },
  },
  bitcoin: {
    name: 'bitcoin',
    label: 'Bitcoin',
    dark: true,
    colors: {
      bg: '#0C0C0C',
      surface: '#161616',
      raised: '#202020',
      border: '#2A2A2A',
      text: '#F5F5F5',
      textDim: '#9A9A9A',
      textFaint: '#555555',
      primary: '#F7931A',
      accent: '#FFC56B',
      danger: '#FF4A4A',
      success: '#4ADE80',
      warning: '#FFD60A',
      onPrimary: '#0C0C0C',
    },
  },
  light: {
    name: 'light',
    label: 'Light',
    dark: false,
    colors: {
      bg: '#F5F6FA',
      surface: '#FFFFFF',
      raised: '#EEF0F5',
      border: '#DCE1EA',
      text: '#11151C',
      textDim: '#5B6678',
      textFaint: '#98A2B3',
      primary: '#C98A12',
      accent: '#7A3FD1',
      danger: '#D61F5C',
      success: '#11924A',
      warning: '#D9730B',
      onPrimary: '#FFFFFF',
    },
  },
  paper: {
    name: 'paper',
    label: 'Paper',
    dark: false,
    colors: {
      bg: '#F4EFE6',
      surface: '#FBF8F2',
      raised: '#EFE8DA',
      border: '#DDD3C2',
      text: '#2B241A',
      textDim: '#6E604B',
      textFaint: '#A69A86',
      primary: '#A8700D',
      accent: '#7A3FD1',
      danger: '#C0263F',
      success: '#2E7D32',
      warning: '#C2680A',
      onPrimary: '#FFFFFF',
    },
  },
  monoLight: {
    name: 'monoLight',
    label: 'Mono Light',
    dark: false,
    colors: {
      bg: '#FFFFFF',
      surface: '#F2F2F2',
      raised: '#E8E8E8',
      border: '#E0E0E0',
      text: '#000000',
      textDim: '#5C5C5C',
      textFaint: '#9E9E9E',
      primary: '#000000',
      accent: '#A8700D',
      danger: '#D70015',
      success: '#1B8A3A',
      warning: '#C2680A',
      onPrimary: '#FFFFFF',
    },
  },
};

export const DEFAULT_THEME: ThemeName = 'kinko';

export const THEME_ORDER: ThemeName[] = ['kinko', 'nostr', 'mono', 'oled', 'cyberpunk', 'bitcoin', 'light', 'paper', 'monoLight'];

/** Accent colors the user can put on top of any theme (replaces `primary`). */
export const ACCENT_COLORS = [
  '#F2B544',
  '#9B4DFF',
  '#F7931A',
  '#00F0FF',
  '#00FF66',
  '#FF2E97',
  '#3D8BFF',
  '#FF3B3B',
  '#FFFFFF',
  '#000000',
  '#30D158',
  '#64D2FF',
  '#BF5AF2',
  '#A2845E',
] as const;

/** Black or white text, whichever reads better on `hex`. */
export function readableOn(hex: string): string {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.4 ? '#000000' : '#FFFFFF';
}

/** Kumo: Space Grotesk, big radii, pills, filled surfaces instead of outlines. */
export const fonts = {
  regular: 'SpaceGrotesk_400Regular',
  medium: 'SpaceGrotesk_500Medium',
  bold: 'SpaceGrotesk_700Bold',
} as const;

export const shape = { radius: 24, inner: 16, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 } as const;

export { makeStyles, ThemeProvider, useTheme } from './context';
