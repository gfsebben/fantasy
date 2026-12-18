import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Chip } from '@/components/Chip';
import { ClubLogo, PlayerAvatar } from '@/components/ClubBadge';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { formatDateTimeBR, formatPoints } from '@/domain/format';
import type { Position } from '@/domain/formations';
import { POSITION_NAMES } from '@/domain/lineup-draft';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Rodada ao vivo: parcial do time, quem entrou do banco e placares. Atualiza sozinha a cada minuto.

type Entry = {
  player_id: number;
  position: Position;
  role: 'starter' | 'substitute' | 'luxury_reserve' | 'coach' | string;
  replaced_player_id: number | null;
  is_captain: boolean;
  base_points: number;
  points: number;
};

type PlayerInfo = {
  id: number;
  display_name: string;
  photo_url: string | null;
  clubs: { code: string; primary_color: string | null; secondary_color: string | null; logo_url: string | null } | null;
};

type Match = {
  id: number;
  status: 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';
  kickoff_at: string | null;
  home_score: number | null;
  away_score: number | null;
  stats_status: 'partial' | 'final';
  home: { code: string; short_name: string; logo_url: string | null } | null;
  away: { code: string; short_name: string; logo_url: string | null } | null;
};

const REFRESH_MS = 60_000;
const ORDER: Position[] = ['GOL', 'LAT', 'ZAG', 'MEI', 'ATA', 'TEC'];

