#!/usr/bin/env python3
"""Atualiza meu-webos-home/app/data/catalogo.json com categorias paginadas + mapa completo (23k+ titulos)."""
import html as html_lib
import json
import os
import re
import sys
from datetime import datetime, timezone

BASE_URL = os.environ.get("REDECANAIS_URL", "https://www.redecanais.bi").rstrip("/")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "catalog", "catalogo.json")

WEBRIDGE_SCRIPTS = r"D:\IA Projects\Antigravity Projects\Webridge\skills\webridge\scripts"
if os.path.isdir(WEBRIDGE_SCRIPTS) and WEBRIDGE_SCRIPTS not in sys.path:
    sys.path.insert(0, WEBRIDGE_SCRIPTS)


def create_session():
    try:
        from webridge_http import Session
        return Session(BASE_URL, impersonate="auto")
    except ImportError:
        from curl_cffi import requests as c_req
        sess = c_req.Session(impersonate="chrome")

        class _Wrap:
            def get(self, path):
                url = path if path.startswith("http") else f"{BASE_URL}{path}"
                return sess.get(url, timeout=20)

        return _Wrap()


CATEGORIES = [
    ("filmes", "Filmes", "/browse-filmes-videos-{page}-date.html", False),
    ("series", "Séries", "/browse-series-videos-{page}-date.html", True),
    ("novelas", "Novelas", "/browse-novelas-videos-{page}-date.html", True),
    ("animes", "Animes", "/browse-animes-videos-{page}-date.html", True),
    ("desenhos", "Desenhos", "/browse-desenhos-videos-{page}-date.html", True),
    ("doramas", "Doramas", "/browse-doramas-videos-{page}-date.html", True),
]


def normalize_poster(src):
    if not src:
        return ""
    if src.startswith("/tmdb/"):
        return "https://image.tmdb.org" + src[5:]
    if src.startswith("http"):
        return src
    return f"{BASE_URL}{src}"


def parse_cards(page_html, cat_id, cat_name, default_series, seen_ids):
    items = []
    pattern = re.compile(
        r'<a[^>]+href=["\']([^"\']+_([\da-f]+)\.html)["\'][^>]*title=["\']([^"\']+)["\'][^>]*>\s*'
        r'<img[^>]+(?:data-echo|src)=["\']([^"\']+)["\']',
        re.I | re.S,
    )
    for href, vid, title, img in pattern.findall(page_html):
        if vid in seen_ids or "lista-de-episodios" in title.lower():
            continue
        seen_ids.add(vid)
        clean_title = html_lib.unescape(title).strip()
        is_series = default_series or ("lista-de-episodios" in href.lower())
        items.append({
            "id": vid,
            "title": clean_title,
            "category": cat_id,
            "categoryLabel": cat_name,
            "poster": normalize_poster(img),
            "pageUrl": href if href.startswith("http") else f"{BASE_URL}{href}",
            "isSeries": is_series,
            "episodes": [],
        })
    return items


def parse_episodes(series_html):
    episodes = []
    seen = set()
    pattern = re.compile(
        r'<a[^>]+href=["\']([^"\']*(?:temporada|episodio|capitulo)[^"\']*_([\da-f]+)\.html)["\'][^>]*>(.*?)</a>',
        re.I | re.S,
    )
    for href, vid, _ in pattern.findall(series_html):
        if vid in seen:
            continue
        seen.add(vid)
        m_ep = re.search(r'(\d+)a-temporada-episodio-(\d+)', href, re.I)
        if m_ep:
            season = int(m_ep.group(1))
            ep_num = int(m_ep.group(2))
            ep_label = f"T{season:02d} • E{ep_num:02d}"
        else:
            m_num = re.search(r'(?:episodio|capitulo)-(\d+)', href, re.I)
            season = 1
            ep_num = int(m_num.group(1)) if m_num else len(episodes) + 1
            ep_label = f"Ep. {ep_num:02d}"
        episodes.append({
            "id": vid,
            "season": season,
            "episode": ep_num,
            "label": ep_label,
            "pageUrl": href if href.startswith("http") else f"{BASE_URL}{href}",
            "streamUrl": "",
        })
    episodes.sort(key=lambda e: (e["season"], e["episode"]))
    return episodes


