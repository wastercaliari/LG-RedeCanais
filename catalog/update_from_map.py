#!/usr/bin/env python3
"""Atualiza o catalogo usando SO os dois mapas do site (nenhuma pagina de listagem):
  /mapafilmes.html  -> ~23 mil filmes e algumas series  (titulo + link)
  /mapa.html        -> ~4,4 mil series, animes, desenhos, novelas e doramas (titulo + link)

Os mapas sao lidos do navegador (aba ja aberta no Edge) e enviados ao PC como linhas JSON:
    {"t":"mapafilmes","script":"<texto do <script> com Promise.resolve([...])>"}
    {"t":"mapa","entries":[["Titulo","/slug_id.html"], ...]}
(veja catalog/edge_map_export.js). Aqui eles sao comparados com o catalogo atual:
  - titulos que ja existem sao mantidos com tudo o que ja foi coletado (capa, genero, descricao...);
  - titulos novos entram; com --stamp-new recebem a data de hoje em "added" (para ordenar por novidade);
  - o mapa nao informa a categoria das series: itens novos de /mapa.html entram como "series"
    (catGuess) e sao reclassificados depois pelo TMDB (animes, desenhos, novelas, doramas).

Uso:  python catalog/update_from_map.py <coleta.jsonl> [--stamp-new] [--prune] [--write]
"""
import html as html_lib
import json
import os
import re
import sys
import time

from jsonio import write_json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, "catalog", "catalogo.json")
BASE = "https://www.redecanais.bi"
LABELS = {"filmes": "Filmes", "series": "Séries", "novelas": "Novelas",
          "animes": "Animes", "desenhos": "Desenhos", "doramas": "Doramas"}


def page_url(href):
    return href if href.startswith("http") else BASE + href


def item_id(href):
    m = re.search(r"_([0-9a-f]{8,10})\.html", href)
    return m.group(1) if m else None


def parse_mapafilmes(script):
    m = re.search(r"Promise\.resolve\((\[\{.*?\}\])\)", script, re.S)
    if not m:
        return []
    link_re = re.compile(r'^(.*?)\s*-\s*<a\s+href=["\']([^"\']+_([\da-f]+)\.html)["\']', re.I)
    out = []
    for chunk in json.loads(m.group(1)):
        for line in chunk.get("texto", "").splitlines():
            lm = link_re.search(line.strip())
            if lm and lm.group(1).strip():
                out.append((html_lib.unescape(lm.group(1)).strip(), lm.group(2).strip(), lm.group(3)))
    return out


def read_maps(path):
    films, series = [], []
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if o.get("t") == "mapafilmes":
            films = parse_mapafilmes(o["script"])      # vale a ultima linha enviada
        elif o.get("t") == "mapa":
            series = [(html_lib.unescape(t).strip(), h, item_id(h)) for t, h in o["entries"] if item_id(h) and t.strip()]
    return films, series


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    films, series = read_maps(sys.argv[1])
    stamp = "--stamp-new" in sys.argv
    prune = "--prune" in sys.argv
    print(f"mapa de filmes: {len(films)} entradas | mapa completo: {len(series)} entradas")
    if not films and not series:
        sys.exit("ERRO: nenhum mapa encontrado no arquivo. Catalogo NAO foi alterado.")

    data = json.load(open(CATALOG, encoding="utf-8"))
    items = data["items"]
    new_films, new_series, fixed, seen = merge(items, films, series, stamp)
    print(f"reclassificados de Filmes para Series (vem do mapa completo): {fixed}")

    limit = int(os.environ.get("MAX_NEW", "0"))   # na nuvem: um envio com muitos titulos novos e suspeito
    if limit and new_films + new_series > limit:
        sys.exit(f"ERRO: {new_films + new_series} titulos novos (limite {limit}). Nada foi alterado.")

    missing = [i for i in items if i["id"] not in seen]
    print(f"novos: {new_films} filmes/series do mapa de filmes + {new_series} do mapa completo")
    print(f"no catalogo mas fora dos mapas: {len(missing)}" + (" (serao removidos: --prune)" if prune else " (mantidos)"))
    if prune and missing and len(seen) < 0.9 * len(items):
        sys.exit(f"ERRO: o mapa tem {len(seen)} titulos e o catalogo {len(items)}. Exportacao incompleta? --prune cancelado, nada foi alterado.")
    if prune and missing:
        keep = seen
        data["items"] = items = [i for i in items if i["id"] in keep]

    counts = {}
    for i in items:
        counts[i["category"]] = counts.get(i["category"], 0) + 1
    data["categories"] = [{"id": c, "label": LABELS[c], "count": counts[c]} for c in LABELS if counts.get(c)]
    print("categorias:", ", ".join(f"{c['label']} {c['count']}" for c in data["categories"]), "| total", len(items))

    if "--write" not in sys.argv:
        print("(simulacao; use --write para gravar)")
        return
    data["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
    write_json(CATALOG, data, ensure_ascii=False, separators=(",", ":"))
    print("catalogo.json atualizado. Proximo: enrich_tmdb.py, apply_listing_data.py, build_pages.py")


def merge(items, films, series, stamp=False, now=None):
    """Inclui no catalogo (lista `items`, alterada no lugar) o que os mapas trazem de novo e corrige o que o mapa
    completo diz ser serie. Devolve (novos do mapa de filmes, novos do mapa completo, reclassificados, ids vistos)."""
    known = {i["id"]: i for i in items}
    now = now or int(time.time())
    new_films = new_series = 0
    seen = set()

    for title, href, iid in films:
        seen.add(iid)
        if iid in known:
            continue
        is_series = "lista-de-episodios" in href.lower()
        known[iid] = it = {
            "id": iid, "title": title, "category": "series" if is_series else "filmes",
            "categoryLabel": "Séries" if is_series else "Filmes", "poster": "",
            "pageUrl": page_url(href), "isSeries": is_series, "episodes": [],
        }
        if is_series:
            it["catGuess"] = True
        if stamp:
            it["added"] = now
        items.append(it)
        new_films += 1

    for title, href, iid in series:
        seen.add(iid)
        if iid in known:
            continue
        known[iid] = it = {
            "id": iid, "title": title, "category": "series", "categoryLabel": "Séries", "poster": "",
            "pageUrl": page_url(href), "isSeries": True, "episodes": [], "catGuess": True,
        }
        if stamp:
            it["added"] = now
        items.append(it)
        new_series += 1

    # O mapa completo (/mapa.html) lista as series/animes/desenhos/novelas/doramas. O mapa de filmes mistura tudo,
    # entao qualquer item do mapa completo que esteja como "filme" na verdade e serie (isso invalida o que veio do TMDB).
    series_ids = {iid for _, _, iid in series}
    fixed = 0
    for it in items:
        if it["id"] in series_ids and (it["category"] == "filmes" or not it.get("isSeries")):
            it["category"], it["categoryLabel"], it["isSeries"], it["catGuess"] = "series", "Séries", True, True
            for k in ("poster", "genres", "year", "description", "tmdb"):   # tudo o que veio do TMDB como filme
                it.pop(k, None)
            it["poster"] = ""
            fixed += 1
    return new_films, new_series, fixed, seen


if __name__ == "__main__":
    main()
