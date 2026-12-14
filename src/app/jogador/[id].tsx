import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { PlayerAvatar } from '@/components/ClubBadge';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { formatGinga, formatNumber, formatPoints, formatVariation } from '@/domain/format';
import type { Position } from '@/domain/formations';
import type { ScoringRule, ScoutCounts } from '@/domain/game/scouts';
import { POSITION_NAMES } from '@/domain/lineup-draft';
import { formatScoutLine, scoutBreakdown, sumScouts } from '@/domain/player-round';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { fetchScoringRules, useScoutNames } from '@/lib/team-round';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Ficha do jogador: preço, média, scouts da temporada e rodada a rodada (o porquê de cada pontuação).

type Player = {
  id: number;
  display_name: string;
  name: string;
  position: Position | null;
  photo_url: string | null;
  clubs: { code: string; short_name: string; primary_color: string | null; secondary_color: string | null; logo_url: string | null } | null;
};

type RoundLine = {
  roundNumber: number;
  points: number;
  played: boolean;
  status: 'partial' | 'final';
  minutes: number | null;
  scouts: ScoutCounts;
  match: string | null;
};

type MatchInfo = {
  id: number;
  round_id: number;
  home_score: number | null;
  away_score: number | null;
  status: string;
  home: { code: string } | null;
  away: { code: string } | null;
};

