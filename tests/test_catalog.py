"""Testes da logica de risco do pipeline do catalogo (so biblioteca padrao; rode: python -m unittest discover tests)."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [os.path.join(ROOT, "catalog"), ROOT]

import apply_listing_data as apply_
import build_pages
import enrich_tmdb as enrich
import fetch_trending
import update_from_map as umap
import publish_pages
import jsonio
import build as pack


def ler(caminho):
    with open(caminho, encoding="utf-8") as f:
        return json.load(f)


def gravar(caminho, obj):
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(obj, f)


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


class GravacaoSeguraTest(unittest.TestCase):
    def test_falha_no_meio_nao_estraga_o_arquivo_antigo(self):
        with tempfile.TemporaryDirectory() as d:
            arq = os.path.join(d, "catalogo.json")
            jsonio.write_json(arq, {"ok": 1})
            with self.assertRaises(TypeError):
                jsonio.write_json(arq, {"quebra": object()})      # nao e serializavel: falha no meio da gravacao
            self.assertEqual(ler(arq), {"ok": 1})
            self.assertEqual(os.listdir(d), ["catalogo.json"])      # sem sobra de .tmp


class MesclagemDosMapasTest(unittest.TestCase):
    def item(self, iid, cat="filmes", **extra):
        base = {"id": iid, "title": "T" + iid, "category": cat, "categoryLabel": "x", "poster": "p.jpg",
                "pageUrl": "https://www.redecanais.bi/t_" + iid + ".html", "isSeries": cat != "filmes", "episodes": []}
        base.update(extra)
        return base

    def test_titulo_novo_entra_e_so_recebe_data_com_stamp(self):
        itens = [self.item("aaaaaaaa1")]
        films = [("Velho", "/velho_aaaaaaaa1.html", "aaaaaaaa1"), ("Novo", "/novo_bbbbbbbb2.html", "bbbbbbbb2")]
        novos, _, _, _ = umap.merge(itens, films, [], stamp=True, now=1000)
        self.assertEqual(novos, 1)
        self.assertEqual(itens[1]["added"], 1000)
        self.assertNotIn("added", itens[0])
        itens2 = [self.item("aaaaaaaa1")]
        umap.merge(itens2, films, [], stamp=False)
        self.assertNotIn("added", itens2[1])

    def test_filme_que_o_mapa_completo_diz_ser_serie_e_reclassificado_sem_resto_do_tmdb(self):
        itens = [self.item("cccccccc3", tmdb=603, genres=["acao"], year=1999, description="d", poster="p.jpg")]
        series = [("Serie X", "/x_cccccccc3.html", "cccccccc3")]
        _, _, corrigidos, _ = umap.merge(itens, [], series)
        it = itens[0]
        self.assertEqual(corrigidos, 1)
        self.assertEqual((it["category"], it["isSeries"], it["catGuess"]), ("series", True, True))
        for campo in ("tmdb", "genres", "year", "description"):    # id do TMDB de FILME nao pode sobrar numa serie
            self.assertNotIn(campo, it)
        self.assertEqual(it["poster"], "")

    def test_serie_ja_classificada_nao_e_mexida(self):
        itens = [self.item("dddddddd4", cat="animes", tmdb=1, genres=["acao"])]
        _, _, corrigidos, _ = umap.merge(itens, [], [("A", "/a_dddddddd4.html", "dddddddd4")])
        self.assertEqual(corrigidos, 0)
        self.assertEqual(itens[0]["category"], "animes")
        self.assertEqual(itens[0]["tmdb"], 1)


class PaginasGeradasTest(unittest.TestCase):
    def test_ordem_das_listas_formato_json_e_detalhes(self):
        def it(iid, title, **extra):
            base = {"id": iid, "title": title, "category": "filmes", "categoryLabel": "Filmes", "poster": "",
                    "pageUrl": "https://www.redecanais.bi/x_" + iid + ".html", "isSeries": False, "episodes": []}
            base.update(extra)
            return base
        itens = [
            it("aaaaaaaa1", "Sem data 2010 - 1080p", year=2010),
            it("bbbbbbbb2", "Com data (Dublado) - 1999 - 1080p", added=2000, tmdb=77, description="Sinopse"),
            it("cccccccc3", "Sem data 2024 - 1080p", year=2024),
            it("dddddddd4", "过家家", year=2023),
        ]
        catalogo = {"updatedAt": "2026-01-01T00:00:00+00:00", "categories": [{"id": "filmes", "label": "Filmes", "count": 4}],
                    "genres": [], "items": itens}
        with tempfile.TemporaryDirectory() as d:
            src, out = os.path.join(d, "catalogo.json"), os.path.join(d, "site")
            gravar(src, catalogo)
            antigos = (build_pages.SRC, build_pages.OUT)
            build_pages.SRC, build_pages.OUT = src, out
            try:
                with contextlib.redirect_stdout(io.StringIO()):
                    build_pages.main()
            finally:
                build_pages.SRC, build_pages.OUT = antigos
            lista = ler(os.path.join(out, "l", "filmes", "0.json"))
            self.assertEqual([r[0] for r in lista], ["bbbbbbbb2", "cccccccc3", "dddddddd4", "aaaaaaaa1"])   # com data primeiro; depois ano mais novo
            self.assertEqual(lista[0][1], "Com data")                                         # titulo limpo
            az = ler(os.path.join(out, "l", "az", "filmes", "0.json"))
            self.assertEqual([r[0] for r in az], ["bbbbbbbb2", "aaaaaaaa1", "cccccccc3", "dddddddd4"])   # alfabetica; sem letra latina por ultimo
            yr = ler(os.path.join(out, "l", "yr", "filmes", "0.json"))
            self.assertEqual([r[3] for r in yr], [2024, 2023, 2010, 1999])                    # ano mais novo primeiro
            detalhe = ler(os.path.join(out, "d", "bb.json"))["bbbbbbbb2"]
            self.assertEqual((detalhe[1], detalhe[3]), ("Sinopse", 77))                       # descricao e id do TMDB
            indice = ler(os.path.join(out, "index.json"))
            self.assertEqual(indice["total"], 4)
            self.assertEqual(indice["sorts"], ["az", "yr"])
            self.assertEqual(indice["s"], ["20", "da", "se"])   # "com" e palavra comum: fora da busca
            codigo = [f for _, _, fs in os.walk(out) for f in fs if f.endswith(".js")]
            self.assertEqual(codigo, [])                                                      # so dado, nenhum arquivo executavel


class DestaqueTest(unittest.TestCase):
    def test_destaque_e_o_primeiro_em_alta_que_existe_no_catalogo(self):
        itens = [{"id": "a", "tmdb": 10, "isSeries": False}, {"id": "b", "tmdb": 20, "isSeries": True},
                 {"id": "c", "tmdb": 30, "isSeries": False}, {"id": "d", "isSeries": False}]
        em_alta = [["movie", 99, ""], ["tv", 10, ""], ["movie", 30, "/b.jpg"], ["tv", 20]]   # 99 nao existe; tv 10 e outro tipo que o filme 10
        self.assertEqual(build_pages.pick_featured(itens, em_alta)["id"], "c")
        self.assertIsNone(build_pages.pick_featured(itens, [["movie", 99]]))

    def test_ranking_tira_pessoas_e_repetidos(self):
        r = fetch_trending.ranking([{"media_type": "person", "id": 1}, {"media_type": "movie", "id": 5, "backdrop_path": "/a.jpg"},
                                    {"media_type": "movie", "id": 5}, {"media_type": "tv", "id": 5}])
        self.assertEqual(r, [["movie", 5, "/a.jpg"], ["tv", 5, ""]])


class PublicacaoTest(unittest.TestCase):
    def test_recusa_catalogo_pequeno_demais(self):
        with tempfile.TemporaryDirectory() as d:
            gravar(os.path.join(d, "index.json"), {"total": 5})
            antigo, publish_pages.SITE = publish_pages.SITE, d
            try:
                with self.assertRaises(SystemExit) as erro:
                    publish_pages.main()
            finally:
                publish_pages.SITE = antigo
            self.assertIn("minimo", str(erro.exception))


if __name__ == "__main__":
    unittest.main()
