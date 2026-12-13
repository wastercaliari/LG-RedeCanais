#!/usr/bin/env python3
"""Aplica ao catalogo o que o enrich_tmdb.py coletou: capa, generos, ano, id do TMDB, descricao, e
classifica as series novas (anime, desenho, novela, dorama), ja que o mapa do site nao informa categoria.

Uso:
    python catalog/apply_listing_data.py catalog/cache/tmdb.jsonl           # mostra o que mudaria
    python catalog/apply_listing_data.py catalog/cache/tmdb.jsonl --write   # grava catalog/catalogo.json (depois: build_pages.py)

Linhas do .jsonl:
    {"t":"meta","id":"<id>","kind":"movie|tv","tmdb":123,"poster":"/tmdb/t/p/w342/x.jpg","genres":["acao"],"year":2024,"gids":[...],"origin":["JP"]}
    {"t":"desc","id":"<id>","d":"texto da descricao"}
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(ROOT, "catalog", "catalogo.json")

GENRE_LABELS = {
    "acao": "Ação", "drama": "Drama", "comedia": "Comédia", "terror": "Terror",
    "documentario": "Documentário", "aventura": "Aventura", "crime": "Crime",
    "animacao": "Animação", "misterio": "Mistério", "familia": "Família",
    "thriller": "Thriller", "romance": "Romance", "ficcao-cientifica": "Ficção Científica",
    "faroeste": "Faroeste", "fantasia": "Fantasia", "musica": "Música",
    "guerra": "Guerra", "historia": "História", "cinema-tv": "Cinema TV",
}
LABELS = {"filmes": "Filmes", "series": "Séries", "novelas": "Novelas",
          "animes": "Animes", "desenhos": "Desenhos", "doramas": "Doramas"}


def classify(gids, origin):
    """Categoria de uma serie a partir dos dados do TMDB."""
    gids, origin = set(gids or []), set(origin or [])
    if 16 in gids:
        return "animes" if "JP" in origin else "desenhos"
    if 10766 in gids:
        return "novelas"
    if origin & {"KR", "CN", "TW", "TH", "JP", "HK"}:
        return "doramas"
    return "series"


def norm_poster(src):
    if src.startswith("/tmdb/"):
        return "https://image.tmdb.org" + src[5:]
    return src


def read_collection(path):
    metas, descs = {}, {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            if obj.get("t") == "meta":
                metas[obj["id"]] = obj
            elif obj.get("t") == "desc" and obj.get("d"):
                descs[obj["id"]] = obj["d"]
    return metas, descs


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    metas, descs = read_collection(sys.argv[1])
    data = json.load(open(JSON_PATH, encoding="utf-8"))
    items = data["items"]

    n_poster = n_genre = n_class = n_desc = 0
    for it in items:
        m = metas.get(it["id"])
        if m:
            if not it.get("poster") and m.get("poster"):
                it["poster"] = norm_poster(m["poster"])
                n_poster += 1
            if m.get("genres"):
                it["genres"] = sorted(set(it.get("genres", [])) | set(m["genres"]))
                n_genre += 1
            if m.get("year"):
                it["year"] = m["year"]
            if m.get("tmdb"):
                it["tmdb"] = m["tmdb"]
            if it.get("catGuess"):
                if m.get("kind") == "tv":
                    it["category"] = classify(m.get("gids"), m.get("origin"))
                    it["categoryLabel"] = LABELS[it["category"]]
                    n_class += 1
                it.pop("catGuess", None)
        d = descs.get(it["id"])
        if d and it.get("description") != d:
            it["description"] = d
            n_desc += 1

    counts = {}
    for it in items:
        for g in it.get("genres", []):
            counts[g] = counts.get(g, 0) + 1
    data["genres"] = [{"id": g, "label": GENRE_LABELS[g], "count": counts[g]} for g in sorted(counts, key=lambda x: -counts[x])]
    cats = {}
    for it in items:
        cats[it["category"]] = cats.get(it["category"], 0) + 1
    data["categories"] = [{"id": c, "label": LABELS[c], "count": cats[c]} for c in LABELS if cats.get(c)]

    total = len(items)
    print("categorias:", ", ".join(f"{c['label']} {c['count']}" for c in data["categories"]), f"| reclassificados: {n_class}")
    print(f"metadados TMDB: {len(metas)} | capas novas: {n_poster} (com capa: {sum(1 for i in items if i.get('poster'))}/{total})")
    print(f"generos: {n_genre} itens | " + ", ".join(f"{g['label']} {g['count']}" for g in data["genres"][:8]))
    print(f"descricoes novas: {n_desc} (com descricao: {sum(1 for i in items if i.get('description'))}/{total})")

    if "--write" not in sys.argv:
        print("(simulacao; use --write para gravar)")
        return
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("catalogo.json atualizado. Agora rode: python catalog/build_pages.py")


if __name__ == "__main__":
    main()
