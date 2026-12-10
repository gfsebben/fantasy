import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { leagueInitials } from '@/lib/leagues';
import { clearPendingInvite, savePendingInvite } from '@/lib/pending-invite';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, shadows, spacing, typography } from '@/theme/theme';

type Preview = { league_id: number; name: string; owner_name: string | null; members: number; is_member: boolean };

// Aberta com ou sem login: é onde o link do convite cai.
export default function InviteScreen() {
  const { codigo = '' } = useLocalSearchParams<{ codigo: string }>();
  const { session } = useAuth();
  const { state } = useGameState();
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signedIn = session !== null;
  const hasTeam = Boolean(state?.team);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc('invite_preview', { p_code: codigo }).then(({ data, error: e }) => {
      if (cancelled) return;
      if (e) setError(friendlyError(e));
      setPreview((data as Preview | null) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [codigo, session?.user.id]);

  async function join() {
    if (!signedIn) {
      await savePendingInvite(codigo);
      router.replace('/entrar');
      return;
    }
    if (!hasTeam) {
      // Cria o time primeiro; depois o app volta para este convite.
      await savePendingInvite(codigo);
      router.replace('/criar-time');
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('join_league', { invite_code: codigo });
    if (e) {
      setError(friendlyError(e));
      setBusy(false);
      return;
    }
    await clearPendingInvite();
    router.replace({ pathname: '/liga/[id]', params: { id: String(data) } });
  }

  function openLeague() {
    if (preview) router.replace({ pathname: '/liga/[id]', params: { id: String(preview.league_id) } });
  }

  if (preview === undefined) return <Loading label="Abrindo o convite" />;

  return (
    <View style={styles.flex}>
      <BrandHeader title="Convite para liga" back={signedIn} />
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Notice tone="error" text={error} /> : null}
        {preview === null ? (
          <>
            <Notice tone="error" text="Este convite não vale mais. Peça um link novo para quem criou a liga." />
            <Button title={signedIn ? 'Ir para as ligas' : 'Conhecer o Golaço FG'} onPress={() => router.replace(signedIn ? '/ligas' : '/entrar')} />
          </>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.seal}>
                <Text style={styles.sealText}>{leagueInitials(preview.name)}</Text>
              </View>
              <Text style={styles.name} accessibilityRole="header">
                {preview.name}
              </Text>
              <Text style={styles.meta}>
                Liga privada · grátis
                {preview.owner_name ? ` · criada por ${preview.owner_name}` : ''}
              </Text>
              <Text style={styles.meta}>
                {preview.members} {preview.members === 1 ? 'participante' : 'participantes'}
              </Text>
            </View>

            {preview.is_member ? (
              <>
                <Notice text="Você já está nesta liga." />
                <Button title="Abrir a liga" onPress={openLeague} />
              </>
            ) : (
              <>
                <Button
                  title={!signedIn ? 'Entrar para participar' : !hasTeam ? 'Criar meu time e participar' : 'Entrar na liga'}
                  variant="accent"
                  loading={busy}
                  onPress={join}
                />
                <Text style={styles.small}>
                  Na liga todo mundo começa zerado: contam as rodadas cujo mercado fecha depois que você entrar.
                </Text>
                {!signedIn ? (
                  <Text style={styles.small}>
                    O Golaço FG é o fantasy game do Brasileirão: grátis, sem aposta. Crie sua conta em segundos e
                    você cai direto nesta liga.
                  </Text>
                ) : null}
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.xl, gap: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.card,
  },
  seal: {
    width: 72,
    height: 72,
    borderRadius: radii.xl,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  sealText: { fontFamily: fonts.display, fontSize: 30, color: colors.brand },
  name: { ...typography.displayM, color: colors.text, textAlign: 'center' },
  meta: { ...typography.body, color: colors.textMuted, textAlign: 'center' },
  small: { ...typography.caption, fontSize: 13, color: colors.textMuted, textAlign: 'center' },
});
