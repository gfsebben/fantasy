import { TeamRoundScreen } from '@/components/TeamRoundScreen';
import { useGameState } from '@/lib/game-state';

// Rodada ao vivo do próprio time: parcial, o porquê de cada pontuação, quem já jogou, quem está em
// campo e quem ainda falta jogar. Atualiza sozinha a cada 30 s.
export default function LiveRoundScreen() {
  const { state } = useGameState();
  return <TeamRoundScreen teamId={state?.team?.id} />;
}
