"""Gravacao segura de JSON: escreve num arquivo temporario e so entao troca o original.
Se o processo cair no meio (energia, disco cheio, Ctrl+C), o arquivo antigo continua inteiro."""
import json
import os


def write_json(path, obj, **kw):
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, **kw)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
