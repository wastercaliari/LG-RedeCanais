#!/usr/bin/env python3
"""Baixa do TMDB o que esta em alta na semana (filmes e series) e guarda a ordem em catalog/cache/trending.json.
build_pages.py usa essa ordem para escolher o "Em destaque": o primeiro titulo em alta que existe no catalogo.
Se nao houver chave do TMDB ou a rede falhar, o arquivo anterior e mantido e o destaque cai no titulo mais novo do site.

Uso:  python catalog/fetch_trending.py
"""
import json
import os

from enrich_tmdb import CACHE_DIR, KEY, TOKEN, tmdb
from jsonio import write_json

OUT = os.path.join(CACHE_DIR, "trending.json")
PAGES = 5   # 20 por pagina: os 100 mais em alta


def ranking(results):
    """[["movie"|"tv", id, imagem larga], ...] na ordem do TMDB, sem pessoas nem repetidos."""
    out, seen = [], set()
    for r in results:
        pair = (r.get("media_type"), r.get("id"))
        if pair[0] in ("movie", "tv") and pair[1] and pair not in seen:
            seen.add(pair)
            out.append([pair[0], pair[1], r.get("backdrop_path") or ""])
    return out


def main():
    if not TOKEN and not KEY:
        print("aviso: sem chave do TMDB; o destaque usa o titulo mais novo do site.")
        return
    results = []
    for page in range(1, PAGES + 1):
        data = tmdb("/trending/all/week", language="pt-BR", page=page)
        if not data:
            break
        results.extend(data.get("results", []))
    rank = ranking(results)
    if len(rank) < 20:
        print(f"aviso: so {len(rank)} titulos em alta; mantendo o arquivo anterior.")
        return
    os.makedirs(CACHE_DIR, exist_ok=True)
    write_json(OUT, rank)
    print(f"em alta no TMDB: {len(rank)} titulos -> {OUT}")


if __name__ == "__main__":
    main()
