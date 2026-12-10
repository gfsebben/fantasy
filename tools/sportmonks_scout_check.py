#!/usr/bin/env python3
"""
Golaco FG - Sportmonks scout validation (roadmap item 1, "Fundacao").

Fetches finished fixtures from the Sportmonks Football API v3, reads the
per-player statistics (lineups.details) and checks which scouts of the
approved scoring table (CLAUDE.md, section 6) are present, mapping each scout
to the Sportmonks type_id(s) that feed it.

Usage (Python 3.9+, standard library only):

    export SPORTMONKS_API_TOKEN=...        # never hard-code or commit the key
    python3 sportmonks_scout_check.py                       # Brasileirao 2026
    python3 sportmonks_scout_check.py --league 271          # Danish Superliga (free plan)
    python3 sportmonks_scout_check.py --league 501          # Scottish Premiership (free plan)
    python3 sportmonks_scout_check.py --fixtures 10 --out report.json

The token is read only from the SPORTMONKS_API_TOKEN environment variable and
sent in the Authorization header (so it never shows up in URLs or logs).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, timedelta

BASE = "https://api.sportmonks.com/v3"
BRASILEIRAO_LEAGUE_ID = 648
FINISHED_STATE_IDS = {5}  # FT

# Scout -> Sportmonks developer_name(s) needed. "any" = at least one must exist,
# "all" = every one must exist (calculated scouts). Documented type_ids (docs,
# player statistics page) in comments, but the script resolves IDs live.
SCOUTS = [
    # code, name (pt-BR), mode, developer names
    ("G", "Gol", "any", ["GOALS"]),                                    # 52
    ("A", "Assistência", "any", ["ASSISTS"]),                          # 79
    ("DP", "Defesa de pênalti", "any", ["PENALTIES_SAVED", "SAVED_PENALTIES", "PENALTIES:saved"]),
    ("SG", "Jogo sem sofrer gol", "all", ["MINUTES_PLAYED", "@scores"]),  # 119 + fixture score
    ("FT", "Finalização na trave", "any", ["HIT_WOODWORK"]),           # 64
    ("FD", "Finalização defendida", "all", ["SHOTS_ON_TARGET", "GOALS"]),  # 86, 52
    ("DS", "Desarme", "any", ["TACKLES"]),                             # 78
    ("DE", "Defesa (GOL)", "any", ["SAVES"]),                          # 57
    ("PS", "Pênalti sofrido", "any", ["PENALTIES_WON", "PENALTY_WON", "PENALTIES:won"]),
    ("FF", "Finalização para fora", "any", ["SHOTS_OFF_TARGET"]),      # 41
    ("FS", "Falta sofrida", "any", ["PLAYER_FOULS_DRAWN", "FOULS_DRAWN"]),  # 96
    ("PI", "Passe incompleto", "all", ["PASSES", "ACCURATE_PASSES"]),  # 80, 116
    ("IM", "Impedimento", "any", ["OFFSIDES"]),                        # 51
    ("FC", "Falta cometida", "any", ["FOULS"]),                        # 56
    ("CA", "Cartão amarelo", "any", ["YELLOWCARDS"]),                  # 84
    ("GS", "Gol sofrido (GOL)", "any", ["GOALKEEPER_GOALS_CONCEDED", "GOALS_CONCEDED"]),  # 1535, 88
    ("PC", "Pênalti cometido", "any", ["PENALTIES_COMMITTED", "PENALTY_COMMITTED", "PENALTIES:committed"]),
    ("GC", "Gol contra", "any", ["OWN_GOALS", "@event:OWNGOAL"]),     # 324 or event
    ("CV", "Cartão vermelho", "any", ["REDCARDS", "YELLOWRED_CARDS"]), # 83, 85
    ("PP", "Pênalti perdido", "any", ["PENALTIES_MISSES", "PENALTIES_MISSED", "PENALTIES:missed"]),  # 112
    ("IN", "Interceptação", "any", ["INTERCEPTIONS"]),                 # 100
    ("PD", "Passe decisivo", "any", ["KEY_PASSES"]),                   # 117
    ("DR", "Drible certo", "any", ["SUCCESSFUL_DRIBBLES"]),            # 109
    ("CT", "Corte", "any", ["CLEARANCES"]),                            # 101
    ("GP", "Grande chance perdida", "any", ["BIG_CHANCES_MISSED"]),    # 581
]


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"HTTP {status}: {message}")
        self.status = status
        self.message = message


def get_token() -> str:
    token = os.environ.get("SPORTMONKS_API_TOKEN", "").strip()
    if not token:
        sys.exit("Erro: defina a variável de ambiente SPORTMONKS_API_TOKEN com a chave da Sportmonks.")
    return token


def api_get(path: str, token: str, params: dict | None = None) -> dict:
    url = f"{BASE}{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"Authorization": token, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            # Out-of-plan resources come back as HTTP 200 with no "data" key and
            # a message like "...you don't have access to it via your current subscription".
            if "data" not in body:
                msg = str(body.get("message", "resposta sem 'data'"))
                status = 403 if "access" in msg.lower() or "subscription" in msg.lower() else 404
                raise ApiError(status, msg)
            return body
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            try:
                msg = json.loads(body).get("message", body)
            except ValueError:
                msg = body[:300]
            if e.code == 429 and attempt < 2:
                time.sleep(30)
                continue
            raise ApiError(e.code, msg) from None
    raise ApiError(429, "rate limited")


def api_get_all(path: str, token: str, params: dict | None = None, max_pages: int = 200) -> list:
    params = dict(params or {})
    params.setdefault("per_page", 50)
    out, page = [], 1
    while page <= max_pages:
        params["page"] = page
        data = api_get(path, token, params)
        chunk = data.get("data") or []
        out.extend(chunk if isinstance(chunk, list) else [chunk])
        if not (data.get("pagination") or {}).get("has_more"):
            break
        page += 1
    return out


def load_types(token: str) -> dict[int, dict]:
    return {t["id"]: t for t in api_get_all("/core/types", token)}


def find_season(token: str, league_id: int, season_name: str | None) -> dict:
    data = api_get(f"/football/leagues/{league_id}", token, {"include": "seasons"})["data"]
    seasons = data.get("seasons") or []
    if season_name:
        match = [s for s in seasons if season_name in str(s.get("name"))]
    else:
        match = [s for s in seasons if s.get("is_current")] or sorted(
            seasons, key=lambda s: str(s.get("starting_at") or ""), reverse=True)[:1]
    if not match:
        names = ", ".join(str(s.get("name")) for s in seasons)
        sys.exit(f"Temporada '{season_name}' não encontrada na liga {league_id}. Disponíveis: {names}")
    return {"league": data.get("name"), **match[0]}


def finished_fixture_ids(token: str, league_id: int, season: dict, limit: int) -> list[int]:
    start = date.fromisoformat(str(season.get("starting_at"))[:10])
    end = min(date.fromisoformat(str(season.get("ending_at"))[:10]), date.today())
    ids: list[int] = []
    # Walk backwards in 30-day windows (the between endpoint is range-limited).
    cursor = end
    while cursor >= start and len(ids) < limit:
        win_start = max(start, cursor - timedelta(days=29))
        fixtures = api_get_all(
            f"/football/fixtures/between/{win_start}/{cursor}", token,
            {"filters": f"fixtureLeagues:{league_id}"}, max_pages=10)
        done = [f for f in fixtures if f.get("season_id") == season["id"]
                and f.get("state_id") in FINISHED_STATE_IDS]
        done.sort(key=lambda f: f.get("starting_at") or "", reverse=True)
        ids.extend(f["id"] for f in done if f["id"] not in ids)
        cursor = win_start - timedelta(days=1)
    return ids[:limit]


def analyze_fixture(token: str, fixture_id: int, types: dict, acc: dict) -> dict:
    data = api_get(f"/football/fixtures/{fixture_id}", token,
                   {"include": "participants;scores;lineups.details;events"})["data"]
    lineups = data.get("lineups") or []
    players_with_details = 0
    goals_by_team: dict[int, float] = defaultdict(float)
    for lu in lineups:
        details = lu.get("details") or []
        if details:
            players_with_details += 1
        for d in details:
            tid = d.get("type_id")
            raw = (d.get("data") or {}).get("value")
            entry = acc["types"].setdefault(tid, {"players": 0, "nonzero": 0, "fixtures": set(), "sample": raw})
            entry["players"] += 1
            entry["fixtures"].add(fixture_id)
            if isinstance(raw, dict):
                for k, v in raw.items():
                    acc["subkeys"][(tid, k)] += 0  # key exists, even if zero
                    if isinstance(v, (int, float)) and v:
                        acc["subkeys"][(tid, k)] += 1
                        entry["nonzero"] += 1
            elif isinstance(raw, (int, float)) and raw:
                entry["nonzero"] += 1
            if types.get(tid, {}).get("developer_name") == "GOALS" and isinstance(raw, (int, float)):
                goals_by_team[lu.get("team_id")] += raw
    for ev in data.get("events") or []:
        dev = types.get(ev.get("type_id"), {}).get("developer_name", f"event_{ev.get('type_id')}")
        acc["events"][dev] += 1
    # Sanity check: player goals vs final score (own goals explain differences).
    final = {}
    for s in data.get("scores") or []:
        if s.get("description") == "CURRENT":
            sc = s.get("score") or {}
            final[s.get("participant_id")] = sc.get("goals")
    return {
        "fixture_id": fixture_id,
        "name": data.get("name"),
        "starting_at": data.get("starting_at"),
        "lineup_rows": len(lineups),
        "players_with_details": players_with_details,
        "score": final,
        "player_goals_by_team": dict(goals_by_team),
        "has_scores": bool(final),
    }


def build_mapping(types: dict, acc: dict) -> list[dict]:
    seen_dev = {types.get(t, {}).get("developer_name"): t for t in acc["types"]}
    rows = []
    for code, name, mode, needs in SCOUTS:
        found, missing = [], []
        for n in needs:
            ok = False
            if n == "@scores":
                ok = acc["fixtures_with_scores"] > 0
                label = "placar do jogo"
            elif n.startswith("@event:"):
                ev = n.split(":", 1)[1]
                ok = acc["events"].get(ev, 0) > 0
                label = f"evento {ev}"
            elif ":" in n:
                dev, key = n.split(":", 1)
                tid = seen_dev.get(dev)
                ok = tid is not None and any(k == key for (t, k) in acc["subkeys"] if t == tid)
                label = f"{dev}.{key} (type {tid})"
            else:
                tid = seen_dev.get(n)
                ok = tid is not None
                label = f"{n} (type {tid})"
            (found if ok else missing).append(label if ok else n)
        status = (bool(found) if mode == "any" else not missing)
        # Rare scouts (own goal, penalties) may simply not happen in the sample:
        # flag whether the type at least exists in the Sportmonks catalog.
        catalog = sorted({f"{n} (type {t})" for t, ty in types.items() for n in needs
                          if ty.get("developer_name") == n.removeprefix("@event:").split(":", 1)[0]})
        rows.append({"code": code, "name": name, "confirmed": status, "found": found, "in_catalog": catalog,
                     "missing": [] if status and mode == "any" else missing})
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description="Valida os scouts da Sportmonks contra a tabela do Golaço FG.")
    ap.add_argument("--league", type=int, default=BRASILEIRAO_LEAGUE_ID)
    ap.add_argument("--season", default=None, help="Trecho do nome da temporada, ex.: 2026")
    ap.add_argument("--fixtures", type=int, default=10, help="Quantos jogos encerrados analisar")
    ap.add_argument("--fixture-ids", default="", help="IDs de jogos separados por vírgula (pula a busca)")
    ap.add_argument("--out", default="sportmonks_scout_report.json")
    args = ap.parse_args()
    if args.season is None and args.league == BRASILEIRAO_LEAGUE_ID:
        args.season = "2026"

    token = get_token()
    report: dict = {"league_id": args.league}

    # 1. What does this key have access to?
    try:
        my = api_get_all("/my/leagues", token, max_pages=20)
        report["accessible_leagues"] = sorted({f"{l.get('id')} {l.get('name')}" for l in my})
        print("Ligas liberadas na sua chave:", ", ".join(report["accessible_leagues"]) or "(nenhuma)")
    except ApiError as e:
        print(f"Aviso: não consegui listar as ligas da assinatura ({e}).")

    print("Baixando os tipos de estatística (core/types)...")
    types = load_types(token)

    try:
        if args.fixture_ids:
            ids = [int(x) for x in args.fixture_ids.split(",") if x.strip()]
        else:
            season = find_season(token, args.league, args.season)
            report["season"] = {"id": season["id"], "name": season.get("name"), "league": season.get("league")}
            print(f"Temporada: {season.get('league')} {season.get('name')} (id {season['id']})")
            ids = finished_fixture_ids(token, args.league, season, args.fixtures)
    except ApiError as e:
        if e.status in (401, 403):
            sys.exit(f"A chave não tem acesso à liga {args.league}: {e.message}\n"
                     "O plano grátis só cobre Superliga dinamarquesa (271) e Premiership escocesa (501).")
        raise
    if not ids:
        sys.exit("Nenhum jogo encerrado encontrado.")
    print(f"Analisando {len(ids)} jogos...")

    acc = {"types": {}, "subkeys": defaultdict(int), "events": defaultdict(int), "fixtures_with_scores": 0}
    fixtures = []
    for fid in ids:
        try:
            f = analyze_fixture(token, fid, types, acc)
        except ApiError as e:
            print(f"  jogo {fid}: erro {e}")
            continue
        acc["fixtures_with_scores"] += int(f["has_scores"])
        fixtures.append(f)
        print(f"  {f['name']} ({str(f['starting_at'])[:10]}): {f['players_with_details']}/{f['lineup_rows']} "
              f"jogadores com estatísticas")

    mapping = build_mapping(types, acc)
    report["fixtures"] = fixtures
    report["scouts"] = mapping
    report["types_seen"] = [
        {"type_id": tid, "developer_name": types.get(tid, {}).get("developer_name"),
         "name": types.get(tid, {}).get("name"), "player_rows": v["players"],
         "nonzero_rows": v["nonzero"], "fixtures": len(v["fixtures"]), "sample_value": v["sample"]}
        for tid, v in sorted(acc["types"].items(), key=lambda kv: kv[0] or 0)
    ]
    report["dict_value_keys"] = sorted({f"{t}.{k}" for (t, k) in acc["subkeys"]})
    report["events_seen"] = dict(acc["events"])

    print("\nScout | Status | Fonte")
    for r in mapping:
        mark = "OK " if r["confirmed"] else "FALTA"
        src = ", ".join(r["found"]) if r["confirmed"] else "não veio nos jogos: " + ", ".join(r["missing"])
        if not r["confirmed"] and r["in_catalog"]:
            src += " | existe no catálogo: " + ", ".join(r["in_catalog"])
        print(f"{r['code']:>3} {r['name']:<24} {mark:<6} {src}")
    print("\nTipos de estatística vistos nos jogadores:")
    for t in report["types_seen"]:
        print(f"  {t['type_id']:>6} {str(t['developer_name']):<30} linhas={t['player_rows']:<5} "
              f"não-zero={t['nonzero_rows']:<5} exemplo={json.dumps(t['sample_value'])[:60]}")

    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2, default=str)
    print(f"\nRelatório completo salvo em {args.out}")


if __name__ == "__main__":
    main()
