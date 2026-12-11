import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { colors, spacing, typography } from '@/theme/theme';

// Política de privacidade (LGPD). Aberta sem login: as lojas pedem o link público.
// TODO antes de publicar: preencher razão social, CNPJ e e-mail do encarregado (marcados com [ ]).
const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Quem somos',
    body: [
      'O Golaço FG é um fantasy game gratuito do Campeonato Brasileiro Série A, oferecido por [RAZÃO SOCIAL], CNPJ [CNPJ]. Contato do encarregado de dados: [E-MAIL DE CONTATO].',
      'O jogo não envolve dinheiro: não há inscrição paga, prêmio nem aposta.',
    ],
  },
  {
    title: 'Dados que coletamos',
    body: [
      'Conta: seu e-mail e, se você entrar com Google ou Apple, o identificador da conta e o nome que esses serviços nos enviam. Com a Apple, você pode esconder seu e-mail.',
      'Perfil: o nome ou apelido que você escolher e, se quiser, seu time do coração.',
      'Jogo: seu time, escalações, pontuações e as ligas de que participa.',
      'Notificações: se você permitir, o código do aparelho para receber avisos (mercado fechando, resultado da rodada).',
      'Não coletamos localização, contatos, fotos nem dados de pagamento, e não usamos seus dados para publicidade.',
    ],
  },
  {
    title: 'Para que usamos',
    body: [
      'Para criar e proteger sua conta, calcular pontuações e rankings, mostrar seu nome e seu time aos participantes das suas ligas e enviar as notificações que você autorizou. A base legal é a execução do serviço que você pediu ao criar a conta (LGPD, art. 7º, V).',
    ],
  },
  {
    title: 'Quem vê seus dados',
    body: [
      'O nome do seu time aparece no ranking geral. Seu nome ou apelido aparece só para quem está numa liga com você. Sua escalação fica visível para os outros só depois que o mercado da rodada fecha.',
      'Usamos fornecedores que processam dados em nosso nome: Supabase (banco de dados e login), Expo (envio de notificações), Google e Apple (quando você entra com eles). Alguns ficam fora do Brasil, com as garantias exigidas pela LGPD.',
      'Não vendemos nem alugamos seus dados.',
    ],
  },
  {
    title: 'Por quanto tempo',
    body: [
      'Enquanto sua conta existir. Ao excluir a conta, apagamos seus dados na hora, salvo o que a lei obrigar a guardar.',
    ],
  },
  {
    title: 'Seus direitos',
    body: [
      'Você pode acessar e corrigir seus dados no próprio app (Perfil), excluir a conta a qualquer momento em Perfil › Excluir minha conta e pedir informações ou outros direitos da LGPD (art. 18) pelo e-mail [E-MAIL DE CONTATO].',
      'O Golaço FG não é destinado a menores de 13 anos.',
    ],
  },
];

export default function PrivacyScreen() {
  return (
    <View style={styles.flex}>
      <BrandHeader title="Política de privacidade" subtitle="Atualizada em dezembro de 2026" back />
      <ScrollView contentContainerStyle={styles.body}>
        {SECTIONS.map((s) => (
          <View key={s.title} style={styles.section}>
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
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xxxl * 2 },
  section: { gap: spacing.sm },
  title: { ...typography.titleS, color: colors.text },
  text: { ...typography.body, color: colors.text },
});
