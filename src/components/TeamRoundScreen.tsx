import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Chip } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { RoundMatches } from '@/components/RoundMatches';
import { TeamRoundList } from '@/components/TeamRoundList';
import { formatPoints } from '@/domain/format';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { fetchTeamRound, fetchTeamRounds, type TeamRound } from '@/lib/team-round';
import { updatedLabel, useLiveRefresh } from '@/lib/use-live-refresh';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

/**
 * Time de alguém numa rodada: o seu (rodada ao vivo) ou o de outro participante (tocando nele na liga).
 * Abre na rodada mais recente com escalação visível e deixa voltar às anteriores. Ao vivo, atualiza
 * sozinho a cada 30 s.
 */
export function TeamRoundScreen({ teamId, title }: { teamId: number | null | undefined; title?: string }) {
  const { state } = useGameState();
  const current = state?.round;
  const [teamName, setTeamName] = useState<string | null>(title ?? null);
  const [owner, setOwner] = useState<string | null>(null);
  const [rounds, setRounds] = useState<{ id: number; number: number }[] | null>(null);
  const [roundId, setRoundId] = useState<number | null>(null);
  const [team, setTeam] = useState<TeamRound | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mine = teamId != null && teamId === state?.team?.id;
  // O próprio rascunho do mercado aberto não é "time da rodada"; o dos outros o banco já esconde.
  const skip = current?.market_open ? current.id : null;

  useEffect(() => {
    if (!teamId) return;
    let alive = true;
    void (async () => {
      try {
        const [list, t] = await Promise.all([
          fetchTeamRounds(teamId, skip),
          supabase.from('teams').select('name, profiles(display_name)').eq('id', teamId).maybeSingle(),
        ]);
        if (!alive) return;
        setRounds(list);
        setRoundId((prev) => (prev && list.some((r) => r.id === prev) ? prev : (list[0]?.id ?? null)));
        if (t.data) {
          setTeamName(t.data.name as string);
          setOwner((t.data.profiles as unknown as { display_name: string } | null)?.display_name ?? null);
        }
      } catch (e) {
        if (alive) setError(friendlyError(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [teamId, skip]);

  const load = useCallback(async () => {
    if (!teamId || !roundId) return;
    try {
      setTeam(await fetchTeamRound(teamId, roundId));
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [teamId, roundId]);

  const live = team !== null && team.status !== 'final' && team.matches.some((m) => m.status === 'live' || m.status === 'scheduled');
  const { refreshing, onRefresh, updatedAt } = useLiveRefresh(load, live && roundId === rounds?.[0]?.id);

  if (!teamId || rounds === null || (roundId !== null && team?.roundId !== roundId && !error)) {
    return <Loading label="Buscando o time" />;
  }

  const idx = rounds.findIndex((r) => r.id === roundId);
  const older = idx >= 0 ? rounds[idx + 1] : undefined;
  const newer = idx > 0 ? rounds[idx - 1] : undefined;
  const playing = team?.matches.some((m) => m.status === 'live');
  const finished = team?.matches.filter((m) => m.status === 'finished').length ?? 0;

  return (
    <View style={styles.flex}>
      <BrandHeader
        title={teamName ?? 'Time'}
        subtitle={mine ? 'Seu time' : (owner ?? undefined)}
        back
        right={
          team ? <Chip label={team.status === 'final' ? 'Final' : playing ? 'Ao vivo' : 'Parcial'} tone="accent" /> : undefined
        }
        stats={[
          { label: team?.status === 'final' ? 'Pontos' : 'Parcial', value: team?.total != null ? formatPoints(team.total) : '—' },
          { label: 'Jogos', value: team ? `${finished}/${team.matches.length}` : '—' },
          ...(team?.formation ? [{ label: 'Formação', value: team.formation }] : []),
        ]}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        {error ? <Notice tone="error" text={error} /> : null}
        {rounds.length === 0 ? (
          <Notice
            text={
              mine
                ? 'Seu time aparece aqui quando o mercado fechar.'
                : 'A escalação dos outros aparece quando o mercado fecha.'
            }
          />
        ) : (
          <View style={styles.picker}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Rodada anterior"
              disabled={!older}
              onPress={() => older && setRoundId(older.id)}
              style={[styles.arrow, !older && { opacity: 0.3 }]}
            >
              <Icon name="back" size={18} color={colors.text} />
            </Pressable>
            <Text style={styles.pickerText}>Rodada {team?.roundNumber ?? rounds[idx]?.number ?? ''}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Próxima rodada"
              disabled={!newer}
              onPress={() => newer && setRoundId(newer.id)}
              style={[styles.arrow, !newer && { opacity: 0.3 }]}
            >
              <Icon name="chevron" size={18} color={colors.text} />
            </Pressable>
          </View>
        )}

        {team && team.status !== 'final' ? (
          <Notice text="Pontuação parcial: muda até a consolidação, algumas horas depois do último jogo." />
        ) : null}

        {team ? <TeamRoundList team={team} /> : null}

        {team ? (
          <>
            <Text style={styles.overline}>Jogos da rodada {team.roundNumber}</Text>
            <View style={styles.card}>
              <RoundMatches matches={team.matches} />
            </View>
          </>
        ) : null}
        {updatedAt && live ? <Text style={styles.updated}>{updatedLabel(updatedAt, live)}</Text> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  overline: { ...typography.overline, color: colors.textMuted, marginTop: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  picker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerText: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text },
  updated: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