def parse_mapafilmes(map_html, seen_ids):
    """Extrai os ~23k titulos completos do /mapafilmes.html sem precisar de milhares de requests."""
    m = re.search(r'Promise\.resolve\((\[\{.*?\}\])\)', map_html, re.S)
    if not m:
        return []
    chunks = json.loads(m.group(1))
    extra_items = []
    link_re = re.compile(r'^(.*?)\s*-\s*<a\s+href=["\']([^"\']+_([\da-f]+)\.html)["\']', re.I)
    for chunk in chunks:
        for line in chunk.get("texto", "").splitlines():
            lm = link_re.search(line.strip())
            if not lm:
                continue
            title = html_lib.unescape(lm.group(1)).strip()
            href = lm.group(2).strip()
            vid = lm.group(3).strip()
            if vid in seen_ids or not title:
                continue
            seen_ids.add(vid)
            is_series = "lista-de-episodios" in href.lower()
            cat_id = "series" if is_series else "filmes"
            cat_name = "Séries" if is_series else "Filmes"
            extra_items.append({
                "id": vid,
                "title": title,
                "category": cat_id,
                "categoryLabel": cat_name,
                "poster": "",
                "pageUrl": href if href.startswith("http") else f"{BASE_URL}{href}",
                "isSeries": is_series,
                "episodes": [],
            })
    return extra_items


def main():
    pages_per_cat = int(os.environ.get("PAGES_PER_CAT", "5"))
    series_detail_limit = int(os.environ.get("SERIES_DETAIL_LIMIT", "5"))
    include_full_map = os.environ.get("INCLUDE_FULL_MAP", "1") == "1"

    s = create_session()
    s.get("/")

    all_items = []
    seen_ids = set()
    cat_counts = {}

    for cat_id, cat_name, template, is_series_cat in CATEGORIES:
        cat_items = []
        for page in range(1, pages_per_cat + 1):
            path = template.format(page=page)
            r = s.get(path)
            code = getattr(r, "status", getattr(r, "status_code", 0))
            if code != 200:
                print(f"  Aviso: status inesperado ({code}) em {cat_name} p.{page}")
                break
            found = parse_cards(r.text, cat_id, cat_name, is_series_cat, seen_ids)
            if not found:
                break
            cat_items.extend(found)
        print(f"Categoria {cat_name}: {len(cat_items)} itens com capa ({pages_per_cat} pags).")

        if is_series_cat:
            fetched = 0
            for item in cat_items:
                if fetched >= series_detail_limit:
                    break
                if "lista-de-episodios" not in item["pageUrl"]:
                    continue
                r_ep = s.get(item["pageUrl"])
                if getattr(r_ep, "status", getattr(r_ep, "status_code", 0)) == 200:
                    item["episodes"] = parse_episodes(r_ep.text)
                    fetched += 1

        cat_counts[cat_id] = [cat_name, len(cat_items)]
        all_items.extend(cat_items)

    if include_full_map:
        print("Baixando mapa completo (/mapafilmes.html)...")
        r_map = s.get("/mapafilmes.html")
        if getattr(r_map, "status", getattr(r_map, "status_code", 0)) == 200:
            extra = parse_mapafilmes(r_map.text, seen_ids)
            for it in extra:
                cat_counts[it["category"]][1] += 1
            all_items.extend(extra)
            print(f"Mapa completo adicionado: +{len(extra)} titulos.")

    categories_meta = [
        {"id": cid, "label": label, "count": count}
        for cid, (label, count) in cat_counts.items()
    ]

    payload = {
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "source": BASE_URL,
        "categories": categories_meta,
        "genres": previous_genres,
        "items": all_items,
    }
    # Preserva dados ja conhecidos (o mapa completo traz so titulo/link; o resto vem do TMDB e da coleta no navegador).
    keep = ("poster", "added", "genres", "year", "description")
    previous_genres = []
    try:
        with open(OUT_PATH, encoding="utf-8") as f:
            old = json.load(f)
        previous_genres = old.get("genres", [])
        known = {i["id"]: i for i in old.get("items", [])}
        for it in all_items:
            prev = known.get(it["id"])
            if prev:
                for k in keep:
                    if prev.get(k) and not it.get(k):
                        it[k] = prev[k]
    except (OSError, ValueError):
        pass

    # Protecao: nunca sobrescrever um catalogo bom por um vazio/muito menor (site bloqueou, mudou o layout etc.)
    previous = 0
    try:
        with open(OUT_PATH, encoding="utf-8") as f:
            previous = len(json.load(f).get("items", []))
    except (OSError, ValueError):
        pass
    if not all_items or (previous and len(all_items) < previous * 0.5):
        sys.exit(f"ERRO: coletados {len(all_items)} itens (catalogo atual tem {previous}). Catalogo NAO foi alterado.")

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Catalogo salvo: {len(all_items)} itens no total.")


if __name__ == "__main__":
    main()
