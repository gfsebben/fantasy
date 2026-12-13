import { describe, expect, it } from 'vitest';

import type { Position } from './formations';
import {
  addStarter,
  benchPriceCap,
  changeFormation,
  draftCost,
  emptyDraft,
  openSlots,
  removePlayer,
  sellAll,
  setBench,
  setCaptain,
  toggleLuxury,
  toSaveLineupArgs,
  validateDraft,
  withinBudget,
  type Draft,
  type DraftPlayer,
} from './lineup-draft';

// Elenco de teste: ids e preços iguais aos de supabase/tests/plain-postgres/50_app_checks.sql.
const roster: DraftPlayer[] = [];
function add(id: number, position: Position, price: number) {
  roster.push({ id, name: `J${id}`, position, price });
}
add(1, 'GOL', 8); add(2, 'GOL', 5);
add(3, 'LAT', 8); add(4, 'LAT', 8); add(5, 'LAT', 5);
add(6, 'ZAG', 8); add(7, 'ZAG', 8); add(8, 'ZAG', 5);
add(9, 'MEI', 8); add(10, 'MEI', 8); add(11, 'MEI', 8); add(12, 'MEI', 5);
add(13, 'ATA', 8); add(14, 'ATA', 8); add(15, 'ATA', 8); add(16, 'ATA', 9);
add(17, 'TEC', 8);
const players = new Map(roster.map((p) => [p.id, p]));
const P = (id: number) => players.get(id)!;

function build(ids: number[], formation: Draft['formation'] = '4-3-3'): Draft {
  let d = emptyDraft(formation);
  for (const id of ids) {
    const r = addStarter(d, P(id), players);
    if (!r.ok) throw new Error(r.error);
    d = r.draft;
  }
  return d;
}
const FULL_433 = [1, 3, 4, 6, 7, 9, 10, 11, 13, 14, 15, 17];

describe('rascunho da escalação', () => {
  it('escala respeitando as vagas da formação', () => {
    const d = build([1, 3, 4]);
    expect(openSlots(d, players)).toEqual({ GOL: 0, LAT: 0, ZAG: 2, MEI: 3, ATA: 3, TEC: 1 });
    const r = addStarter(d, P(5), players);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('Sem vaga de lateral na 4-3-3');
  });

  it('formação com 3 zagueiros não usa laterais', () => {
    const r = addStarter(emptyDraft('3-5-2'), P(3), players);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('não usa laterais');
  });

  it('não escala o mesmo jogador duas vezes', () => {
    const r = addStarter(build([1]), P(1), players);
    expect(r.ok).toBe(false);
  });

  it('time completo, com capitão e dentro do orçamento, pode salvar', () => {
    const r = setCaptain(build(FULL_433), P(13));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(draftCost(r.draft, players)).toBe(96);
      expect(validateDraft(r.draft, players, 100)).toEqual([]);
    }
  });

  it('aponta o que falta escalar e o capitão', () => {
    const issues = validateDraft(build([1, 3]), players, 100);
    expect(issues).toContain('Falta escalar: 1 lateral, 2 zagueiros, 3 meias, 3 atacantes, 1 técnico.');
    expect(issues).toContain('Escolha o capitão entre os titulares.');
  });

  it('técnico não pode ser capitão; reserva não pode ser capitão', () => {
    expect(setCaptain(build(FULL_433), P(17)).ok).toBe(false);
    expect(setCaptain(build(FULL_433), P(2)).ok).toBe(false);
  });

  it('gingas insuficientes', () => {
    const r = setCaptain(build(FULL_433), P(13));
    if (!r.ok) throw new Error();
    expect(validateDraft(r.draft, players, 90)).toEqual([
      'Gingas insuficientes: o time custa G$ 96,00 e você tem G$ 90,00.',
    ]);
  });

  it('banco: 1 por posição, substitui o reserva anterior e não aceita técnico', () => {
    let d = build(FULL_433);
    let r = setBench(d, P(12), players);
    if (!r.ok) throw new Error();
    d = r.draft;
    r = toggleLuxury(d, 12);
    if (!r.ok) throw new Error();
    d = r.draft;
    expect(d.luxuryId).toBe(12);
    expect(setBench(d, P(17), players).ok).toBe(false);
    expect(setBench(d, P(13), players).ok).toBe(false); // já é titular
    // Outro meia no banco: substitui o 12 e a reserva de luxo cai.
    const titular = removePlayer(d, 11);
    r = setBench(titular, P(11), players);
    if (!r.ok) throw new Error();
    expect(r.draft.bench).toEqual([11]);
    expect(r.draft.luxuryId).toBeNull();
  });

  it('banco paga como titular por padrão; grátis se a temporada mandar', () => {
    let d = build(FULL_433);
    const r = setBench(d, P(2), players);
    if (!r.ok) throw new Error();
    d = { ...r.draft, captainId: 13 };
    expect(draftCost(d, players)).toBe(101);
    expect(draftCost(d, players, { benchCosts: false, benchPriceCap: false })).toBe(96);
    expect(validateDraft(d, players, 100)).toEqual([
      'Gingas insuficientes: o time custa G$ 101,00 e você tem G$ 100,00.',
    ]);
  });

  it('sem teto de preço no banco por padrão; com teto, reserva acima do titular mais barato é barrado', () => {
    let d = build(FULL_433);
    const r = setBench(d, P(16), players);
    if (!r.ok) throw new Error();
    d = { ...r.draft, captainId: 13 };
    expect(benchPriceCap(d, 'ATA', players)).toBeNull();
    expect(validateDraft(d, players, 105)).toEqual([]);
    const capped = { benchCosts: false, benchPriceCap: true };
    expect(benchPriceCap(d, 'ATA', players, capped)).toBe(8);
    expect(validateDraft(d, players, 100, capped)).toEqual([
      'O reserva J16 custa mais que o atacante titular mais barato.',
    ]);
  });

  it('reserva de luxo só no banco', () => {
    expect(toggleLuxury(build(FULL_433), 13).ok).toBe(false);
  });

  it('tirar o capitão do time limpa a braçadeira', () => {
    const r = setCaptain(build(FULL_433), P(13));
    if (!r.ok) throw new Error();
    expect(removePlayer(r.draft, 13).captainId).toBeNull();
  });

  it('trocar formação tira quem não cabe (os últimos escalados da posição)', () => {
    const r = setCaptain(build(FULL_433), P(4));
    if (!r.ok) throw new Error();
    const { draft, removed } = changeFormation(r.draft, '3-5-2', players);
    expect(removed.map((p) => p.id)).toEqual([3, 4, 15]);
    expect(draft.formation).toBe('3-5-2');
    expect(draft.captainId).toBeNull();
    expect(openSlots(draft, players)).toEqual({ GOL: 0, LAT: 0, ZAG: 1, MEI: 2, ATA: 0, TEC: 0 });
  });

  it('jogador que sumiu do mercado aparece como problema', () => {
    const d: Draft = { ...build(FULL_433), captainId: 13, bench: [99] };
    expect(validateDraft(d, players, 100)[0]).toContain('indisponível');
  });

  it('argumentos da RPC save_lineup', () => {
    const d: Draft = { ...build(FULL_433), captainId: 13, bench: [12], luxuryId: 12 };
    expect(toSaveLineupArgs(d, 7)).toEqual({
      p_round_id: 7,
      p_formation: '4-3-3',
      p_starters: FULL_433,
      p_bench: [12],
      p_captain: 13,
      p_luxury: 12,
    });
  });
});

