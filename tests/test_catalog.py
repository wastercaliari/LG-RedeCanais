"""Testes da logica de risco do pipeline do catalogo (so biblioteca padrao; rode: python -m unittest discover tests)."""
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [os.path.join(ROOT, "catalog"), ROOT]

import apply_listing_data as apply_
import build_pages
import enrich_tmdb as enrich
import update_from_map as umap
import build as pack


class TitulosTest(unittest.TestCase):
    CASOS = [
        ("Matrix (Dublado) - 1999 - 1080p", "Matrix"),
        ("Sangue Frio - 1080p", "Sangue Frio"),
        ("Os Thornberrys - O Filme (Legendado) - 2002 - 720p", "Os Thornberrys - O Filme"),
        ("Lupin", "Lupin"),
    ]

    def test_clean_title_dos_dois_scripts_concordam(self):
        # existe uma copia em enrich_tmdb e outra em build_pages: se divergirem, a busca no TMDB e a tela mostram nomes diferentes
        for bruto, limpo in self.CASOS:
            self.assertEqual(enrich.clean_title(bruto), limpo)
            self.assertEqual(build_pages.clean_title(bruto), limpo)

    def test_ano_audio_qualidade(self):
        self.assertEqual(enrich.title_year("Matrix (Dublado) - 1999 - 1080p"), 1999)
        self.assertIsNone(enrich.title_year("Sangue Frio - 1080p"))   # 1080 nao e ano
        self.assertEqual(build_pages.audio_of("X (Dublado) - 2020"), "DUB")
        self.assertEqual(build_pages.audio_of("X (Legendado)"), "LEG")
        self.assertEqual(build_pages.audio_of("X"), "")
        self.assertEqual(build_pages.quality_of("X - 1080p"), "FHD")
        self.assertEqual(build_pages.quality_of("X - 2160p"), "4K")


class CasamentoTmdbTest(unittest.TestCase):
    def r(self, titulo, ano, poster="/p.jpg", pop=10):
        return {"title": titulo, "original_title": titulo, "release_date": f"{ano}-01-01", "poster_path": poster, "overview": "x", "popularity": pop}

    def test_com_ano_aceita_so_ate_1_ano_de_diferenca(self):
        res = [self.r("Matrix", 1999)]
        self.assertIsNotNone(enrich.best_match("Matrix", 1999, res, "movie"))
        self.assertIsNotNone(enrich.best_match("Matrix", 2000, res, "movie"))
        self.assertIsNone(enrich.best_match("Matrix", 2010, res, "movie"))

    def test_sem_ano_exige_nome_quase_identico(self):
        self.assertIsNone(enrich.best_match("Matrix Revolutions Extra", None, [self.r("Matrix", 1999)], "movie"))
        self.assertIsNotNone(enrich.best_match("Matrix", None, [self.r("Matrix", 1999)], "movie"))

    def test_resultado_vazio_e_rejeitado(self):
        vazio = self.r("Matrix", 1999, poster=None)
        vazio["overview"] = ""
        self.assertIsNone(enrich.best_match("Matrix", 1999, [vazio], "movie"))

    def test_empate_de_nome_escolhe_o_mais_popular(self):
        a, b = self.r("Duna", 2021, pop=5), self.r("Duna", 2021, pop=150)
        self.assertEqual(enrich.best_match("Duna", None, [a, b], "movie")["popularity"], 150)


class ClassificacaoTest(unittest.TestCase):
    def test_categorias_de_serie(self):
        self.assertEqual(apply_.classify([16, 18], ["JP"]), "animes")
        self.assertEqual(apply_.classify([16], ["US"]), "desenhos")
        self.assertEqual(apply_.classify([10766], ["BR"]), "novelas")
        self.assertEqual(apply_.classify([18], ["KR"]), "doramas")
        self.assertEqual(apply_.classify([18], ["US"]), "series")
        self.assertEqual(apply_.classify(None, None), "series")


class MapasTest(unittest.TestCase):
    def test_parse_mapafilmes(self):
        chunk = {"texto": 'Matrix (Dublado) - 1999 - <a href="/matrix_1a2b3c4d5.html" target="_blank">Acessar</a>\n'
                          'Lupin - <a href="/lupin-lista-de-episodios_9f8e7d6c5.html">Acessar</a>\nlinha sem link'}
        script = "x = Promise.resolve(" + json.dumps([chunk]) + ")"
        itens = umap.parse_mapafilmes(script)
        self.assertEqual([i[2] for i in itens], ["1a2b3c4d5", "9f8e7d6c5"])
        self.assertEqual(itens[0][0], "Matrix (Dublado) - 1999")

    def test_parse_sem_dados_nao_quebra(self):
        self.assertEqual(umap.parse_mapafilmes("nada aqui"), [])


class PacoteTest(unittest.TestCase):
    def test_nomes_suspeitos_sao_barrados_no_pacote_da_tv(self):
        for nome in ("REDETOONS LOGIN.txt", ".env", "TMDB API.txt", "chave.pem", "senha.json"):
            self.assertTrue(pack.SECRET_NAME.search(nome), nome)
        for nome in ("app.js", "index.html", "style.css", "appinfo.json", "icon.png"):
            self.assertFalse(pack.SECRET_NAME.search(nome), nome)


if __name__ == "__main__":
    unittest.main()