export default function LiveRoundScreen() {
  const { state } = useGameState();
  const round = state?.round;
  const teamId = state?.team?.id;
  const [score, setScore] = useState<{ points: number; status: 'partial' | 'final'; entries: Entry[] } | null>(null);
  const [players, setPlayers] = useState<Map<number, PlayerInfo>>(new Map());
  const [matches, setMatches] = useState<Match[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [focused, setFocused] = useState(false);

  const load = useCallback(async () => {
    if (!round || !teamId) return;
    const [s, m] = await Promise.all([
      supabase.from('team_round_scores').select('points, status, entries').eq('team_id', teamId).eq('round_id', round.id).maybeSingle(),
      supabase
        .from('matches')
        .select('id, status, kickoff_at, home_score, away_score, stats_status, home:clubs!matches_home_club_id_fkey(code, short_name, logo_url), away:clubs!matches_away_club_id_fkey(code, short_name, logo_url)')
        .eq('round_id', round.id)
        .order('kickoff_at'),
    ]);
    const entries = ((s.data?.entries ?? []) as Entry[]).map((e) => ({ ...e, points: Number(e.points), base_points: Number(e.base_points) }));
    setScore(s.data ? { points: Number(s.data.points), status: s.data.status as 'partial' | 'final', entries } : null);
    setMatches((m.data ?? []) as unknown as Match[]);
    const ids = [...new Set(entries.flatMap((e) => [e.player_id, e.replaced_player_id]).filter((x): x is number => x !== null))];
    if (ids.length) {
      const p = await supabase.from('players').select('id, display_name, photo_url, clubs(code, primary_color, secondary_color, logo_url)').in('id', ids);
      setPlayers(new Map(((p.data ?? []) as unknown as PlayerInfo[]).map((x) => [x.id, x])));
    }
    setUpdatedAt(new Date());
    setLoaded(true);
  }, [round, teamId]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void load();
      return () => setFocused(false);
    }, [load]),
  );

  useEffect(() => {
    if (!focused || score?.status === 'final') return;
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(id);
  }, [focused, load, score?.status]);

  if (!loaded && round && teamId) return <Loading label="Buscando as parciais" />;

  const entries = [...(score?.entries ?? [])].sort(
    (a, b) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position) || b.points - a.points,
  );
  const counted = entries;
  const live = matches.some((m) => m.status === 'live');

  return (
    <View style={styles.flex}>
      <BrandHeader
        title={round ? `Rodada ${round.number}` : 'Rodada'}
        subtitle={state?.team?.name}
        back
        right={<Chip label={score?.status === 'final' ? 'Final' : live ? 'Ao vivo' : 'Parcial'} tone="accent" />}
        stats={[
          { label: score?.status === 'final' ? 'Pontos' : 'Parcial', value: score ? formatPoints(score.points) : '—' },
          { label: 'Jogos', value: `${matches.filter((m) => m.status === 'finished').length}/${matches.length}` },
        ]}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor={colors.brand}
          />
        }
      >
        {score?.status !== 'final' ? (
          <Notice text="Pontuação parcial: pode mudar até a consolidação, algumas horas depois do último jogo." />
        ) : null}

        <Text style={styles.overline}>Seu time</Text>
        <View style={styles.card}>
          {counted.length === 0 ? (
            <Text style={styles.muted}>As parciais aparecem quando os jogos começarem.</Text>
          ) : (
            counted.map((e) => {
              const p = players.get(e.player_id);
              const replaced = e.replaced_player_id ? players.get(e.replaced_player_id) : undefined;
              const note =
                e.role === 'substitute'
                  ? `entrou no lugar de ${replaced?.display_name ?? 'um titular'}`
                  : e.role === 'luxury_reserve'
                    ? `reserva de luxo no lugar de ${replaced?.display_name ?? 'um titular'}`
                    : e.role === 'coach'
                      ? 'técnico'
                      : POSITION_NAMES[e.position]?.one ?? e.position;
              return (
                <View key={`${e.player_id}-${e.role}`} style={styles.row}>
                  <PlayerAvatar
                    photoUrl={p?.photo_url}
                    code={p?.clubs?.code}
                    primary={p?.clubs?.primary_color}
                    secondary={p?.clubs?.secondary_color}
                    logoUrl={p?.clubs?.logo_url}
                    size={34}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      {p?.display_name ?? `Jogador ${e.player_id}`}
                      {e.is_captain ? '  ©' : ''}
                    </Text>
                    <Text style={[styles.muted, e.role !== 'starter' && e.role !== 'coach' && { color: colors.brand }]} numberOfLines={1}>
                      {e.position} · {note}
                      {e.is_captain ? ' · capitão ×1,5' : ''}
                    </Text>
                  </View>
                  <Text style={[styles.points, e.points < 0 && { color: colors.priceDown }]}>{formatPoints(e.points)}</Text>
                </View>
              );
            })
          )}
        </View>

        <Text style={styles.overline}>Jogos da rodada</Text>
        <View style={styles.card}>
          {matches.length === 0 ? (
            <Text style={styles.muted}>Calendário da rodada ainda não carregado.</Text>
          ) : (
            matches.map((m) => (
              <View key={m.id} style={styles.match}>
                <Text style={styles.club}>{m.home?.code ?? '—'}</Text>
                <ClubLogo url={m.home?.logo_url} size={20} />
                <Text style={styles.score}>
                  {m.status === 'scheduled' || m.status === 'postponed' || m.status === 'cancelled'
                    ? '×'
                    : `${m.home_score ?? 0}  ×  ${m.away_score ?? 0}`}
                </Text>
                <ClubLogo url={m.away?.logo_url} size={20} />
                <Text style={styles.club}>{m.away?.code ?? '—'}</Text>
                <Text style={[styles.status, m.status === 'live' && { color: colors.live }]}>
                  {m.status === 'live'
                    ? '● ao vivo'
                    : m.status === 'finished'
                      ? m.stats_status === 'final' ? 'encerrado' : 'encerrado · parcial'
                      : m.status === 'postponed'
                        ? 'adiado'
                        : m.status === 'cancelled'
                          ? 'cancelado'
                          : m.kickoff_at
                            ? formatDateTimeBR(m.kickoff_at)
                            : 'a definir'}
                </Text>
              </View>
            ))
          )}
        </View>
        {updatedAt ? (
          <Text style={styles.updated}>
            Atualizado às {String(updatedAt.getHours()).padStart(2, '0')}h{String(updatedAt.getMinutes()).padStart(2, '0')}
            {score?.status !== 'final' ? ' · atualiza sozinho a cada minuto' : ''}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  overline: { ...typography.overline, color: colors.textMuted, marginTop: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm + 2, borderBottomWidth: 1, borderBottomColor: colors.border },
  name: { ...typography.bodyStrong, color: colors.text },
  muted: { ...typography.caption, color: colors.textMuted, paddingVertical: 2 },
  points: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
  match: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  club: { fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.text, width: 40, textAlign: 'center' },
  score: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text, minWidth: 64, textAlign: 'center', fontVariant: ['tabular-nums'] },
  status: { ...typography.caption, color: colors.textMuted, flex: 1, textAlign: 'right' },
  updated: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
