import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import { deleteAccount, signOut, useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { useOfficialImages } from '@/lib/official-images';
import { enablePush, getPushStatus, type PushStatus } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

export default function ProfileScreen() {
  const { session } = useAuth();
  const { state, refresh } = useGameState();
  const [displayName, setDisplayName] = useState(state?.profile?.display_name ?? '');
  const [teamName, setTeamName] = useState(state?.team?.name ?? '');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [push, setPush] = useState<PushStatus | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const officialImages = useOfficialImages();
  const [imagesBusy, setImagesBusy] = useState(false);

  async function toggleImages(enabled: boolean) {
    setImagesBusy(true);
    const { error } = await supabase.rpc('admin_set_official_images', { p_enabled: enabled });
    if (error) setMessage({ text: friendlyError(error), tone: 'error' });
    else {
      await refresh();
      setMessage({ text: enabled ? 'Escudos e fotos ligados para todos.' : 'Escudos e fotos desligados: todos veem sigla e cor.', tone: 'info' });
    }
    setImagesBusy(false);
  }

  useEffect(() => {
    void getPushStatus().then(setPush);
    void supabase.rpc('am_i_admin').then(({ data }) => setIsAdmin(Boolean(data)));
  }, []);

  async function turnOnPush() {
    try {
      const status = await enablePush();
      setPush(status);
      if (status === 'unsupported') setMessage({ text: 'Os avisos ainda não estão disponíveis nesta versão do app.', tone: 'info' });
    } catch (e) {
      setMessage({ text: friendlyError(e), tone: 'error' });
    }
  }

  useEffect(() => {
    setDisplayName(state?.profile?.display_name ?? '');
    setTeamName(state?.team?.name ?? '');
  }, [state?.profile?.display_name, state?.team?.name]);

  const email = session?.user.email ?? '';
  const provider = session?.user.app_metadata.provider;
  const providerLabel = provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : 'código por e-mail';

  async function save() {
    const person = displayName.trim();
    const team = teamName.trim();
    if (person.length < 2) return setMessage({ text: 'Seu nome precisa ter 2 letras ou mais.', tone: 'error' });
    if (team.length < 3 || team.length > 30) return setMessage({ text: 'O nome do time precisa ter de 3 a 30 letras.', tone: 'error' });
    setBusy('save');
    setMessage(null);
    try {
      const userId = session?.user.id;
      const p = await supabase.from('profiles').update({ display_name: person }).eq('id', userId ?? '');
      if (p.error) throw p.error;
      if (state?.team) {
        const t = await supabase.from('teams').update({ name: team }).eq('id', state.team.id);
        if (t.error) throw t.error;
      }
      await refresh();
      setMessage({ text: 'Dados salvos.', tone: 'info' });
    } catch (e) {
      setMessage({ text: friendlyError(e), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    try {
      await deleteAccount();
    } catch (e) {
      setMessage({ text: friendlyError(e), tone: 'error' });
      setBusy(null);
    }
  }

  const dirty = displayName.trim() !== (state?.profile?.display_name ?? '') || teamName.trim() !== (state?.team?.name ?? '');

  return (
    <View style={styles.flex}>
      <BrandHeader title="Perfil" subtitle={email ? `${email} · entrou com ${providerLabel}` : undefined} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {message ? <Notice tone={message.tone} text={message.text} /> : null}

        <View style={styles.card}>
          <TextField label="Seu nome ou apelido" value={displayName} onChangeText={setDisplayName} maxLength={40} />
          <TextField label="Nome do time" value={teamName} onChangeText={setTeamName} maxLength={30} />
          <Button title="Salvar" loading={busy === 'save'} disabled={!dirty} onPress={save} />
        </View>

        {push && push !== 'unsupported' ? (
          <View style={styles.card}>
            <Text style={styles.overline}>Avisos</Text>
            <Text style={styles.text}>
              Mercado fechando, gol ou assistência do seu capitão e o resultado de cada rodada.
            </Text>
            {push === 'granted' ? (
              <Text style={[styles.text, { color: colors.brand, fontFamily: fonts.bodyBold }]}>Avisos ligados neste aparelho.</Text>
            ) : push === 'denied' ? (
              <Button title="Abrir ajustes do aparelho" variant="outline" onPress={() => void Linking.openSettings()} />
            ) : (
              <Button title="Ativar avisos" variant="outline" onPress={turnOnPush} />
            )}
          </View>
        ) : null}

        {isAdmin ? (
          <View style={styles.card}>
            <Text style={styles.overline}>Administração</Text>
            <Link href="/admin/participantes" style={styles.link}>
              Participantes e escalações
            </Link>
            <Link href="/admin/rodadas" style={styles.link}>
              Horários das rodadas
            </Link>
            <Link href="/admin/posicoes" style={styles.link}>
              Jogadores sem posição
            </Link>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.text, { color: colors.text, fontFamily: fonts.bodyBold }]}>Escudos e fotos dos jogadores</Text>
                <Text style={styles.text}>Desligado, o app mostra só a sigla e a cor dos clubes, para todos.</Text>
              </View>
              <Switch
                accessibilityLabel="Mostrar escudos e fotos dos jogadores"
                value={officialImages}
                disabled={imagesBusy}
                onValueChange={(v) => void toggleImages(v)}
                trackColor={{ true: colors.brand, false: colors.borderStrong }}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.overline}>Conta</Text>
          <Link href="/regras" style={styles.link}>
            Como jogar: regras, pontuação e preços
          </Link>
          <Link href="/privacidade" style={styles.link}>
            Política de privacidade
          </Link>
          <Button title="Sair" variant="outline" onPress={() => void signOut()} />
        </View>

        <View style={styles.card}>
          <Text style={styles.overline}>Excluir conta</Text>
          <Text style={styles.text}>
            Apaga sua conta, seu time, suas escalações e sua participação nas ligas. Ligas que você criou passam
            para o participante mais antigo. Não dá para desfazer.
          </Text>
          {confirmDelete ? (
            <>
              <Notice tone="error" text="Tem certeza? Tudo será apagado agora." />
              <Button title="Sim, excluir minha conta" variant="danger" loading={busy === 'delete'} onPress={remove} />
              <Button title="Cancelar" variant="ghost" onPress={() => setConfirmDelete(false)} />
            </>
          ) : (
            <Button title="Excluir minha conta" variant="danger" onPress={() => setConfirmDelete(true)} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl * 2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  overline: { ...typography.overline, color: colors.textMuted },
  text: { ...typography.body, fontSize: 14, color: colors.textMuted },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.sm },
  link: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.brand, textDecorationLine: 'underline', paddingVertical: spacing.xs },
});
