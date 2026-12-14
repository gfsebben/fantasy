import { useLocalSearchParams } from 'expo-router';

import { TeamRoundScreen } from '@/components/TeamRoundScreen';

// Time de um participante da liga (tocando no nome dele no ranking). Só com o mercado fechado.
export default function TeamScreen() {
  const { id, nome } = useLocalSearchParams<{ id: string; nome?: string }>();
  return <TeamRoundScreen teamId={Number(id) || null} title={nome} />;
}
