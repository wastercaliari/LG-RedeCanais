import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "catalog"))

import build_pages
import check_telegram_domain


class DomainsTest(unittest.TestCase):
    def test_rel_strips_any_redecanais_tld(self):
        self.assertEqual(build_pages.rel("https://www.redecanais.bi/filme.html"), "/filme.html")
        self.assertEqual(build_pages.rel("https://www.redecanais.ng/serie-1.html"), "/serie-1.html")
        self.assertEqual(build_pages.rel("https://redecanais.ga/teste"), "/teste")
        self.assertEqual(build_pages.rel("/ja-relativo.html"), "/ja-relativo.html")

    def test_extract_domains_picks_newest_first(self):
        msgs = [
            "Novo link oficial: https://redecanais.ng/ e aproveitem!",
            "Antigo: https://www.redecanais.bi",
        ]
        found = check_telegram_domain.extract_domains(msgs)
        self.assertEqual(found["siteBase"], "https://www.redecanais.ng")
        self.assertNotIn("toonsBase", found)

    def test_extract_domains_with_redetoons(self):
        msgs = [
            "RedeCanais: www.redecanais.ng | RedeToons voltou em https://redetoons.xyz/br",
        ]
        found = check_telegram_domain.extract_domains(msgs)
        self.assertEqual(found["siteBase"], "https://www.redecanais.ng")
        self.assertEqual(found["toonsBase"], "https://redetoons.xyz")

    def test_apply_to_index_updates_when_changed(self):
        with tempfile.TemporaryDirectory() as tmp:
            idx = os.path.join(tmp, "index.json")
            with open(idx, "w", encoding="utf-8") as f:
                json.dump({"v": 1, "build": 100, "siteBase": "https://www.redecanais.bi", "toonsBase": "https://redetoons.cv"}, f)
            changed = check_telegram_domain.apply_to_index(idx, {"siteBase": "https://www.redecanais.ng", "toonsBase": ""})
            self.assertTrue(changed)
            with open(idx, encoding="utf-8") as f:
                data = json.load(f)
            self.assertEqual(data["siteBase"], "https://www.redecanais.ng")
            self.assertEqual(data["toonsBase"], "")
            self.assertGreater(data["build"], 100)
            self.assertFalse(check_telegram_domain.apply_to_index(idx, {"siteBase": "https://www.redecanais.ng", "toonsBase": ""}))

    def test_build_public_omits_localconfig(self):
        import io as _io
        import tarfile
        sys.path.insert(0, ROOT)
        import build
        with tempfile.TemporaryDirectory() as tmp:
            app_dir = os.path.join(tmp, "app")
            dist_dir = os.path.join(tmp, "dist")
            os.makedirs(app_dir)
            with open(os.path.join(app_dir, "appinfo.json"), "w", encoding="utf-8") as f:
                json.dump({"id": "com.test.tv", "version": "1.0.0", "title": "Test"}, f)
            with open(os.path.join(app_dir, "index.html"), "w", encoding="utf-8") as f:
                f.write("<html></html>")
            with open(os.path.join(app_dir, "localconfig.js"), "w", encoding="utf-8") as f:
                f.write("window.LOCAL = { key: 'secret' };")
            old_app, old_dist = build.APP_DIR, build.DIST_DIR
            try:
                build.APP_DIR, build.DIST_DIR = app_dir, dist_dir
                build.main(["--public"])
            finally:
                build.APP_DIR, build.DIST_DIR = old_app, old_dist
            ipk = os.path.join(dist_dir, "com.test.tv_1.0.0_public.ipk")
            self.assertTrue(os.path.isfile(ipk))
            raw = open(ipk, "rb").read()
            idx = raw.find(b"data.tar.gz")
            self.assertGreater(idx, 0)
            size_start = idx + 16 + 12 + 6 + 6 + 8
            size = int(raw[size_start:size_start + 10].decode("ascii").strip())
            data_start = idx + 60
            with tarfile.open(fileobj=_io.BytesIO(raw[data_start:data_start + size]), mode="r:gz") as tar:
                names = tar.getnames()
            self.assertTrue(any(n.endswith("/index.html") for n in names))
            self.assertFalse(any(n.endswith("/localconfig.js") for n in names))


if __name__ == "__main__":
    unittest.main()
