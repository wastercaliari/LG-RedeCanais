"""Teste do envio da TV: o que vira .jsonl valido e o que e recusado."""
import base64
import gzip
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [os.path.join(ROOT, "catalog")]

import inbox_to_jsonl as inbox
import update_from_map as umap


def envio(n_films, n_mapa):
    chunk = {"texto": "\n".join(f"Filme {i} - <a href=\"/f{i}_{i:08x}.html\">x</a>" for i in range(n_films))}
    script = "x=Promise.resolve(" + json.dumps([chunk]) + ")"
    rows = [[f"t{i}", f"/t{i}_{i:08x}.html"] for i in range(n_mapa)]
    texto = json.dumps({"t": "mapafilmes", "script": script}) + "\n" + json.dumps({"t": "mapa", "entries": rows})
    return base64.b64encode(gzip.compress(texto.encode("utf-8"))).decode()


class InboxTest(unittest.TestCase):
    def test_envio_valido_vira_jsonl_lido_pelo_pipeline(self):
        texto, nf, ne = inbox.decode(envio(10500, 6000))
        self.assertEqual((nf, ne), (10500, 6000))
        path = os.path.join(os.environ.get("TEMP", "."), "inbox_test.jsonl")
        with open(path, "w", encoding="utf-8") as f:
            f.write(texto)
        try:
            films, series = umap.read_maps(path)
        finally:
            os.remove(path)
        self.assertEqual((len(films), len(series)), (10500, 6000))

    def test_envio_pequeno_e_recusado(self):
        with self.assertRaises(ValueError):
            inbox.decode(envio(50, 6000))
        with self.assertRaises(ValueError):
            inbox.decode(envio(10500, 10))

    def test_lixo_e_recusado(self):
        with self.assertRaises(Exception):
            inbox.decode("nao e base64 de gzip")


if __name__ == "__main__":
    unittest.main()
