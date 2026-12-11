import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { FeedbackBar, type Feedback } from '@/components/FeedbackBar';
import { Loading } from '@/components/Loading';
import { TextField } from '@/components/TextField';
import { formatDateTimeBR, formatDateTimeInputBR, parseDateTimeBR } from '@/domain/format';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Admin: horários de cada rodada. Decisão do Gabriel (10/12/2026): a consolidação é 8 h depois do
// último jogo por padrão, ajustável rodada a rodada porque o calendário muda. O fechamento do mercado
// também pode ser ajustado aqui. Quem calcula e valida tudo é o banco (admin_set_round_schedule).

type AdminRound = {
  id: number;
  number: number;
  status: 'scheduled' | 'market_open' | 'market_closed' | 'consolidated';
  market_opens_at: string | null;
  market_closes_at: string | null;
  market_closes_at_override: string | null;
  first_kickoff_at: string | null;
  last_kickoff_at: string | null;
  consolidate_at: string | null;
  consolidate_at_override: string | null;
};

const STATUS_LABEL: Record<AdminRound['status'], string> = {
  scheduled: 'Agendada',
  market_open: 'Mercado aberto',
  market_closed: 'Mercado fechado',
  consolidated: 'Consolidada',
};

const when = (iso: string | null) => (iso ? formatDateTimeBR(iso) : 'sem data');

export default function AdminRoundsScreen() {
  const [rounds, setRounds] = useState<AdminRound[] | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [editing, setEditing] = useState<AdminRound | null>(null);

  const load = useCallback(async () => {
    const admin = await supabase.rpc('am_i_admin');
    setAllowed(Boolean(admin.data));
    if (!admin.data) return;
    const { data, error } = await supabase.rpc('admin_list_rounds');
    if (error) setFeedback({ text: friendlyError(error), tone: 'error' });
    setRounds(((data ?? []) as AdminRound[]).sort((a, b) => a.number - b.number));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (allowed === null) return <Loading />;

  const next = rounds?.find((r) => r.status !== 'consolidated');

  return (
    <View style={styles.flex}>
      <BrandHeader title="Rodadas" subtitle={allowed ? 'Fechamento do mercado e consolidação' : 'Área de administração'} back />
      {!allowed ? (
        <Text style={styles.empty}>Esta área é só para administradores do Golaço FG.</Text>
      ) : (
        <FlatList
          data={rounds ?? []}
          keyExtractor={(r) => String(r.id)}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 96 }}
          ListHeaderComponent={
            <Text style={styles.help}>
              Horários de Brasília. A consolidação segue o padrão da temporada (8 h depois do fim do último jogo) até
              você ajustar uma rodada.
            </Text>
          }
          ListEmptyComponent={<Text style={styles.empty}>Nenhuma rodada na temporada atual.</Text>}
          renderItem={({ item }) => (
            <View style={[styles.card, item.id === next?.id ? styles.cardNext : null]}>
              <View style={styles.cardHead}>
                <Text style={styles.title}>Rodada {item.number}</Text>
                <Text style={[styles.status, item.status === 'consolidated' ? styles.statusDone : null]}>
                  {STATUS_LABEL[item.status]}
                </Text>
              </View>
              <Line label="Jogos" value={`${when(item.first_kickoff_at)} até ${when(item.last_kickoff_at)}`} />
              <Line
                label="Mercado fecha"
                value={when(item.market_closes_at)}
                note={item.market_closes_at_override ? 'ajustado' : item.status === 'scheduled' ? 'previsto' : undefined}
              />
              <Line
                label="Consolidação"
                value={when(item.consolidate_at)}
                note={item.consolidate_at_override ? 'ajustada' : 'padrão'}
              />
              {item.status !== 'consolidated' ? (
                <Button title="Ajustar horários" variant="outline" onPress={() => setEditing(item)} />
              ) : null}
            </View>
          )}
        />
      )}
      <EditSheet
        round={editing}
        onClose={() => setEditing(null)}
        onSaved={(text) => {
          setEditing(null);
          setFeedback({ text, tone: 'ok' });
          void load();
        }}
      />
      <FeedbackBar feedback={feedback} onClose={() => setFeedback(null)} />
    </View>
  );
}

function Line({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>
        {value}
        {note ? <Text style={styles.lineNote}>  · {note}</Text> : null}
      </Text>
    </View>
  );
}

