-- Golaço FG · temporada 2027 e tabela de pontuação aprovada (CLAUDE.md, seção 6).
-- Valores copiados da tabela aprovada. Mudança de valor = nova migração + aprovação do Gabriel.

insert into public.seasons (year, name, is_current, initial_balance)
values (2027, 'Brasileirão Série A 2027', true, 100);

with season as (select id from public.seasons where year = 2027),
rules (sort_order, code, name, points, applies_to, notes) as (
  values
    -- Scouts herdados do padrão que o cartoleiro conhece
    ( 1, 'G',  'Gol',                       8.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    ( 2, 'A',  'Assistência',               5.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    ( 3, 'DP', 'Defesa de pênalti',         7.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    ( 4, 'SG', 'Jogo sem sofrer gol',       5.0, '{GOL,LAT,ZAG}',         'Calculado: placar + minutos em campo. Minutos mínimos: decisão pendente (seção 12).'),
    ( 5, 'FT', 'Finalização na trave',      3.0, '{GOL,LAT,ZAG,MEI,ATA}', 'A confirmar na Sportmonks (hit woodwork). Sem esse dado, a trave conta como FD/FF.'),
    ( 6, 'FD', 'Finalização defendida',     1.2, '{GOL,LAT,ZAG,MEI,ATA}', 'Calculado: chutes no alvo - gols.'),
    ( 7, 'DS', 'Desarme',                   1.2, '{GOL,LAT,ZAG,MEI,ATA}', null),
    ( 8, 'DE', 'Defesa',                    1.0, '{GOL}',                 'A confirmar na Sportmonks (saves).'),
    ( 9, 'PS', 'Pênalti sofrido',           1.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (10, 'FF', 'Finalização para fora',     0.8, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (11, 'FS', 'Falta sofrida',             0.5, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (12, 'PI', 'Passe incompleto',         -0.1, '{LAT,ZAG,MEI,ATA}',     'Calculado: passes - passes certos. Não vale para GOL.'),
    (13, 'IM', 'Impedimento',              -0.1, '{GOL,LAT,ZAG,MEI,ATA}', 'A confirmar na Sportmonks (offsides).'),
    (14, 'FC', 'Falta cometida',           -0.3, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (15, 'CA', 'Cartão amarelo',           -1.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (16, 'GS', 'Gol sofrido',              -1.0, '{GOL}',                 'Calculado: gols do adversário com ele em campo.'),
    (17, 'PC', 'Pênalti cometido',         -1.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (18, 'GC', 'Gol contra',               -3.0, '{GOL,LAT,ZAG,MEI,ATA}', 'Eventos do jogo (own goal).'),
    (19, 'CV', 'Cartão vermelho',          -3.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (20, 'PP', 'Pênalti perdido',          -4.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
    -- Scouts novos do Golaço FG (valores iniciais, calibrar na simulação de 2026)
    (21, 'IN', 'Interceptação',             0.8, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (22, 'PD', 'Passe decisivo',            0.8, '{GOL,LAT,ZAG,MEI,ATA}', 'Só conta se o lance não virou assistência.'),
    (23, 'DR', 'Drible certo',              0.5, '{GOL,LAT,ZAG,MEI,ATA}', null),
    (24, 'CT', 'Corte',                     0.2, '{GOL,LAT,ZAG,MEI,ATA}', 'Valor baixo de propósito.'),
    (25, 'GP', 'Grande chance perdida',    -0.8, '{GOL,LAT,ZAG,MEI,ATA}', 'Opcional: pode ser desligado (enabled = false).')
)
insert into public.scoring_rules (season_id, sort_order, code, name, points, applies_to, notes)
select season.id, r.sort_order, r.code, r.name, r.points, r.applies_to::public.position_code[], r.notes
from season, rules r;
