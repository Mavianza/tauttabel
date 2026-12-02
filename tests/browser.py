"""Uji alur nyata TautTabel.html di Chromium, dengan jaringan dimatikan."""
import csv
import io
import os
from pathlib import Path
import unittest

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = Path(os.environ.get("TAUTTABEL_HTML", ROOT / "TautTabel.html")).resolve()
SCREENSHOTS = os.environ.get("TAUTTABEL_SCREENSHOTS")


class BrowserFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.addClassCleanup(cls.playwright.stop)
        cls.browser = cls.playwright.chromium.launch(
            executable_path=os.environ.get("TAUTTABEL_CHROMIUM") or None,
            headless=True,
            args=["--no-sandbox"],
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.context = self.browser.new_context(
            offline=True, accept_downloads=True, viewport={"width": 1366, "height": 768},
            locale="id-ID",
        )
        self.page = self.context.new_page()
        self.errors = []
        self.remote_requests = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on("request", lambda request: self.remote_requests.append(request.url)
                     if request.url.startswith(("http:", "https:")) else None)
        self.page.goto(HTML.as_uri())

    def tearDown(self):
        self.context.close()
        self.assertEqual(self.errors, [])
        self.assertEqual(self.remote_requests, [])

    def shot(self, name):
        if SCREENSHOTS:
            path = Path(SCREENSHOTS) / name
            self.page.screenshot(path=path, quality=67, full_page=True)

    def upload(self, side, content, name=None):
        data = content.encode("utf-8") if isinstance(content, str) else content
        self.page.locator(f"#{side}-file").set_input_files({
            "name": name or f"{side}.csv", "mimeType": "text/csv", "buffer": data,
        })

    def download(self):
        with self.page.expect_download() as request:
            self.page.get_by_role("button", name="Unduh CSV hasil").click()
        result = request.value
        return result.suggested_filename, result.path().read_bytes()

    def test_demo_keyboard_filter_csv_and_reload(self):
        page = self.page
        expect(page.get_by_role("button", name="Gabungkan", exact=True)).to_be_disabled()
        expect(page.locator("#empty")).to_be_visible()
        self.shot("awal.jpg")
        page.get_by_role("button", name="Muat contoh praktikum").focus()
        page.keyboard.press("Enter")
        expect(page.locator("#projected")).to_have_text("10")
        expect(page.locator("#pairs")).to_have_text("5")
        expect(page.locator("#report-meta")).to_contain_text("Data contoh fiktif")
        self.shot("desktop.jpg")

        page.locator("#group-filter").select_option("multiply")
        expect(page.locator("#group-rows tr")).to_have_count(1)
        expect(page.locator("#group-rows")).to_contain_text("P01")
        page.locator("#group-filter").select_option("all")
        page.get_by_role("searchbox", name="Cari kunci").fill("P05")
        expect(page.locator("#group-rows tr")).to_have_count(1)
        expect(page.locator("#group-rows")).to_contain_text("P05")

        name, data = self.download()
        self.assertEqual(name, "tauttabel-full.csv")
        rows = list(csv.reader(io.StringIO(data.decode("utf-8"), newline="")))
        self.assertEqual(len(rows), 11)
        self.assertEqual(rows[1], ["P01", "Alya", "P01", "Senin 09.00", "Lab A"])
        self.assertEqual(rows[-1], ["", "", "", "Jumat 09.30", "Lab B"])

        page.locator("#mode").select_option("left")
        expect(page.locator("#stale")).to_be_visible()
        expect(page.locator("#projected")).to_have_text("10")
        page.get_by_role("button", name="Gabungkan", exact=True).click()
        expect(page.locator("#projected")).to_have_text("8")
        page.reload()
        expect(page.locator("#projected")).to_have_text("8")
        expect(page.locator("#notice")).to_contain_text("Hasil terakhir dimuat")

    def test_invalid_upload_preserves_previous_export_and_restore(self):
        page = self.page
        page.locator("#left-separator").select_option("semicolon")
        self.upload("left", "\uFEFFanggota;kode\r\nKelompok X;001\r\nKelompok Y;001\r\nKelompok Z;\r\n")
        self.upload("right", 'kode,sesi\n001,"Senin, 9"\n001,Selasa\n1,Rabu\n')
        expect(page.locator("#left-note")).to_have_text("3 baris data · 2 kolom")
        page.locator("#left-key").select_option("kode")
        page.locator("#mode").select_option("left")
        page.get_by_role("button", name="Gabungkan", exact=True).click()
        expect(page.locator("#projected")).to_have_text("5")
        expect(page.locator("#right-only")).to_have_text("1")
        _, before = self.download()

        self.upload("left", "anggota;kode\nBerkas kurang kolom\n", "rusak.csv")
        expect(page.locator("#left-note")).to_contain_text("Baris 2 memiliki 1 kolom")
        expect(page.get_by_role("button", name="Gabungkan", exact=True)).to_be_disabled()
        expect(page.locator("#stale")).to_be_visible()
        expect(page.locator("#projected")).to_have_text("5")
        self.shot("validasi.jpg")
        _, after_invalid = self.download()
        self.assertEqual(before, after_invalid)

        self.upload("left", b"anggota;kode\n\xff;1\n")
        expect(page.locator("#left-note")).to_contain_text("CSV UTF-8")
        page.reload()
        expect(page.locator("#left-name")).to_have_text("left.csv")
        expect(page.locator("#projected")).to_have_text("5")
        _, restored = self.download()
        self.assertEqual(before, restored)

    def test_large_join_and_mobile_layout(self):
        page = self.page
        self.upload("left", "kode,nama\n" + "".join(f"A,L{i}\n" for i in range(160)))
        self.upload("right", "kode,nama\n" + "".join(f"A,R{i}\n" for i in range(160)))
        page.locator("#mode").select_option("inner")
        page.get_by_role("button", name="Gabungkan", exact=True).click()
        expect(page.locator("#projected")).to_have_text("25.600")
        expect(page.locator("#preview-table tbody tr")).to_have_count(18)
        expect(page.get_by_role("button", name="Unduh CSV hasil")).to_be_disabled()
        expect(page.locator("#limit-note")).to_contain_text("20.000 baris")

        page.set_viewport_size({"width": 390, "height": 844})
        page.get_by_role("button", name="Muat contoh praktikum").click()
        expect(page.locator("#projected")).to_have_text("10")
        for width in (390, 320):
            page.set_viewport_size({"width": width, "height": 844})
            self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width)
        page.set_viewport_size({"width": 390, "height": 844})
        self.shot("ponsel.jpg")
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("button", name="Bersihkan sesi").click()
        expect(page.locator("#empty")).to_be_visible()
        page.reload()
        expect(page.locator("#empty")).to_be_visible()


if __name__ == "__main__":
    unittest.main(verbosity=2)