export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const playerId = Number(id);
  const { state } = useGameState();
  const seasonId = state?.season?.id;
  const roundId = state?.round?.id;
  const scoutNames = useScoutNames(seasonId);
  const [player, setPlayer] = useState<Player | null>(null);
  const [price, setPrice] = useState<{ price: number; variation: number } | null>(null);
  const [lines, setLines] = useState<RoundLine[] | null>(null);
  const [rules, setRules] = useState<ScoringRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!playerId || !seasonId) return;
    try {
      const [p, pr, scores, stats, r] = await Promise.all([
        supabase
          .from('players')
          .select('id, display_name, name, position, photo_url, clubs(code, short_name, primary_color, secondary_color, logo_url)')
          .eq('id', playerId)
          .single(),
        roundId
          ? supabase.from('player_prices').select('price, variation').eq('player_id', playerId).eq('round_id', roundId).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase
          .from('player_round_scores')
          .select('round_id, match_id, points, played, status, rounds!inner(number, season_id)')
          .eq('player_id', playerId)
          .eq('rounds.season_id', seasonId),
        supabase
          .from('match_player_stats')
          .select(
            'match_id, minutes_played, scouts, matches!inner(id, round_id, season_id, status, home_score, away_score, home:clubs!matches_home_club_id_fkey(code), away:clubs!matches_away_club_id_fkey(code))',
          )
          .eq('player_id', playerId)
          .eq('matches.season_id', seasonId),
        fetchScoringRules(seasonId).catch(() => [] as ScoringRule[]),
      ]);
      if (p.error) throw p.error;
      setPlayer(p.data as unknown as Player);
      setPrice(pr.data ? { price: Number(pr.data.price), variation: Number(pr.data.variation) } : null);
      setRules(r);
      const statByMatch = new Map(
        ((stats.data ?? []) as unknown as { match_id: number; minutes_played: number; scouts: ScoutCounts; matches: MatchInfo }[]).map((s) => [
          s.match_id,
          s,
        ]),
      );
      setLines(
        ((scores.data ?? []) as unknown as {
          match_id: number | null;
          points: number | string;
          played: boolean;
          status: 'partial' | 'final';
          rounds: { number: number };
        }[])
          .map((s) => {
            const st = s.match_id ? statByMatch.get(s.match_id) : undefined;
            const m = st?.matches;
            return {
              roundNumber: Number(s.rounds.number),
              points: Number(s.points),
              played: s.played,
              status: s.status,
              minutes: st ? st.minutes_played : null,
              scouts: st?.scouts ?? {},
              match: m ? `${m.home?.code ?? '—'} ${m.home_score ?? 0} x ${m.away_score ?? 0} ${m.away?.code ?? '—'}` : null,
            };
          })
          .sort((a, b) => b.roundNumber - a.roundNumber),
      );
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
      setLines((prev) => prev ?? []);
    }
  }, [playerId, seasonId, roundId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (lines === null) return <Loading label="Carregando o jogador" />;

  const position = (player?.position ?? 'MEI') as Position;
  const finals = lines.filter((l) => l.status === 'final' && l.played);
  const total = finals.reduce((s, l) => s + l.points, 0);
  const average = finals.length ? total / finals.length : null;
  const season = scoutBreakdown(
    sumScouts(finals.map((l) => l.scouts)),
    position,
    rules,
  );

  return (
    <View style={styles.flex}>
      <BrandHeader
        title={player?.display_name ?? 'Jogador'}
        subtitle={player ? `${player.position ? POSITION_NAMES[player.position].one : 'Sem posição'} · ${player.clubs?.short_name ?? '—'}` : undefined}
        back
        right={
          player ? (
            <PlayerAvatar
              photoUrl={player.photo_url}
              code={player.clubs?.code}
              primary={player.clubs?.primary_color}
              secondary={player.clubs?.secondary_color}
              logoUrl={player.clubs?.logo_url}
              size={52}
            />
          ) : undefined
        }
        stats={[
          { label: 'Preço', value: price ? formatGinga(price.price) : '—' },
          { label: 'Variação', value: price ? formatVariation(price.variation) : '—' },
          { label: 'Média', value: average === null ? '—' : formatPoints(average) },
          { label: 'Jogos', value: String(finals.length) },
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
        {error ? <Notice tone="error" text={error} /> : null}

        <Text style={styles.overline}>Na temporada{finals.length ? ` · ${formatPoints(total)} pontos` : ''}</Text>
        <View style={styles.card}>
          {position === 'TEC' ? (
            <Text style={styles.muted}>Técnico pontua a média de quem jogou pelo clube em cada partida.</Text>
          ) : season.length === 0 ? (
            <Text style={styles.muted}>Sem scouts em rodadas consolidadas ainda.</Text>
          ) : (
            <View style={styles.grid}>
              {season.map((s) => (
                <View key={s.code} style={styles.scout}>
                  <Text style={styles.scoutCount}>{formatNumber(s.count, 0)}</Text>
                  <Text style={styles.scoutCode}>{s.code}</Text>
                  <Text style={styles.scoutName} numberOfLines={1}>
                    {scoutNames.get(s.code) ?? ''}
                  </Text>
                  <Text style={[styles.scoutPts, s.points < 0 && { color: colors.priceDown }]}>
                    {s.points > 0 ? '+' : ''}
                    {formatNumber(s.points)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <Text style={styles.overline}>Rodada a rodada</Text>
        <View style={styles.card}>
          {lines.length === 0 ? (
            <Text style={styles.muted}>Ainda não jogou nesta temporada.</Text>
          ) : (
            lines.map((l) => {
              const why = position === 'TEC' ? '' : formatScoutLine(scoutBreakdown(l.scouts, position, rules));
              return (
                <View key={l.roundNumber} style={[styles.row, !l.played && { opacity: 0.55 }]}>
                  <Text style={styles.round}>R{l.roundNumber}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.match} numberOfLines={1}>
                      {l.match ?? 'sem jogo'}
                      {l.minutes ? ` · ${l.minutes}'` : ''}
                      {l.status === 'partial' ? ' · parcial' : ''}
                    </Text>
                    <Text style={styles.why} numberOfLines={2}>
                      {l.played ? why || (position === 'TEC' ? 'média do clube' : 'sem scouts') : 'não entrou em campo'}
                    </Text>
                  </View>
                  <Text style={[styles.points, l.points < 0 && { color: colors.priceDown }]}>{formatPoints(l.points)}</Text>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  overline: { ...typography.overline, color: colors.textMuted, marginTop: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  muted: { ...typography.caption, color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  scout: {
    width: '31%',
    flexGrow: 1,
    backgroundColor: colors.background,
    borderRadius: radii.md,
    padding: spacing.sm,
    alignItems: 'center',
  },
  scoutCount: { fontFamily: fonts.bodyBlack, fontSize: 20, color: colors.text, fontVariant: ['tabular-nums'] },
  scoutCode: { fontFamily: fonts.bodyBlack, fontSize: 12, color: colors.brand },
  scoutName: { ...typography.caption, fontSize: 11, color: colors.textMuted },
  scoutPts: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.priceUp, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  round: { fontFamily: fonts.bodyBlack, fontSize: 13, color: colors.textMuted, width: 32 },
  match: { ...typography.caption, color: colors.text },
  why: { fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 16, color: colors.brand },
  points: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
});
