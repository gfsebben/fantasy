// Formações e vagas por posição (CLAUDE.md, seção 4).

export const OUTFIELD_POSITIONS = ['GOL', 'LAT', 'ZAG', 'MEI', 'ATA'] as const;
export const POSITIONS = [...OUTFIELD_POSITIONS, 'TEC'] as const;

export type OutfieldPosition = (typeof OUTFIELD_POSITIONS)[number];
export type Position = (typeof POSITIONS)[number];

export const FORMATIONS = ['3-4-3', '3-5-2', '4-3-3', '4-4-2', '4-5-1', '5-3-2', '5-4-1'] as const;
export type Formation = (typeof FORMATIONS)[number];

export type FormationSlots = Record<Position, number>;

export function isFormation(value: string): value is Formation {
  return (FORMATIONS as readonly string[]).includes(value);
}

/**
 * Quantos titulares de cada posição a formação exige.
 * Com 4 ou 5 defensores: 2 laterais e o resto zagueiros. Com 3: 3 zagueiros.
 * Sempre 1 goleiro e 1 técnico.
 */
export function formationSlots(formation: Formation): FormationSlots {
  const [defenders, midfielders, attackers] = formation.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const fullBacks = defenders >= 4 ? 2 : 0;

  return {
    GOL: 1,
    LAT: fullBacks,
    ZAG: defenders - fullBacks,
    MEI: midfielders,
    ATA: attackers,
    TEC: 1,
  };
}
