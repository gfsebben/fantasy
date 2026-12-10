-- Golaço FG · fechamento do mercado (CLAUDE.md, seção 7).
-- Decisão do Gabriel em 10/12/2026: o mercado fecha 30 minutos antes do primeiro jogo da rodada.

update public.seasons set market_close_minutes_before = 30 where year = 2027;
