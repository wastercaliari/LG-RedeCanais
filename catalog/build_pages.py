#!/usr/bin/env python3
"""Gera as paginas de dados que o app carrega sob demanda (nada de catalogo inteiro de uma vez).

Entrada : catalog/catalogo.json (fonte completa; NAO vai para a TV)
Saida   : site/   (publicado no GitHub Pages; nao vai dentro do app)
    index.js              indice pequeno: categorias, generos, contagens, destaques
    l/<cat>/<n>.js        listas por categoria, 72 titulos por arquivo, ja ordenadas (mais novo primeiro)
    l/<cat>/<genero>/<n>.js   idem, filtradas por genero
    d/<xx>.js             detalhes [link, descricao, episodios, id TMDB], agrupados pelos 2 primeiros caracteres do id
    s/<xx>.js             indice de busca por prefixo de palavra (2 primeiras letras)

Registro de titulo (array):  [id, titulo, capa, ano, adicionado, audio, qualidade, serie, categoria]
  capa = caminho apos https://image.tmdb.org/t/p/w342 (ou URL completa); adicionado = segundos unix (0 = sem data)
Os .js sao "JSONP" (window.__L / __D / __S) para funcionarem em file://, na TV e em qualquer hospedagem.
"""
import json
import os
import re
import shutil
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "catalog", "catalogo.json")
OUT = os.path.join(ROOT, "site")

FILE_SIZE = 72
TMDB_PREFIX = "https://image.tmdb.org/t/p/w342"
BASE = "https://www.redecanais.bi"
STOP = {"de", "do", "da", "dos", "das", "o", "a", "os", "as", "e", "em", "um", "uma", "no", "na",
        "para", "com", "the", "of", "and", "to", "in", "on"}


def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def clean_title(raw):
    t = re.sub(r"\s*-\s*(2160p|1080p|720p|480p|4k)\s*$", "", raw, flags=re.I)
    t = re.sub(r"\s*-\s*(19|20)\d\d\s*$", "", t)
    t = re.sub(r"\s*\((dublado|legendado|nacional|dual[^)]*)\)", "", t, flags=re.I)
    return t.strip() or raw


def audio_of(raw):
    for word, code in (("dublado", "DUB"), ("legendado", "LEG"), ("nacional", "NAC")):
        if re.search(r"\(" + word + r"\)", raw, re.I):
            return code
    return ""


def quality_of(raw):
    if re.search(r"2160p|\b4k\b", raw, re.I):
        return "4K"
    if re.search(r"1080p", raw, re.I):
        return "FHD"
    if re.search(r"720p", raw, re.I):
        return "HD"
    return ""


def rel(url):
    return url[len(BASE):] if url.startswith(BASE) else url


def jsw(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def dump(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


def main():
    data = json.load(open(SRC, encoding="utf-8"))
    items = data["items"]
    cat_labels = {c["id"]: c["label"] for c in data["categories"]}
    genre_labels = {g["id"]: g["label"] for g in data.get("genres", [])}

    for i, it in enumerate(items):
        it["_n"] = i
    # 1o: data real de inclusao no site (mais nova primeiro); 2o: ano de lancamento; 3o: ordem original
    def key(it):
        added = it.get("added") or 0
        year = it.get("year") or 0
        if not year:
            m = re.search(r"\b(19\d\d|20\d\d)\b", it["title"])
            year = int(m.group(1)) if m else 0
        it["_year"] = year
        return (0 if added else 1, -added, -year, it["_n"])
    items.sort(key=key)

    def record(it):
        poster = it.get("poster") or ""
        if poster.startswith(TMDB_PREFIX):
            poster = poster[len(TMDB_PREFIX):]
        raw = it["title"]
        return [it["id"], clean_title(raw), poster, it["_year"], it.get("added") or 0,
                audio_of(raw), quality_of(raw), 1 if it.get("isSeries") else 0, it["category"]]

    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(OUT)
    open(os.path.join(OUT, ".nojekyll"), "w").close()   # GitHub Pages: servir os arquivos como estao
    recs = {it["id"]: record(it) for it in items}

    # ---------- listas por categoria e por categoria+genero
    files = 0

    def write_list(key_path, rows):
        nonlocal files
        for n in range(0, max(1, (len(rows) + FILE_SIZE - 1) // FILE_SIZE)):
            chunk = rows[n * FILE_SIZE:(n + 1) * FILE_SIZE]
            jsw(os.path.join(OUT, "l", key_path, f"{n}.js"),
                f'window.__L("{key_path}/{n}",{dump(chunk)});\n')
            files += 1

    counts = {}
    categories = []
    for cat in [c["id"] for c in data["categories"]]:
        in_cat = [it for it in items if it["category"] == cat]
        categories.append({"id": cat, "label": cat_labels[cat], "count": len(in_cat)})
        write_list(cat, [recs[it["id"]] for it in in_cat])
        counts[cat] = {}
        by_genre = {}
        for it in in_cat:
            for g in it.get("genres", []):
                by_genre.setdefault(g, []).append(recs[it["id"]])
        for g, rows in by_genre.items():
            counts[cat][g] = len(rows)
            write_list(f"{cat}/{g}", rows)

    # ---------- detalhes (link, descricao, episodios)
    det = {}
    for it in items:
        eps = [[e["label"], rel(e["pageUrl"]), e.get("streamUrl", "")] for e in it.get("episodes", [])]
        det.setdefault(it["id"][:2], {})[it["id"]] = [rel(it["pageUrl"]), it.get("description", ""), eps, it.get("tmdb", 0)]
    for pre, body in det.items():
        jsw(os.path.join(OUT, "d", pre + ".js"), f"Object.assign(window.DET=window.DET||{{}},{dump(body)});\n")

    # ---------- busca por prefixo de palavra
    shards = {}
    for it in items:
        seen = set()
        for tok in norm(clean_title(it["title"])).split():
            if len(tok) >= 2 and tok not in STOP and tok[:2] not in seen:
                seen.add(tok[:2])
                shards.setdefault(tok[:2], []).append(recs[it["id"]])
    for pre, rows in shards.items():
        jsw(os.path.join(OUT, "s", pre + ".js"), f'window.__S("{pre}",{dump(rows)});\n')

    # ---------- indice + destaques
    postered = [it for it in items if it.get("poster")]
    films = [it for it in postered if it["category"] == "filmes"]
    main_item = films[0] if films else (postered[0] if postered else None)
    pool = [it for it in postered[:400] if it is not main_item]
    side = [recs[it["id"]] for it in pool[::max(1, len(pool) // 12)][:12]]
    index = {
        "v": 1, "build": int(__import__("time").time()), "updatedAt": data.get("updatedAt", ""), "total": len(items),
        "pageFile": FILE_SIZE, "show": 18,
        "categories": categories,
        "genres": [{"id": g["id"], "label": g["label"]} for g in data.get("genres", [])],
        "counts": counts,
        "s": sorted(shards),   # prefixos de busca que existem (sem arquivo = sem resultado, nao falha de rede)
        "hero": {"main": recs[main_item["id"]] if main_item else None, "side": side},
    }
    jsw(os.path.join(OUT, "index.js"), f"window.CATALOG_INDEX={dump(index)};\n")

    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
    print(f"{len(items)} titulos | listas: {files} arquivos | detalhes: {len(det)} | busca: {len(shards)} | "
          f"total {size / 1024 / 1024:.1f} MB")
    big = max(((os.path.getsize(os.path.join(d, f)), os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs))
    print(f"maior arquivo: {big[0] // 1024} KB ({os.path.relpath(big[1], OUT)})")


if __name__ == "__main__":
    main()
