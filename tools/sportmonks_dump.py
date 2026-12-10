#!/usr/bin/env python3
"""
Golaco FG - raw dump of a full Sportmonks season (default: Brasileirao Serie A 2026).

Saves the raw JSON payloads, untouched, for the season simulator and for the
importer tests. Re-runnable: finished fixtures already on disk are skipped,
anything else is fetched again. Standard library only (Python 3.9+).

    $env:SPORTMONKS_API_TOKEN = "..."     # never hard-code or commit the key
    python sportmonks_dump.py --out C:\\Fantasy\\data\\sportmonks

Layout written under <out>/<league_id>_<season_id>/ is documented in
docs/sportmonks-data.md.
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
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://api.sportmonks.com/v3"
FINISHED_STATES = {5, 7, 8}  # FT, AET, FT_PEN
# Everything the Starter plan grants on a fixture (xGFixture, pressure,
# predictions, odds and expectedLineups are refused with 403).
FIXTURE_CORE = ("participants;scores;state;venue;round;stage;periods;events;statistics;formations;"
                "lineups.details;lineups.player;lineups.position;lineups.detailedposition;lineups.type;"
                "coaches;referees;sidelined;metadata;weatherreport")
FIXTURE_EXTRA = "comments;timeline;trends;ballCoordinates;tvStations"


class Api:
    def __init__(self, token: str, min_remaining: int = 25):
        self.token = token
        self.min_remaining = min_remaining
        self.calls = 0

    def get(self, path: str, params: dict | None = None) -> dict:
        url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
        req = urllib.request.Request(url, headers={"Authorization": self.token, "Accept": "application/json"})
        for attempt in range(6):
            try:
                with urllib.request.urlopen(req, timeout=120) as resp:
                    body = json.loads(resp.read().decode("utf-8"))
                self.calls += 1
                rl = body.get("rate_limit") or {}
                if isinstance(rl.get("remaining"), int) and rl["remaining"] < self.min_remaining:
                    wait = int(rl.get("resets_in_seconds") or 60) + 5
                    print(f"  limite quase no fim ({rl}); aguardando {wait}s", flush=True)
                    time.sleep(wait)
                return body
            except urllib.error.HTTPError as e:
                msg = e.read().decode("utf-8", "replace")[:300]
                if e.code == 429 or e.code >= 500:
                    wait = 60 * (attempt + 1)
                    print(f"  HTTP {e.code} em {path}; nova tentativa em {wait}s", flush=True)
                    time.sleep(wait)
                    continue
                raise RuntimeError(f"HTTP {e.code} em {path}: {msg}") from None
            except (urllib.error.URLError, TimeoutError) as e:
                wait = 15 * (attempt + 1)
                print(f"  erro de rede em {path} ({e}); nova tentativa em {wait}s", flush=True)
                time.sleep(wait)
        raise RuntimeError(f"desisti de {path} depois de 6 tentativas")

    def get_all(self, path: str, params: dict | None = None) -> list:
        params = dict(params or {})
        params.setdefault("per_page", 50)
        out, page = [], 1
        while True:
            params["page"] = page
            body = self.get(path, params)
            if "data" not in body:
                raise RuntimeError(f"{path}: resposta sem 'data' ({body.get('message')})")
            chunk = body["data"] or []
            out.extend(chunk if isinstance(chunk, list) else [chunk])
            if not (body.get("pagination") or {}).get("has_more"):
                return out
            page += 1


def save(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def main() -> None:
    ap = argparse.ArgumentParser(description="Baixa o payload bruto de uma temporada da Sportmonks.")
    ap.add_argument("--league", type=int, default=648)
    ap.add_argument("--season", type=int, default=26763)
    ap.add_argument("--out", default=r"C:\Fantasy\data\sportmonks")
    ap.add_argument("--skip-extra", action="store_true", help="Não baixa comments/timeline/trends")
    ap.add_argument("--refresh", action="store_true", help="Baixa de novo mesmo os jogos já salvos")
    ap.add_argument("--limit", type=int, default=0, help="Só os N primeiros jogos (teste)")
    args = ap.parse_args()

    token = os.environ.get("SPORTMONKS_API_TOKEN", "").strip()
    if not token:
        sys.exit("Defina a variável de ambiente SPORTMONKS_API_TOKEN.")
    api = Api(token)
    root = Path(args.out) / f"{args.league}_{args.season}"
    started = datetime.now(timezone.utc).isoformat()
    print(f"Destino: {root}", flush=True)

    # 1. Catalogs and season structure.
    save(root / "meta" / "types.json", api.get_all("/core/types"))
    save(root / "meta" / "states.json", api.get_all("/football/states"))
    save(root / "meta" / "league.json", api.get(f"/football/leagues/{args.league}"))
    save(root / "meta" / "season.json",
         api.get(f"/football/seasons/{args.season}", {"include": "stages;rounds"}))
    save(root / "meta" / "schedule.json", api.get(f"/football/schedules/seasons/{args.season}"))
    try:
        save(root / "meta" / "standings.json",
             api.get(f"/football/standings/seasons/{args.season}", {"include": "participant;details"}))
    except RuntimeError as e:
        print(f"  standings: {e}", flush=True)
    print("Catálogos e temporada salvos.", flush=True)

    # 2. Clubs and squads (players with position and detailed position).
    teams = api.get_all(f"/football/teams/seasons/{args.season}", {"include": "venue;coaches.coach"})
    save(root / "teams" / "teams.json", teams)
    for t in teams:
        body = api.get(f"/football/squads/seasons/{args.season}/teams/{t['id']}",
                       {"include": "player.position;player.detailedPosition;player.nationality;position;details"})
        save(root / "squads" / f"{t['id']}.json", body)
    print(f"{len(teams)} clubes e elencos salvos.", flush=True)

    # 3. Fixture index.
    fixtures = api.get_all("/football/fixtures", {"filters": f"fixtureSeasons:{args.season}"})
    fixtures.sort(key=lambda f: (f.get("starting_at") or "", f["id"]))
    save(root / "fixtures_index.json", fixtures)
    if args.limit:
        fixtures = fixtures[: args.limit]
    print(f"{len(fixtures)} jogos na temporada.", flush=True)

    # 4. One raw payload per fixture.
    done = skipped = 0
    for i, f in enumerate(fixtures, 1):
        fid = f["id"]
        core_path = root / "fixtures" / f"{fid}.json"
        extra_path = root / "fixtures_extra" / f"{fid}.json"
        cached = load(core_path)
        cached_final = cached and (cached.get("data") or {}).get("state_id") in FINISHED_STATES
        if cached_final and not args.refresh and (args.skip_extra or extra_path.exists()):
            skipped += 1
            continue
        if not cached_final or args.refresh:
            body = api.get(f"/football/fixtures/{fid}", {"include": FIXTURE_CORE})
            if "data" not in body:
                print(f"  jogo {fid}: sem 'data' ({body.get('message')})", flush=True)
                continue
            body["_fetched_at"] = datetime.now(timezone.utc).isoformat()
            save(core_path, body)
        if not args.skip_extra and (args.refresh or not extra_path.exists() or not cached_final):
            body = api.get(f"/football/fixtures/{fid}", {"include": FIXTURE_EXTRA})
            body["_fetched_at"] = datetime.now(timezone.utc).isoformat()
            save(extra_path, body)
        done += 1
        if i % 10 == 0:
            print(f"  {i}/{len(fixtures)} jogos ({api.calls} chamadas)", flush=True)

    manifest = {
        "league_id": args.league, "season_id": args.season,
        "started_at": started, "finished_at": datetime.now(timezone.utc).isoformat(),
        "fixtures_total": len(fixtures), "fixtures_fetched": done, "fixtures_skipped": skipped,
        "teams": len(teams), "api_calls": api.calls,
        "fixture_core_include": FIXTURE_CORE, "fixture_extra_include": None if args.skip_extra else FIXTURE_EXTRA,
    }
    save(root / "manifest.json", manifest)
    print(json.dumps(manifest, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
