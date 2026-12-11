#!/usr/bin/env python3
"""
Golaco FG - checa o que o plano da Sportmonks libera para o status dos jogadores no mercado
(provavel titular, reserva, machucado, suspenso).

Testa cada include separadamente num jogo do Brasileirao (liga 648) e o "sidelined" atual de um
clube. Nao grava nada; imprime um resumo e, com --out, salva as respostas para conferencia.

    $env:SPORTMONKS_API_TOKEN = "<chave>"     # so na sessao, nunca em arquivo
    python tools/sportmonks_availability_check.py
    python tools/sportmonks_availability_check.py --fixture 19431234 --out availability.json

Sem --fixture, usa o proximo jogo da liga (ou o ultimo encerrado, se nao houver proximo).
Biblioteca padrao apenas (Python 3.9+). O token vai no header Authorization.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta

BASE = "https://api.sportmonks.com/v3"
LEAGUE = 648

PROBES = [
    ("lineups (oficial, 11/12)", "lineups"),
    ("sidelined (machucados/suspensos)", "sidelined.sideline;sidelined.type"),
    ("predictedLineups (automatico)", "predictedLineups"),
    ("expectedLineups (add-on premium)", "expectedLineups"),
    ("metadata (lineup_confirmed)", "metadata"),
]


def get(path: str, params: dict | None = None) -> tuple[int, dict]:
    token = os.environ.get("SPORTMONKS_API_TOKEN")
    if not token:
        sys.exit("Defina SPORTMONKS_API_TOKEN na sessao.")
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"Authorization": token, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.status, json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8"))
        except Exception:  # noqa: BLE001
            body = {}
        return e.code, body


def pick_fixture() -> int:
    today = date.today()
    status, body = get(
        f"/football/fixtures/between/{today}/{today + timedelta(days=60)}",
        {"filters": f"fixtureLeagues:{LEAGUE}", "per_page": 5},
    )
    data = body.get("data") or []
    if data:
        print(f"Proximo jogo: {data[0]['id']} {data[0].get('name')} {data[0].get('starting_at')}")
        return data[0]["id"]
    status, body = get(
        f"/football/fixtures/between/{today - timedelta(days=30)}/{today}",
        {"filters": f"fixtureLeagues:{LEAGUE}", "per_page": 50},
    )
    data = body.get("data") or []
    if not data:
        sys.exit(f"Nenhum jogo da liga {LEAGUE} encontrado ({status}): {body.get('message')}")
    last = data[-1]
    print(f"Sem jogo futuro. Usando o ultimo: {last['id']} {last.get('name')} {last.get('starting_at')}")
    return last["id"]


def summarize(include: str, data: dict) -> str:
    key = include.split(".")[0].split(";")[0]
    value = data.get(key)
    if value is None:
        return "campo ausente"
    if isinstance(value, list):
        types: dict = {}
        for item in value:
            if isinstance(item, dict):
                t = item.get("type_id")
                types[t] = types.get(t, 0) + 1
        return f"{len(value)} itens, type_id: {types}"
    return json.dumps(value)[:200]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixture", type=int)
    ap.add_argument("--out")
    args = ap.parse_args()

    fixture_id = args.fixture or pick_fixture()
    saved: dict = {"fixture_id": fixture_id, "probes": {}}
    print(f"\nJogo {fixture_id}:")
    for label, include in PROBES:
        status, body = get(f"/football/fixtures/{fixture_id}", {"include": include})
        if "data" not in body:
            result = f"RECUSADO ({status}): {body.get('message')}"
        else:
            result = "OK, " + summarize(include, body["data"])
        print(f"  - {label}: {result}")
        saved["probes"][include] = {"status": status, "body": body}

    # Sidelined atual do mandante (vale fora da semana de jogo).
    status, body = get(f"/football/fixtures/{fixture_id}", {"include": "participants"})
    teams = [p["id"] for p in (body.get("data") or {}).get("participants", [])]
    for team in teams[:1]:
        status, body = get(f"/football/teams/{team}", {"include": "sidelined.sideline;sidelined.type"})
        rows = (body.get("data") or {}).get("sidelined")
        if "data" not in body:
            print(f"  - sidelined do clube {team}: RECUSADO ({status}): {body.get('message')}")
        else:
            open_rows = [r for r in rows or [] if not (r.get("sideline") or {}).get("completed")]
            print(f"  - sidelined do clube {team}: {len(rows or [])} registros, {len(open_rows)} em aberto")
            for r in open_rows[:5]:
                s = r.get("sideline") or {}
                print(f"      jogador {r.get('player_id')}: {s.get('category')} / {(r.get('type') or {}).get('name')} "
                      f"de {s.get('start_date')} ate {s.get('end_date')}")
        saved["probes"][f"team:{team}"] = {"status": status, "body": body}

    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            json.dump(saved, fh, ensure_ascii=False, indent=1)
        print(f"\nRespostas salvas em {args.out}")


if __name__ == "__main__":
    main()
