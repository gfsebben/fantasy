/**
 * Golaço FG · tokens de design (Direção A · Arquibancada)
 * Para Expo / React Native. Fonte: design/tokens/theme.ts da pasta do projeto.
 *
 * Fontes (instalar):
 *   npx expo install @expo-google-fonts/bricolage-grotesque @expo-google-fonts/inter expo-font
 */
import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from '@expo-google-fonts/inter';

import { currency } from '@/domain/format';

/** Passe para useFonts(fontAssets) no layout raiz do Expo Router. */
export const fontAssets = {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_800ExtraBold,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
};

/** Paleta base. Não usar laranja (evitar qualquer semelhança com o Cartola). */
export const palette = {
  gramado900: '#082E1C',
  gramado700: '#0E4D2F', // cor principal da marca
  gramado500: '#1F7A4D', // campo da escalação
  gramado100: '#E3EFE7',
  ouro500: '#F4C20D', // destaque: botões de ação, capitão, prazos
  ouro600: '#D9A800',
  ouro100: '#FDF3CC', // linha do próprio usuário em rankings
  creme: '#F5F2E8', // fundo do app
  branco: '#FFFFFF',
  tinta: '#10201A', // texto principal
  cinza600: '#5B6660', // texto secundário (contraste 5,9:1 no branco)
  cinza300: '#BDB7A6',
  cinza200: '#E6E2D6', // divisórias
  verdeAlta: '#0E7A3E', // valorização
  vermelhoQueda: '#B3261E', // desvalorização, erros, ao vivo
  prata: '#C9CCCF', // 2º lugar
  bronze: '#D9A274', // 3º lugar
} as const;

/** Cores por função. Use estas nas telas, não a paleta direto. */
export const colors = {
  background: palette.creme,
  surface: palette.branco,
  surfaceHighlight: palette.ouro100,
  border: palette.cinza200,
  borderStrong: palette.cinza300,

  text: palette.tinta,
  textMuted: palette.cinza600,
  textOnBrand: palette.branco,

  brand: palette.gramado700,
  brandDark: palette.gramado900,
  brandSoft: palette.gramado100,
  pitch: palette.gramado500,

  accent: palette.ouro500,
  accentPressed: palette.ouro600,
  textOnAccent: palette.tinta,

  priceUp: palette.verdeAlta,
  priceDown: palette.vermelhoQueda,
  danger: palette.vermelhoQueda,
  live: palette.vermelhoQueda,

  medalGold: palette.ouro500,
  medalSilver: palette.prata,
  medalBronze: palette.bronze,
} as const;

/** Cores dos clubes para os distintivos de sigla (sem escudos oficiais). */
export const clubColors: Record<string, { bg: string; fg: string; border?: string }> = {
  FLA: { bg: '#C8102E', fg: '#FFFFFF' },
  PAL: { bg: '#006437', fg: '#FFFFFF' },
  CRU: { bg: '#003DA5', fg: '#FFFFFF' },
  FLU: { bg: '#8A1538', fg: '#FFFFFF' },
  BOT: { bg: '#111111', fg: '#FFFFFF' },
  INT: { bg: '#D50F25', fg: '#FFFFFF' },
  COR: { bg: '#1A1A1A', fg: '#FFFFFF' },
  SAO: { bg: '#D7182A', fg: '#FFFFFF' },
  GRE: { bg: '#006BA8', fg: '#FFFFFF' },
  CAM: { bg: '#111111', fg: '#FFFFFF' },
  BAH: { bg: '#0059A7', fg: '#FFFFFF' },
  VAS: { bg: '#000000', fg: '#FFFFFF' },
  SAN: { bg: '#FFFFFF', fg: '#111111', border: '#CFCABB' },
  // Completar com os 20 clubes da Série A 2027 (vem da tabela clubs).
};

export const fonts = {
  display: 'BricolageGrotesque_800ExtraBold',
  displaySemi: 'BricolageGrotesque_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
  bodyBlack: 'Inter_800ExtraBold',
} as const;

/** Estilos de texto prontos. Números sempre com tabular-nums. */
export const typography = {
  displayXL: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -0.8 },
  displayL: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.5 },
  displayM: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.4 },
  titleS: { fontFamily: fonts.display, fontSize: 18, lineHeight: 22 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 20 },
  caption: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  overline: { fontFamily: fonts.bodyBlack, fontSize: 11, lineHeight: 14, letterSpacing: 1, textTransform: 'uppercase' as const },
  number: { fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 18, fontVariant: ['tabular-nums' as const] },
  numberL: { fontFamily: fonts.bodyBlack, fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums' as const] },
  button: { fontFamily: fonts.bodyBlack, fontSize: 16, lineHeight: 20 },
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radii = { sm: 6, md: 12, lg: 14, xl: 18, xxl: 24, pill: 999, badge: 999 } as const;

/** Alvo mínimo de toque (Apple/Google). */
export const touch = { minTarget: 44 } as const;

export const sizes = {
  clubBadge: 38,
  clubBadgeLineup: 42,
  clubBadgeBench: 36,
  buttonHeight: 48,
  inputHeight: 44,
  chipHeight: 36,
} as const;

export const shadows = {
  card: { shadowColor: '#10201A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
} as const;

/** Moeda virtual do jogo. Formatação em src/domain/format.ts (testada). */
export { currency, formatGinga } from '@/domain/format';

export const theme = { palette, colors, clubColors, fonts, typography, spacing, radii, currency, touch, sizes, shadows } as const;
export type Theme = typeof theme;
export default theme;
