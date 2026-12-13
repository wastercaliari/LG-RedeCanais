#!/usr/bin/env python3
"""Enriquece o catalogo com dados do TMDB: capa, descricao (pt-BR), generos e ano.
Nao toca no site RedeCanais: usa so a API do TMDB (chave no arquivo .env, fora do git).

Uso:
    python catalog/enrich_tmdb.py                  # processa todo o catalogo (retoma do cache)
    python catalog/enrich_tmdb.py --sample 60      # amostra aleatoria para avaliar a qualidade
    python catalog/enrich_tmdb.py --out coleta.jsonl   # onde gravar (padrao: catalog/cache/tmdb.jsonl)

Depois aplique ao catalogo:
    python catalog/apply_listing_data.py catalog/cache/tmdb.jsonl --write
"""
import http.client
import json
import os
import random
import re
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher

from jsonio import write_json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "catalog", "catalogo.json")
CACHE_DIR = os.path.join(ROOT, "catalog", "cache")
CACHE = os.path.join(CACHE_DIR, "tmdb_cache.json")

# ids de genero do TMDB (filmes e series) -> ids de genero do app
GENRE_MAP = {
    28: ["acao"], 12: ["aventura"], 16: ["animacao"], 35: ["comedia"], 80: ["crime"],
    99: ["documentario"], 18: ["drama"], 10751: ["familia"], 14: ["fantasia"], 36: ["historia"],
    27: ["terror"], 10402: ["musica"], 9648: ["misterio"], 10749: ["romance"],
    878: ["ficcao-cientifica"], 10770: ["cinema-tv"], 53: ["thriller"], 10752: ["guerra"],
    37: ["faroeste"],
    # series
    10759: ["acao", "aventura"], 10765: ["ficcao-cientifica", "fantasia"], 10768: ["guerra"],
    10762: ["familia"],
}


def load_env():
    env = {}
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.strip().split("=", 1)
                env[k] = v
    return env


ENV = load_env()
TOKEN = ENV.get("TMDB_READ_TOKEN") or os.environ.get("TMDB_READ_TOKEN")
KEY = ENV.get("TMDB_API_KEY") or os.environ.get("TMDB_API_KEY")
AUTH_FAILED = threading.Event()   # chave recusada: aborta a rodada em vez de gravar "sem correspondencia"


def tmdb(path, **params):
    if not TOKEN:
        params["api_key"] = KEY
    url = "https://api.themoviedb.org/3" + path + "?" + urllib.parse.urlencode(params)
    headers = {"accept": "application/json"}
    if TOKEN:
        headers["Authorization"] = "Bearer " + TOKEN
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=25) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(int(e.headers.get("Retry-After", "2")) + 1)
                continue
            if e.code in (500, 502, 503, 504):
                time.sleep(2 + attempt)
                continue
            if e.code in (401, 403):
                AUTH_FAILED.set()
            return None
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException, OSError, ValueError):
            time.sleep(2 + attempt)   # inclui leitura cortada (IncompleteRead) e JSON truncado
    return None


def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def clean_title(raw):
    t = re.sub(r"\s*-\s*(2160p|1080p|720p|480p|4k)\s*$", "", raw, flags=re.I)
    t = re.sub(r"\s*-\s*(19|20)\d\d\s*$", "", t)
    t = re.sub(r"\s*\((dublado|legendado|nacional|dual[^)]*)\)", "", t, flags=re.I)
    return t.strip() or raw


def title_year(raw):
    m = re.search(r"\b(19\d\d|20\d\d)\b", raw)
    return int(m.group(1)) if m else None


def result_year(r):
    d = r.get("release_date") or r.get("first_air_date") or ""
    return int(d[:4]) if d[:4].isdigit() else None


def best_match(query, year, results, kind):
    q = norm(query)
    best, best_score = None, 0
    for r in results[:10]:
        names = [r.get("title") or r.get("name") or "", r.get("original_title") or r.get("original_name") or ""]
        ratio = max(SequenceMatcher(None, q, norm(n)).ratio() for n in names if n) if any(names) else 0
        ry = result_year(r)
        if year and ry:
            if abs(ry - year) > 1:
                continue
            need = 0.80
        else:
            need = 0.92
        if ratio < need:
            continue
        if not r.get("poster_path") and not (r.get("overview") or "").strip():
            continue  # resultado vazio: nao serve
        score = ratio + min(r.get("popularity", 0), 200) / 2000.0
        if score > best_score:
            best, best_score = r, score
    return best


