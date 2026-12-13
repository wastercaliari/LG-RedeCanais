#!/usr/bin/env python3
"""Junta ao catalogo os dados coletados pelo navegador (catalog/edge_crawler.js):
capas, data de inclusao ("added", segundos unix), generos e descricoes.

Uso:
    python catalog/apply_listing_data.py <coleta.jsonl>           # mostra o que mudaria
    python catalog/apply_listing_data.py <coleta.jsonl> --write   # grava catalog/catalogo.json (depois: build_pages.py)

Formato das linhas do .jsonl (uma por linha):
    {"t":"page","k":"filmes","p":3,"it":[["<id>","/tmdb/t/p/w342/x.jpg","2026-12-08T15:38:00+0000"], ...]}
    {"t":"desc","id":"<id>","d":"texto da descricao"}
    {"<id>": "/tmdb/t/p/w342/x.jpg", ...}            (formato antigo: so capas)
"""
import json
import os
import sys
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(ROOT, "catalog", "catalogo.json")

CATEGORY_KEYS = {"filmes", "series", "novelas", "animes", "desenhos", "doramas"}
GENRE_LABELS = {
    "acao": "Ação", "drama": "Drama", "comedia": "Comédia", "terror": "Terror",
    "documentario": "Documentário", "aventura": "Aventura", "crime": "Crime",
    "animacao": "Animação", "misterio": "Mistério", "familia": "Família",
    "thriller": "Thriller", "romance": "Romance", "ficcao-cientifica": "Ficção Científica",
    "faroeste": "Faroeste", "fantasia": "Fantasia", "musica": "Música",
    "guerra": "Guerra", "historia": "História", "cinema-tv": "Cinema TV",
}
BASE = "https://www.redecanais.bi"


LABELS = {"filmes": "Filmes", "series": "Séries", "novelas": "Novelas",
          "animes": "Animes", "desenhos": "Desenhos", "doramas": "Doramas"}


def classify(gids, origin):
    """Categoria de uma serie a partir dos dados do TMDB (o mapa do site nao informa categoria)."""
    gids, origin = set(gids or []), set(origin or [])
    if 16 in gids:
        return "animes" if "JP" in origin else "desenhos"
    if 10766 in gids:
        return "novelas"
    if origin & {"KR", "CN", "TW", "TH", "JP", "HK"}:
        return "doramas"
    return "series"


def norm_poster(src):
    if not src:
        return ""
    if src.startswith("/tmdb/"):
        return "https://image.tmdb.org" + src[5:]
    if src.startswith("http"):
        return src
    return BASE + src


def to_epoch(iso):
    try:
        return int(datetime.strptime(iso, "%Y-%m-%dT%H:%M:%S%z").timestamp())
    except (ValueError, TypeError):
        return 0


def read_collection(path):
    posters, added, genres, descs, metas = {}, {}, {}, {}, {}
    pages = 0
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            t = obj.get("t")
            if t == "page":
                pages += 1
                key = obj.get("k", "")
                for it in obj.get("it", []):
                    iid, poster, when = it[0], it[1], it[2]
                    if poster:
                        posters.setdefault(iid, poster)
                    ts = to_epoch(when)
                    if ts and ts > added.get(iid, 0):
                        added[iid] = ts
                    if key in GENRE_LABELS:
                        genres.setdefault(iid, set()).add(key)
            elif t == "meta":
                metas[obj["id"]] = obj
            elif t == "desc":
                if obj.get("d"):
                    descs[obj["id"]] = obj["d"]
            elif t is None:
                for k, v in obj.items():
                    if isinstance(v, str) and not k.startswith("__") and k != "probe":
                        posters.setdefault(k, v)
    return posters, added, genres, descs, pages, metas


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    posters, added, genres, descs, pages, metas = read_collection(sys.argv[1])
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    items = data["items"]

    n_poster = n_added = n_genre = n_class = 0
    for it in items:
        iid = it["id"]
        if not it.get("poster") and iid in posters:
            it["poster"] = norm_poster(posters[iid])
            n_poster += 1
        if iid in added and it.get("added") != added[iid]:
            it["added"] = added[iid]
            n_added += 1
        if iid in genres:
            it["genres"] = sorted(genres[iid])
            n_genre += 1
        m = metas.get(iid)
        if m:
            if not it.get("poster") and m.get("poster"):
                it["poster"] = norm_poster(m["poster"])
                n_poster += 1
            if m.get("genres"):
                it["genres"] = sorted(set(it.get("genres", [])) | set(m["genres"]))
                n_genre += 1
            if m.get("year"):
                it["year"] = m["year"]
            if it.get("catGuess") and m.get("kind") == "tv":
                it["category"] = classify(m.get("gids"), m.get("origin"))
                it["categoryLabel"] = LABELS[it["category"]]
                n_class += 1
            if m.get("tmdb"):
                it["tmdb"] = m["tmdb"]

    counts = {}
    for it in items:
        for g in it.get("genres", []):
            counts[g] = counts.get(g, 0) + 1
    data["genres"] = [
        {"id": g, "label": GENRE_LABELS[g], "count": counts[g]}
        for g in sorted(counts, key=lambda x: -counts[x])
    ]

    # categorias: recalcula contagens (itens ja reclassificados deixam de ser "chute")
    for it in items:
        if it.get("catGuess") and it["id"] in metas:
            it.pop("catGuess", None)
    cats = {}
    for it in items:
        cats[it["category"]] = cats.get(it["category"], 0) + 1
    data["categories"] = [{"id": c, "label": LABELS[c], "count": cats[c]} for c in LABELS if cats.get(c)]

    total = len(items)
    print(f"reclassificados pelo TMDB: {n_class} | " + ", ".join(f"{c['label']} {c['count']}" for c in data["categories"]))
    print(f"paginas lidas: {pages} | metadados TMDB: {len(metas)} | descricoes: {len(descs)}")
    print(f"capas novas: {n_poster} (total com capa: {sum(1 for i in items if i.get('poster'))}/{total})")
    print(f"datas: {n_added} atualizadas (total com data: {sum(1 for i in items if i.get('added'))}/{total})")
    print(f"generos: {n_genre} itens | " + ", ".join(f"{g['label']} {g['count']}" for g in data["genres"][:8]))

    n_desc = 0
    for it in items:
        if it["id"] in descs and it.get("description") != descs[it["id"]]:
            it["description"] = descs[it["id"]]
            n_desc += 1
    print(f"descricoes aplicadas: {n_desc} (total com descricao: {sum(1 for i in items if i.get('description'))}/{total})")

    if "--write" not in sys.argv:
        print("(simulacao; use --write para gravar)")
        return

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("catalogo.json atualizado. Agora rode: python catalog/build_pages.py")


if __name__ == "__main__":
    main()
