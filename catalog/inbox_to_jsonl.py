#!/usr/bin/env python3
"""Decodifica o envio da TV (base64 de gzip de duas linhas JSON) para o .jsonl que update_from_map.py le.
Recusa o envio se algum mapa vier pequeno demais (exportacao incompleta ou lixo).

Uso:  python catalog/inbox_to_jsonl.py <maps.b64> <saida.jsonl>
"""
import base64
import gzip
import json
import sys

from update_from_map import parse_mapafilmes

MIN_FILMS = 10000   # o mapa de filmes real tem ~19 mil
MIN_MAPA = 5000     # o mapa completo tem mais que isso


def decode(b64_text):
    raw = gzip.decompress(base64.b64decode(b64_text.strip()))
    lines = [ln for ln in raw.decode("utf-8").splitlines() if ln.strip()]
    got = {}
    for ln in lines:
        o = json.loads(ln)
        got[o["t"]] = o
    films = parse_mapafilmes(got["mapafilmes"]["script"]) if "mapafilmes" in got else []
    entries = got["mapa"]["entries"] if "mapa" in got else []
    if len(films) < MIN_FILMS or len(entries) < MIN_MAPA:
        raise ValueError(f"envio pequeno demais: {len(films)} filmes (min {MIN_FILMS}), {len(entries)} do mapa completo (min {MIN_MAPA})")
    return "\n".join(lines) + "\n", len(films), len(entries)


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        text, nf, ne = decode(open(sys.argv[1], encoding="ascii").read())
    except Exception as e:
        sys.exit(f"ERRO: envio recusado: {e}")
    open(sys.argv[2], "w", encoding="utf-8").write(text)
    print(f"envio aceito: {nf} filmes, {ne} entradas do mapa completo")


if __name__ == "__main__":
    main()