def lookup(item):
    raw = item["title"]
    query, year = clean_title(raw), title_year(raw)
    kind = "tv" if item.get("isSeries") else "movie"
    for use_year in ([True, False] if year else [False]):
        params = {"query": query, "language": "pt-BR", "include_adult": "false"}
        if use_year:
            params["first_air_date_year" if kind == "tv" else "year"] = year
        data = tmdb("/search/" + kind, **params)
        if data is None:
            return {"error": True}          # falha (rede/chave): nao e "sem resultado", nao deve ir para o cache
        if data.get("results"):
            m = best_match(query, year if use_year else None, data["results"], kind)
            if m:
                genres = []
                for gid in m.get("genre_ids", []):
                    for g in GENRE_MAP.get(gid, []):
                        if g not in genres:
                            genres.append(g)
                return {
                    "tmdb": m["id"], "kind": kind, "gids": m.get("genre_ids", []),
                    "origin": m.get("origin_country", []),
                    "poster": m.get("poster_path") or "",
                    "overview": (m.get("overview") or "").strip(),
                    "genres": genres,
                    "year": result_year(m) or year,
                }
    return {"tmdb": 0, "kind": kind}   # a busca respondeu e nao achou: este sim vai para o cache


def main():
    if not TOKEN and not KEY:
        sys.exit("Chave do TMDB nao encontrada (.env com TMDB_READ_TOKEN ou TMDB_API_KEY).")
    args = sys.argv[1:]
    sample = int(args[args.index("--sample") + 1]) if "--sample" in args else 0
    out_path = args[args.index("--out") + 1] if "--out" in args else os.path.join(CACHE_DIR, "tmdb.jsonl")
    os.makedirs(CACHE_DIR, exist_ok=True)

    items = json.load(open(CATALOG, encoding="utf-8"))["items"]
    cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) and not sample else {}
    def wanted(i):
        return "tv" if i.get("isSeries") else "movie"
    # refaz tambem quando o tipo mudou (ex.: item que era "filme" e agora e serie)
    todo = [i for i in items if i["id"] not in cache or cache[i["id"]].get("kind", "movie") != wanted(i)]
    if sample:
        random.seed(7)
        todo = random.sample(todo, sample)
    print(f"itens: {len(items)} | no cache: {len(items) - len(todo)} | a consultar: {len(todo)}", flush=True)

    lock = threading.Lock()
    done = [0]
    t0 = time.time()

    def work(item):
        res = lookup(item)
        with lock:
            if not res.get("error"):
                cache[item["id"]] = res
            done[0] += 1
            if not sample and done[0] % 500 == 0:
                write_json(CACHE, cache, separators=(",", ":"))
                rate = done[0] / (time.time() - t0)
                print(f"  {done[0]}/{len(todo)} ({rate:.1f}/s)", flush=True)
        return item, res

    with ThreadPoolExecutor(max_workers=10) as ex:
        results = list(ex.map(work, todo))
    if AUTH_FAILED.is_set():
        sys.exit("ERRO: o TMDB recusou a chave (401/403). Nada foi gravado no cache; confira o .env.")
    failed = sum(1 for _, r in results if r.get("error"))
    if failed:
        print(f"aviso: {failed} consultas falharam (rede) e NAO foram guardadas; rode de novo para tentar outra vez.")

    if sample:
        hit = [(i, r) for i, r in results if r.get("tmdb")]
        print(f"acertos: {len(hit)}/{len(results)}")
        for i, r in results[:25]:
            tag = f"-> ok {r['year']} {r['genres']}" if r.get("tmdb") else "-> SEM CORRESPONDENCIA"
            print(f"  {i['title'][:55]:55} {tag}")
        return

    write_json(CACHE, cache, separators=(",", ":"))
    with open(out_path, "w", encoding="utf-8") as f:
        for iid, r in cache.items():
            if not r.get("tmdb"):
                continue
            f.write(json.dumps({"t": "meta", "id": iid, "kind": r["kind"], "gids": r.get("gids", []),
                                "origin": r.get("origin", []), "tmdb": r["tmdb"],
                                "poster": ("/tmdb/t/p/w342" + r["poster"]) if r["poster"] else "",
                                "genres": r["genres"], "year": r["year"]}, ensure_ascii=False) + "\n")
            if r["overview"]:
                f.write(json.dumps({"t": "desc", "id": iid, "d": r["overview"]}, ensure_ascii=False) + "\n")
    ok = sum(1 for r in cache.values() if r.get("tmdb"))
    print(f"concluido: {ok}/{len(cache)} com correspondencia ({ok * 100 // max(len(cache), 1)}%) -> {out_path}")


if __name__ == "__main__":
    main()