describe('saldo na hora de contratar', () => {
  const ten = [1, 3, 4, 6, 7, 9, 10, 11, 13, 14]; // 10 titulares a G$ 8 = G$ 80

  it('barra o titular que passa do patrimônio e diz quanto falta', () => {
    const d = build(ten);
    const r = withinBudget(d, addStarter(d, P(15), players), P(15), players, 85);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('faltam G$ 3,00');
  });

  it('deixa contratar quando cabe exatamente', () => {
    const d = build(ten);
    expect(withinBudget(d, addStarter(d, P(15), players), P(15), players, 88).ok).toBe(true);
  });

  it('banco pago também conta, e trocar reserva por outro mais barato sempre pode', () => {
    let d = build(ten);
    const r1 = withinBudget(d, setBench(d, P(16), players), P(16), players, 85); // ATA reserva G$ 9
    expect(r1.ok).toBe(false);
    const r2 = setBench(d, P(16), players);
    if (!r2.ok) throw new Error(r2.error);
    d = r2.draft; // já acima do saldo (ex.: preço subiu)
    const r3 = withinBudget(d, setBench(d, P(15), players), P(15), players, 85); // troca por G$ 8
    expect(r3.ok).toBe(true);
  });

  it('não muda o erro de regra (sem vaga) para erro de saldo', () => {
    const d = build([...ten, 15]);
    const r = withinBudget(d, addStarter(d, P(16), players), P(16), players, 0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('Sem vaga');
  });
});

describe('vender o time inteiro', () => {
  it('esvazia titulares, técnico, banco, capitão e luxo, e mantém a formação', () => {
    let d = build([1, 3, 4, 6, 7, 9, 10, 11, 13, 14, 15, 17], '4-3-3');
    let r = setBench(d, P(2), players);
    if (!r.ok) throw new Error(r.error);
    d = r.draft;
    r = setCaptain(d, P(13));
    if (!r.ok) throw new Error(r.error);
    r = toggleLuxury(r.draft, 2);
    if (!r.ok) throw new Error(r.error);
    expect(draftCost(r.draft, players)).toBeGreaterThan(0);
    const sold = sellAll(r.draft);
    expect(sold).toEqual(emptyDraft('4-3-3'));
    expect(draftCost(sold, players)).toBe(0);
  });

  it('mantém outra formação escolhida', () => {
    expect(sellAll(build([1, 13], '3-5-2')).formation).toBe('3-5-2');
  });
});
