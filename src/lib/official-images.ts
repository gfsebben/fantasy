import { useGameState } from './game-state';

/**
 * Mostrar escudos e fotos da Sportmonks? Chave em public.app_settings.show_official_images
 * (o admin desliga em Perfil › Admin, sem publicar o app de novo). Desligada, ou sem imagem,
 * o app mostra a sigla + cor do clube.
 */
export function useOfficialImages(): boolean {
  const { state } = useGameState();
  return state?.settings?.show_official_images ?? true;
}
