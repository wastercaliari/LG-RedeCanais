#!/usr/bin/env python3
"""Decodifica o envio da TV (base64 de gzip de uma linha JSON com o script do mapa) para o .jsonl que update_from_map.py le.
O script traz dois blocos: "mapa" (series etc.) e "mapafilmes"; a linha "mapa" que o pipeline espera sai do primeiro.
Recusa o envio se algum mapa vier pequeno demais (exportacao incompleta ou lixo).

Uso:  python catalog/inbox_to_jsonl.py <maps.b64> <saida.jsonl>
"""
import base64
import gzip
import json
import re
import sys

from update_from_map import parse_mapafilmes

GZIP_MAGIC = bytes([0x1F, 0x8B])
MIN_FILMS = 10000   # o mapa de filmes real tem ~19 mil
MIN_MAPA = 1000     # o bloco "mapa" real tem ~4,4 mil


def decode(data):
    # o GitHub guarda o arquivo ja decodificado (gzip puro); aceita tambem o texto base64
    if isinstance(data, str):
        data = data.encode("ascii")
    if not data.startswith(GZIP_MAGIC):
        data = base64.b64decode(data.strip())
    raw = gzip.decompress(data)
    lines = [ln for ln in raw.decode("utf-8").splitlines() if ln.strip()]
    got = {}
    for ln in lines:
        o = json.loads(ln)
        got[o["t"]] = o
    script = got["mapafilmes"]["script"]
    films = parse_mapafilmes(script)
    chunks = json.loads(re.search(r"Promise\.resolve\((\[\{.*?\}\])\)", script, re.S).group(1))
    mapa = [c for c in chunks if c.get("chave") == "mapa"]
    entries = [[t, h] for t, h, _ in parse_mapafilmes("Promise.resolve(" + json.dumps(mapa) + ")")]
    lines = [json.dumps(got["mapafilmes"]), json.dumps({"t": "mapa", "entries": entries})]
    if len(films) < MIN_FILMS or len(entries) < MIN_MAPA:
        raise ValueError(f"envio pequeno demais: {len(films)} filmes (min {MIN_FILMS}), {len(entries)} do mapa completo (min {MIN_MAPA})")
    return "\n".join(lines) + "\n", len(films), len(entries)


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        with open(sys.argv[1], "rb") as f:
            text, nf, ne = decode(f.read())
    except Exception as e:
        sys.exit(f"ERRO: envio recusado: {e}")
    open(sys.argv[2], "w", encoding="utf-8").write(text)
    print(f"envio aceito: {nf} filmes, {ne} entradas do mapa completo")


if __name__ == "__main__":
    main()
