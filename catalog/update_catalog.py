#!/usr/bin/env python3
"""Atualiza meu-webos-home/app/data/catalogo.json usando Webridge (ou curl_cffi no GitHub Actions)."""
import html as html_lib
import json
import os
import re
import sys
from datetime import datetime, timezone

BASE_URL = os.environ.get("REDECANAIS_URL", "https://www.redecanais.bi").rstrip("/")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "app", "data", "catalogo.json")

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
    ("filmes", "Filmes", "/browse-filmes-videos-1-date.html", False),
    ("series", "Séries", "/browse-series-videos-1-date.html", True),
    ("novelas", "Novelas", "/browse-novelas-videos-1-date.html", True),
    ("animes", "Animes", "/browse-animes-videos-1-date.html", True),
    ("desenhos", "Desenhos", "/browse-desenhos-videos-1-date.html", True),
    ("doramas", "Doramas", "/browse-doramas-videos-1-date.html", True),
]


def normalize_poster(src):
    if not src:
        return ""
    if src.startswith("/tmdb/"):
        return "https://image.tmdb.org" + src[5:]
    if src.startswith("http"):
        return src
    return f"{BASE_URL}{src}"


def parse_cards(page_html, cat_id, cat_name, default_series, limit=18):
    items = []
    seen = set()
    pattern = re.compile(
        r'<a[^>]+href=["\']([^"\']+_([\da-f]+)\.html)["\'][^>]*title=["\']([^"\']+)["\'][^>]*>\s*'
        r'<img[^>]+(?:data-echo|src)=["\']([^"\']+)["\']',
        re.I | re.S,
    )
    for href, vid, title, img in pattern.findall(page_html):
        if vid in seen or "lista-de-episodios" in title.lower():
            continue
        seen.add(vid)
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
        if len(items) >= limit:
            break
    return items


def parse_episodes(series_html):
    episodes = []
    seen = set()
    # Links de episodios seguem /slug-1a-temporada-episodio-01_hash.html ou /slug-episodio-01_hash.html
    pattern = re.compile(
        r'<a[^>]+href=["\']([^"\']*(?:temporada|episodio|capitulo)[^"\']*_([\da-f]+)\.html)["\'][^>]*>(.*?)</a>',
        re.I | re.S,
    )
    for href, vid, label in pattern.findall(series_html):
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


def main():
    limit_per_cat = int(os.environ.get("CATALOG_LIMIT", "18"))
    series_detail_limit = int(os.environ.get("SERIES_DETAIL_LIMIT", "5"))

    s = create_session()
    s.get("/")  # Inicializa cookies de sessao antes de navegar nas categorias
    all_items = []
    categories_meta = []

    for cat_id, cat_name, path, is_series_cat in CATEGORIES:
        print(f"Coletando categoria: {cat_name} ({path})...")
        r = s.get(path)
        if getattr(r, "status", getattr(r, "status_code", 0)) != 200:
            print(f"  Aviso: status inesperado para {cat_name}")
            continue
        items = parse_cards(r.text, cat_id, cat_name, is_series_cat, limit=limit_per_cat)
        print(f"  Encontrados {len(items)} itens.")

        if is_series_cat:
            fetched = 0
            for item in items:
                if fetched >= series_detail_limit:
                    break
                if "lista-de-episodios" not in item["pageUrl"]:
                    continue
                r_ep = s.get(item["pageUrl"])
                if getattr(r_ep, "status", getattr(r_ep, "status_code", 0)) == 200:
                    item["episodes"] = parse_episodes(r_ep.text)
                    print(f"    {item['title'][:45]} -> {len(item['episodes'])} episodios")
                    fetched += 1

        categories_meta.append({"id": cat_id, "label": cat_name, "count": len(items)})
        all_items.extend(items)

    payload = {
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "source": BASE_URL,
        "categories": categories_meta,
        "items": all_items,
    }
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    js_path = os.path.join(os.path.dirname(OUT_PATH), "catalogo.js")
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.CATALOG_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n")
    print(f"Catalogo salvo em {OUT_PATH}: {len(all_items)} itens no total.")


if __name__ == "__main__":
    main()
