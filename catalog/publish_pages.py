#!/usr/bin/env python3
"""Publica a pasta site/ (gerada por build_pages.py) na branch gh-pages do repositorio, servida pelo GitHub Pages.
A branch e recriada a cada publicacao (um unico commit), entao os dados nao incham o historico do codigo.

Uso:  python catalog/publish_pages.py
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")


def run(args, cwd):
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"ERRO em {' '.join(args)}:\n{r.stderr or r.stdout}")
    return r.stdout.strip()


def main():
    if not os.path.exists(os.path.join(SITE, "index.js")):
        sys.exit("site/index.js nao existe. Rode catalog/build_pages.py antes.")
    remote = run(["git", "remote", "get-url", "origin"], ROOT)
    tmp = tempfile.mkdtemp(prefix="pages_")
    try:
        shutil.copytree(SITE, tmp, dirs_exist_ok=True)
        run(["git", "init", "-q", "-b", "gh-pages"], tmp)
        run(["git", "add", "-A"], tmp)
        run(["git", "-c", "user.name=publicador", "-c", "user.email=publicador@users.noreply.github.com",
             "commit", "-q", "-m", "dados " + time.strftime("%Y-%m-%d %H:%M")], tmp)
        run(["git", "remote", "add", "origin", remote], tmp)
        print("enviando para gh-pages...")
        run(["git", "push", "-f", "-q", "origin", "gh-pages"], tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("publicado. Em ~1 minuto: https://wastercaliari.github.io/LG-RedeCanais/index.js")


if __name__ == "__main__":
    main()
