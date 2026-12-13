"""Teste do envio da TV: o que vira .jsonl valido e o que e recusado."""
import base64
import gzip
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [os.path.join(ROOT, "catalog")]

import inbox_to_jsonl as inbox
import update_from_map as umap


def bloco(chave, n, pre):
    return {"chave": chave, "texto": "\n".join(f'{pre} {i} - <a href="/{pre}{i}_{i:08x}.html"' for i in range(n))}


def envio(n_films, n_mapa):
    # como no site: um script com os blocos "mapa" (series etc.) e "mapafilmes"
    script = "x=Promise.resolve(" + json.dumps([bloco("mapa", n_mapa, "S"), bloco("mapafilmes", n_films, "F")]) + ")"
    texto = json.dumps({"t": "mapafilmes", "script": script})
    return base64.b64encode(gzip.compress(texto.encode("utf-8"))).decode()


class InboxTest(unittest.TestCase):
    def test_envio_valido_vira_jsonl_lido_pelo_pipeline(self):
        texto, nf, ne = inbox.decode(envio(10500, 1200))
        self.assertEqual((nf, ne), (11700, 1200))   # o script inteiro conta como filmes; so o bloco "mapa" vira series
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "m.jsonl")
            with open(path, "w", encoding="utf-8") as f:
                f.write(texto)
            films, series = umap.read_maps(path)
        self.assertEqual((len(films), len(series)), (11700, 1200))
        self.assertTrue(all(h.startswith("/S") for _, h, _ in series))

    def test_gzip_puro_como_o_github_guarda(self):
        puro = base64.b64decode(envio(10500, 1200))
        self.assertEqual(inbox.decode(puro)[1:], (11700, 1200))

    def test_envio_pequeno_e_recusado(self):
        with self.assertRaises(ValueError):
            inbox.decode(envio(50, 1200))
        with self.assertRaises(ValueError):
            inbox.decode(envio(10500, 10))

    def test_lixo_e_recusado(self):
        with self.assertRaises(Exception):
            inbox.decode("nao e base64 de gzip")


if __name__ == "__main__":
    unittest.main()
