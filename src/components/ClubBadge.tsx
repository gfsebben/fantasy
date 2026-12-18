import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useOfficialImages } from '@/lib/official-images';
import { clubColors, colors, fonts, sizes } from '@/theme/theme';

type ClubBadgeProps = {
  code: string | null | undefined;
  primary?: string | null;
  secondary?: string | null;
  /** Escudo (Sportmonks). Sem ele, com a chave desligada ou se não carregar: sigla + cor. */
  logoUrl?: string | null;
  size?: number;
};

// Distintivo do clube: escudo quando há imagem e a chave está ligada; senão, sigla + cor.
export function ClubBadge({ code, primary, secondary, logoUrl, size = sizes.clubBadge }: ClubBadgeProps) {
  const enabled = useOfficialImages();
  const [failed, setFailed] = useState<string | null>(null);
  const showLogo = enabled && !!logoUrl && failed !== logoUrl;

  if (showLogo) {
    const pad = Math.round(size * 0.12);
    return (
      <View
        accessibilityLabel={code ? `Clube ${code}` : 'Clube'}
        style={[styles.badge, styles.logoBox, { width: size, height: size, borderRadius: size / 2 }]}
      >
        <Image
          source={{ uri: logoUrl }}
          resizeMode="contain"
          onError={() => setFailed(logoUrl)}
          style={{ width: size - pad * 2, height: size - pad * 2 }}
        />
      </View>
    );
  }
  return <CodeBadge code={code} primary={primary} secondary={secondary} size={size} />;
}

// Sigla + cor (o distintivo genérico de sempre).
function CodeBadge({ code, primary, secondary, size }: Omit<ClubBadgeProps, 'logoUrl'> & { size: number }) {
  const known = code ? clubColors[code] : undefined;
  const bg = known?.bg ?? primary ?? colors.brand;
  const fg = known?.fg ?? secondary ?? colors.textOnBrand;
  const light = bg.toUpperCase() === '#FFFFFF';
  return (
    <View
      accessibilityLabel={code ? `Clube ${code}` : 'Sem clube'}
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bg,
          borderWidth: light || known?.border ? 1 : 0,
          borderColor: known?.border ?? colors.borderStrong,
        },
      ]}
    >
      <Text style={[styles.text, { color: fg, fontSize: Math.round(size * 0.29) }]} numberOfLines={1}>
        {code ?? '—'}
      </Text>
    </View>
  );
}

/** Escudo pequeno ao lado da sigla (placar, lista de jogos). Sem escudo ou com a chave desligada: nada. */
export function ClubLogo({ url, size = 18 }: { url?: string | null; size?: number }) {
  const enabled = useOfficialImages();
  const [failed, setFailed] = useState<string | null>(null);
  if (!enabled || !url || failed === url) return null;
  return (
    <Image
      accessibilityElementsHidden
      source={{ uri: url }}
      resizeMode="contain"
      onError={() => setFailed(url)}
      style={{ width: size, height: size }}
    />
  );
}

type PlayerAvatarProps = {
  photoUrl?: string | null;
  code: string | null | undefined;
  primary?: string | null;
  secondary?: string | null;
  logoUrl?: string | null;
  size?: number;
};

/**
 * Foto do jogador (ou técnico) com o distintivo do clube no canto. Sem foto, com a chave
 * desligada ou se a foto não carregar: só o distintivo do clube, como antes.
 */
export function PlayerAvatar({ photoUrl, code, primary, secondary, logoUrl, size = sizes.clubBadge }: PlayerAvatarProps) {
  const enabled = useOfficialImages();
  const [failed, setFailed] = useState<string | null>(null);
  if (!enabled || !photoUrl || failed === photoUrl) {
    return <ClubBadge code={code} primary={primary} secondary={secondary} logoUrl={logoUrl} size={size} />;
  }
  const known = code ? clubColors[code] : undefined;
  const ring = known?.bg ?? primary ?? colors.brand;
  const mini = Math.max(16, Math.round(size * 0.44));
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={code ? `Jogador do ${code}` : 'Jogador'}>
      <View
        style={[
          styles.photoBox,
          { width: size, height: size, borderRadius: size / 2, borderColor: ring.toUpperCase() === '#FFFFFF' ? colors.borderStrong : ring },
        ]}
      >
        <Image
          source={{ uri: photoUrl }}
          resizeMode="cover"
          onError={() => setFailed(photoUrl)}
          style={{ width: size - 4, height: size - 4, borderRadius: (size - 4) / 2 }}
        />
      </View>
      <View style={[styles.corner, { right: -mini * 0.25, bottom: -mini * 0.2 }]}>
        <ClubBadge code={code} primary={primary} secondary={secondary} logoUrl={logoUrl} size={mini} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
  logoBox: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.borderStrong },
  photoBox: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, backgroundColor: colors.border, overflow: 'hidden' },
  corner: { position: 'absolute' },
  text: { fontFamily: fonts.bodyBlack, letterSpacing: 0.4 },
});
