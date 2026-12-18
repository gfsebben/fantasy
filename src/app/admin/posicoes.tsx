import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Chip } from '@/components/Chip';
import { PlayerAvatar } from '@/components/ClubBadge';
import { FeedbackBar, type Feedback } from '@/components/FeedbackBar';
import { Loading } from '@/components/Loading';
import { POSITIONS, type Position } from '@/domain/formations';
import { POSITION_NAMES } from '@/domain/lineup-draft';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, spacing, typography } from '@/theme/theme';

// Admin: jogadores sem posição (Sportmonks sem detailed_position). Seção 4 do CLAUDE.md.

type Row = {
  id: number;
  display_name: string;
  name: string;
  sportmonks_position_id: number | null;
  photo_url: string | null;
  clubs: { code: string; primary_color: string | null; secondary_color: string | null; logo_url: string | null } | null;
};

// Posição geral da Sportmonks, para ajudar a escolher (1 goleiro, 2 defensor, 3 meio, 4 atacante).
const SM_GENERAL: Record<number, string> = { 24: 'goleiro', 25: 'defensor', 26: 'meio-campo', 27: 'atacante' };

export default function AdminPositionsScreen() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    const admin = await supabase.rpc('am_i_admin');
    setAllowed(Boolean(admin.data));
    if (!admin.data) return;
    const { data, error } = await supabase
      .from('players')
      .select('id, display_name, name, sportmonks_position_id, photo_url, clubs(code, primary_color, secondary_color, logo_url)')
      .is('position', null)
      .eq('is_active', true)
      .order('club_id')
      .limit(500);
    if (error) setFeedback({ text: friendlyError(error), tone: 'error' });
    setRows((data ?? []) as unknown as Row[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function setPosition(row: Row, position: Position) {
    const { error } = await supabase.rpc('admin_set_player_position', { p_player_id: row.id, p_position: position });
    if (error) return setFeedback({ text: friendlyError(error), tone: 'error' });
    setRows((r) => (r ?? []).filter((x) => x.id !== row.id));
    setFeedback({ text: `${row.display_name} agora é ${POSITION_NAMES[position].one}.`, tone: 'ok' });
  }

  if (allowed === null) return <Loading />;

  return (
    <View style={styles.flex}>
      <BrandHeader
        title="Posições"
        subtitle={allowed ? `${rows?.length ?? 0} jogadores sem posição` : 'Área de administração'}
        back
      />
      {!allowed ? (
        <Text style={styles.empty}>Esta área é só para administradores do Golaço FG.</Text>
      ) : (
        <FlatList
          data={rows ?? []}
          keyExtractor={(r) => String(r.id)}
          contentContainerStyle={{ paddingBottom: 96 }}
          ListEmptyComponent={<Text style={styles.empty}>Todos os jogadores ativos têm posição. 🎉</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.head}>
                <PlayerAvatar
                  photoUrl={item.photo_url}
                  code={item.clubs?.code}
                  primary={item.clubs?.primary_color}
                  secondary={item.clubs?.secondary_color}
                  logoUrl={item.clubs?.logo_url}
                  size={34}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.display_name}</Text>
                  <Text style={styles.sub}>
                    {item.name}
                    {item.sportmonks_position_id && SM_GENERAL[item.sportmonks_position_id]
                      ? ` · Sportmonks: ${SM_GENERAL[item.sportmonks_position_id]}`
                      : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.chips}>
                {POSITIONS.map((p) => (
                  <Chip key={p} label={p} accessibilityLabel={`Definir ${item.display_name} como ${POSITION_NAMES[p].one}`} onPress={() => void setPosition(item, p)} />
                ))}
              </View>
            </View>
          )}
        />
      )}
      <FeedbackBar feedback={feedback} onClose={() => setFeedback(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
  row: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { ...typography.bodyStrong, color: colors.text },
  sub: { ...typography.caption, color: colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
