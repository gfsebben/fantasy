import * as Linking from 'expo-linking';
import { Platform, Share } from 'react-native';

// Link do convite de liga. Com EXPO_PUBLIC_INVITE_BASE_URL (ex.: https://golacofg.com.br), o link é
// https e abre a versão web ou o app (links universais). Sem ele, usa o esquema do app (golacofg://).
const BASE = process.env.EXPO_PUBLIC_INVITE_BASE_URL?.replace(/\/+$/, '');

export function inviteUrl(code: string): string {
  if (BASE) return `${BASE}/convite/${code}`;
  return Linking.createURL(`/convite/${code}`);
}

export { parseInviteInput } from './invite-parse';

export function inviteMessage(leagueName: string, code: string): string {
  return `Bora jogar no Golaço FG? Entra na minha liga "${leagueName}": ${inviteUrl(code)}`;
}

/** Abre o compartilhamento do aparelho (WhatsApp etc.). Retorna false se não deu para abrir. */
export async function shareInvite(leagueName: string, code: string): Promise<boolean> {
  const message = inviteMessage(leagueName, code);
  try {
    if (Platform.OS === 'web') {
      const nav = globalThis.navigator as Navigator | undefined;
      if (nav?.share) {
        await nav.share({ text: message });
        return true;
      }
      return false;
    }
    await Share.share({ message });
    return true;
  } catch {
    return false;
  }
}
