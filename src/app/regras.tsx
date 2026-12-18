import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import type { InitialPriceConfig, ValuationConfig } from '@/domain/game/valuation';
import {
  appliesToLabel,
  formatScoutPoints,
  gameRulesSections,
  intervalToHours,
  scoutHint,
  valuationSections,
  type GuideSection,
} from '@/domain/rules-guide';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Como jogar: regras, tabela de scouts e valorização. Tudo lido da temporada atual no banco.

type ScoutRow = { code: string; name: string; points: number; applies_to: string[] };
type SeasonRow = {
  initial_balance: number;
  market_close_minutes_before: number | null;
  consolidation_delay: string | null;
  valuation_config: { valuation?: ValuationConfig; initialPrice?: InitialPriceConfig } | null;
};

type Tab = 'regras' | 'scouts' | 'precos';
const TABS: { key: Tab; label: string }[] = [
  { key: 'regras', label: 'Regras' },
  { key: 'scouts', label: 'Pontuação' },
  { key: 'precos', label: 'Preços' },
];

export default function RulesScreen() {
  const { state } = useGameState();
  const seasonId = state?.season?.id ?? null;
  const [tab, setTab] = useState<Tab>('regras');
  const [season, setSeason] = useState<SeasonRow | null>(null);
  const [scouts, setScouts] = useState<ScoutRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!seasonId) return;
    const [s, r] = await Promise.all([
      supabase
        .from('seasons')
        .select('initial_balance, market_close_minutes_before, consolidation_delay, valuation_config')
        .eq('id', seasonId)
        .single(),
      supabase
        .from('scoring_rules')
        .select('code, name, points, applies_to')
        .eq('season_id', seasonId)
        .eq('enabled', true)
        .order('sort_order'),
    ]);
    const e = s.error ?? r.error;
    if (e) setError(friendlyError(e));
    setSeason((s.data as SeasonRow | null) ?? null);
    setScouts(((r.data ?? []) as ScoutRow[]).map((x) => ({ ...x, points: Number(x.points) })));
  }, [seasonId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={styles.flex}>
      <BrandHeader title="Como jogar" subtitle={state?.season?.name} back />
      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            onPress={() => setTab(t.key)}
            style={[styles.tab, tab === t.key ? styles.tabOn : null]}
          >
            <Text style={[styles.tabText, tab === t.key ? styles.tabTextOn : null]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Notice tone="error" text={error} /> : null}
      {!season || !scouts ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          {tab === 'regras' ? (
            <Sections
              sections={gameRulesSections({
                initialBalance: Number(season.initial_balance),
                marketCloseMinutesBefore: season.market_close_minutes_before,
                consolidationDelayHours: intervalToHours(season.consolidation_delay),
              })}
            />
          ) : tab === 'scouts' ? (
            <ScoutTable scouts={scouts} />
          ) : season.valuation_config?.valuation ? (
            <Sections
              sections={valuationSections(season.valuation_config.valuation, season.valuation_config.initialPrice ?? null)}
            />
          ) : (
            <Text style={styles.text}>A fórmula de valorização da temporada ainda não foi publicada.</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Sections({ sections }: { sections: GuideSection[] }) {
  return (
    <>
      {sections.map((s) => (
        <View key={s.title} style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {s.title}
          </Text>
          {s.body.map((p) => (
            <Text key={p} style={styles.text}>
              {p}
            </Text>
          ))}
        </View>
      ))}
    </>
  );
}

function ScoutTable({ scouts }: { scouts: ScoutRow[] }) {
  const good = scouts.filter((s) => s.points > 0);
  const bad = scouts.filter((s) => s.points < 0);
  return (
    <>
      <Text style={styles.help}>
        Cada lance do jogador na partida soma ou tira pontos. Só pontua quem entrou em campo.
      </Text>
      <ScoutGroup title="Somam pontos" rows={good} />
      <ScoutGroup title="Tiram pontos" rows={bad} />
    </>
  );
}

function ScoutGroup({ title, rows }: { title: string; rows: ScoutRow[] }) {
  if (rows.length === 0) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {rows.map((s) => {
        const hint = scoutHint(s.code);
        const applies = appliesToLabel(s.applies_to);
        const extra = [applies, hint].filter(Boolean).join('. ');
        return (
          <View key={s.code} style={styles.scout}>
            <Text style={styles.scoutCode}>{s.code}</Text>
            <View style={styles.scoutBody}>
              <Text style={styles.scoutName}>{s.name}</Text>
              {extra ? <Text style={styles.scoutHint}>{extra}</Text> : null}
            </View>
            <Text style={[styles.scoutPoints, s.points < 0 ? styles.negative : styles.positive]}>
              {formatScoutPoints(s.points)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  tabs: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  tab: {
    flex: 1,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  tabOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  tabText: { ...typography.bodyStrong, color: colors.text },
  tabTextOn: { color: colors.textOnBrand },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { ...typography.titleS, color: colors.text },
  text: { ...typography.body, color: colors.text },
  help: { ...typography.caption, color: colors.textMuted },
  scout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  scoutCode: {
    width: 34,
    textAlign: 'center',
    fontFamily: fonts.bodyBlack,
    fontSize: 13,
    color: colors.brand,
    backgroundColor: colors.brandSoft,
    borderRadius: radii.sm,
    paddingVertical: 2,
  },
  scoutBody: { flex: 1, gap: 2 },
  scoutName: { ...typography.bodyStrong, color: colors.text },
  scoutHint: { ...typography.caption, color: colors.textMuted },
  scoutPoints: { ...typography.number, minWidth: 48, textAlign: 'right' },
  positive: { color: colors.priceUp },
  negative: { color: colors.danger },
});
