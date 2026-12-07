/**
 * TikDogs design tokens. PLACEHOLDER palette until the client sends the brand kit
 * (logo, colors, fonts) — change values here only and the whole app follows.
 */
export const C = {
  bg: '#0B0B10',
  surface: '#16161F',
  surfaceHi: '#20202C',
  border: 'rgba(255,255,255,0.08)',
  text: '#FFFFFF',
  textDim: 'rgba(255,255,255,0.72)',
  textMute: 'rgba(255,255,255,0.45)',
  // Brand gradient: warm "sunset" — playful, dog-friendly
  primary: '#FF6B3D',
  primary2: '#FF2E93',
  like: '#FF3B5C',
  points: '#FFC83D', // Paw Points gold
  points2: '#FF9F1C',
  success: '#2FD67B',
  ai: '#8B7CFF', // AI features accent
  ai2: '#3DD9FF',
} as const;

export const G = {
  brand: [C.primary, C.primary2] as const,
  points: [C.points, C.points2] as const,
  ai: [C.ai, C.ai2] as const,
  scrimBottom: ['transparent', 'rgba(0,0,0,0.55)'] as const,
  scrimTop: ['rgba(0,0,0,0.45)', 'transparent'] as const,
};

export const R = { sm: 10, md: 16, lg: 24, pill: 999 } as const;

export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const F = {
  // Swap for client brand fonts via expo-font once provided
  black: { fontWeight: '900' as const },
  bold: { fontWeight: '700' as const },
  semi: { fontWeight: '600' as const },
};

/** Floating tab bar height incl. its bottom margin; screens pad content by this */
export const TAB_BAR_HEIGHT = 64;
