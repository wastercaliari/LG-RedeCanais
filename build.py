#!/usr/bin/env python3
"""Empacota app/ (WebOS Cloud TV) em dist/com.meu.hometv_1.0.0_all.ipk sem depender do webOS CLI."""
import argparse
import io
import json
import os
import re
import struct
import tarfile
import time
import zlib

ROOT = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.join(ROOT, "app")
DIST_DIR = os.path.join(ROOT, "dist")


WEB_EXT = {".html", ".js", ".css", ".json", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".webp", ".woff", ".woff2"}
SECRET_NAME = re.compile(r"login|senha|secret|token|credenc|tmdb|(?<![a-z])api(?![a-z])|api[-_ ]?key|\.env|\.pem|\.key", re.I)


def make_png(width, height, rgba=(37, 99, 235, 255)):
    """Gera um PNG solido valido caso icon.png / largeIcon.png ainda nao existam."""
    def chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    row = b"\x00" + bytes(rgba) * width
    raw = zlib.compress(row * height)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", raw)
        + chunk(b"IEND", b"")
    )


def ensure_icons():
    assets = os.path.join(APP_DIR, "assets")
    os.makedirs(assets, exist_ok=True)
    for name, size in [("icon.png", 80), ("largeIcon.png", 130)]:
        p = os.path.join(assets, name)
        if not os.path.exists(p):
            with open(p, "wb") as f:
                f.write(make_png(size, size))


def tar_gz(entries):
    buf = io.BytesIO()
    now = int(time.time())
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.PAX_FORMAT) as tar:
        for name, data in entries:
            info = tarfile.TarInfo(name)
            info.mtime = now
            info.uid = info.gid = 0
            if data is None:
                info.type = tarfile.DIRTYPE
                info.mode = 0o755
                tar.addfile(info)
            else:
                info.mode = 0o644
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


def ar_entry(name, data):
    head = f"{name:<16}{int(time.time()):<12}0     0     100644  {len(data):<10}`\n".encode("ascii")
    return head + data + (b"\n" if len(data) % 2 else b"")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Empacota app/ em .ipk para webOS")
    ap.add_argument("--public", action="store_true", help="Omite localconfig.js para distribuir com seguranca")
    args = ap.parse_args(argv)

    ensure_icons()
    with open(os.path.join(APP_DIR, "appinfo.json"), encoding="utf-8") as f:
        info = json.load(f)
    app_id = info["id"]
    version = info["version"]

    data_entries = [(".", None), ("usr", None), ("usr/palm", None), ("usr/palm/applications", None)]
    prefix = f"usr/palm/applications/{app_id}"
    data_entries.append((prefix, None))

    for dirpath, _, filenames in os.walk(APP_DIR):
        rel_dir = os.path.relpath(dirpath, APP_DIR)
        target_dir = prefix if rel_dir == "." else f"{prefix}/{rel_dir.replace(os.sep, '/')}"
        if rel_dir != ".":
            data_entries.append((target_dir, None))
        for fn in sorted(filenames):
            if args.public and fn.lower() == "localconfig.js":
                print("ignorado (modo --public): localconfig.js")
                continue
            if SECRET_NAME.search(fn):
                raise SystemExit(f"ERRO: arquivo suspeito em app/: {fn}. Tire-o dali; o pacote vai para a TV e pode ser distribuido.")
            if os.path.splitext(fn)[1].lower() not in WEB_EXT:
                print(f"ignorado (nao e arquivo do app): {fn}")
                continue
            full = os.path.join(dirpath, fn)
            with open(full, "rb") as f:
                data_entries.append((f"{target_dir}/{fn}", f.read()))

    data_tgz = tar_gz(data_entries)
    control_txt = (
        f"Package: {app_id}\n"
        f"Version: {version}\n"
        f"Section: misc\n"
        f"Priority: optional\n"
        f"Architecture: all\n"
        f"Installed-Size: {len(data_tgz)}\n"
        f"Maintainer: {info.get('vendor', 'WebOS Cloud TV')}\n"
        f"Description: {info.get('title', app_id)}\n"
        f"webOS-Package-Format-Version: 2\n"
        f"webOS-Application-Id: {app_id}\n"
    ).encode("utf-8")
    control_tgz = tar_gz([(".", None), ("./control", control_txt)])

    os.makedirs(DIST_DIR, exist_ok=True)
    suffix = "public" if args.public else "all"
    ipk_path = os.path.join(DIST_DIR, f"{app_id}_{version}_{suffix}.ipk")
    with open(ipk_path, "wb") as f:
        f.write(b"!<arch>\n")
        f.write(ar_entry("debian-binary", b"2.0\n"))
        f.write(ar_entry("control.tar.gz", control_tgz))
        f.write(ar_entry("data.tar.gz", data_tgz))

    print(f"Pacote gerado: {ipk_path} ({os.path.getsize(ipk_path) // 1024} KB)")


if __name__ == "__main__":
    main()