function EditSheet({
  round,
  onClose,
  onSaved,
}: {
  round: AdminRound | null;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [closes, setCloses] = useState('');
  const [consolidate, setConsolidate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<number | null>(null);

  // Preenche os campos ao abrir outra rodada.
  if (round && round.id !== lastId) {
    setLastId(round.id);
    setCloses(round.market_closes_at ? formatDateTimeInputBR(round.market_closes_at) : '');
    setConsolidate(round.consolidate_at ? formatDateTimeInputBR(round.consolidate_at) : '');
    setError(null);
  }
  if (!round && lastId !== null) setLastId(null);

  async function save(resetConsolidation: boolean) {
    if (!round) return;
    const ref = round.first_kickoff_at ?? round.market_closes_at ?? new Date().toISOString();
    const closesIso = closes.trim() ? parseDateTimeBR(closes, ref) : null;
    const consolidateIso = !resetConsolidation && consolidate.trim() ? parseDateTimeBR(consolidate, ref) : null;
    if (closes.trim() && !closesIso) return setError('Fechamento do mercado: use o formato 27/01/2027 19:30.');
    if (!resetConsolidation && consolidate.trim() && !consolidateIso) {
      return setError('Consolidação: use o formato 27/01/2027 19:30.');
    }
    // Só manda o que mudou (o banco devolve "+00:00", o app gera ".000Z": compara pelo instante).
    const differs = (a: string | null, b: string | null) => !b || !a || new Date(a).getTime() !== new Date(b).getTime();
    const changedCloses = closesIso && differs(closesIso, round.market_closes_at) ? closesIso : null;
    const changedConsolidate = consolidateIso && differs(consolidateIso, round.consolidate_at) ? consolidateIso : null;
    if (!changedCloses && !changedConsolidate && !resetConsolidation) return onClose();

    setBusy(true);
    const { error: rpcError } = await supabase.rpc('admin_set_round_schedule', {
      p_round_id: round.id,
      p_market_closes_at: changedCloses,
      p_consolidate_at: changedConsolidate,
      p_clear_consolidate_override: resetConsolidation,
    });
    setBusy(false);
    if (rpcError) return setError(friendlyError(rpcError));
    onSaved(
      resetConsolidation
        ? `Rodada ${round.number}: consolidação voltou ao padrão.`
        : `Rodada ${round.number}: horários atualizados.`,
    );
  }

  return (
    <Modal visible={round !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Fechar" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            Rodada {round?.number}
          </Text>
          <Text style={styles.help}>
            O último jogo começa {when(round?.last_kickoff_at ?? null)}. Horários de Brasília.
          </Text>
          <TextField
            label="Mercado fecha em"
            value={closes}
            onChangeText={setCloses}
            placeholder="27/01/2027 19:30"
            autoCapitalize="none"
            inputMode="numeric"
            editable={round?.status === 'scheduled' || round?.status === 'market_open'}
            hint={round?.status === 'market_closed' ? 'O mercado desta rodada já fechou.' : undefined}
          />
          <TextField
            label="Consolidar em"
            value={consolidate}
            onChangeText={setConsolidate}
            placeholder="28/01/2027 06:00"
            autoCapitalize="none"
            inputMode="numeric"
            hint={round?.consolidate_at_override ? 'Ajustada à mão nesta rodada.' : 'Hoje segue o padrão: 8 h depois do fim do último jogo.'}
          />
          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Button title="Salvar" loading={busy} onPress={() => void save(false)} />
          {round?.consolidate_at_override ? (
            <Button title="Consolidação no padrão (8 h)" variant="outline" disabled={busy} onPress={() => void save(true)} />
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
  help: { ...typography.caption, color: colors.textMuted },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardNext: { borderColor: colors.brand, borderWidth: 2 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { ...typography.bodyStrong, fontFamily: fonts.display, fontSize: 18, color: colors.text },
  status: { ...typography.caption, fontFamily: fonts.bodySemi, color: colors.brand },
  statusDone: { color: colors.textMuted },
  line: { gap: 2 },
  lineLabel: { ...typography.caption, color: colors.textMuted },
  lineValue: { ...typography.body, color: colors.text },
  lineNote: { ...typography.caption, color: colors.textMuted },
  backdrop: { flex: 1, backgroundColor: 'rgba(16,32,26,0.45)' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sheetTitle: { ...typography.bodyStrong, fontFamily: fonts.display, fontSize: 20, color: colors.text },
  error: { ...typography.caption, color: colors.danger },
});
