import { describe, expect, it } from 'vitest';

import { parseInviteInput } from './invite-parse';

describe('código do convite', () => {
  it('aceita link completo, link do app e código puro', () => {
    expect(parseInviteInput('https://golacofg.com.br/convite/3fa9c1d2e4b5')).toBe('3fa9c1d2e4b5');
    expect(parseInviteInput('golacofg://convite/abc123def456')).toBe('abc123def456');
    expect(parseInviteInput('  3fa9c1d2e4b5 ')).toBe('3fa9c1d2e4b5');
    expect(parseInviteInput('Bora? https://golacofg.com.br/convite/xyz987654321 valeu')).toBe('xyz987654321');
  });
  it('recusa texto que não é convite', () => {
    expect(parseInviteInput('')).toBeNull();
    expect(parseInviteInput('oi tudo bem')).toBeNull();
  });
});
