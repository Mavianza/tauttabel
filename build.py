"""Rakit satu HTML siap buka tanpa dependensi Python eksternal."""
from argparse import ArgumentParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "src"


def render():
    page = (SOURCE / "page.html").read_text(encoding="utf-8")
    for token, path, forbidden in (
        ("/*__STYLE__*/", "style.css", "</style"),
        ("/*__CORE__*/", "core.js", "</script"),
        ("/*__APP__*/", "app.js", "</script"),
    ):
        value = (SOURCE / path).read_text(encoding="utf-8")
        if page.count(token) != 1 or forbidden in value.lower():
            raise ValueError(f"Token build atau isi tidak valid: {path}")
        page = page.replace(token, value.rstrip("\n"))
    return page.encode("utf-8")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Periksa kecocokan HTML dengan source.")
    options = parser.parse_args()
    destination = ROOT / "TautTabel.html"
    html = render()
    if options.check:
        if not destination.is_file() or destination.read_bytes() != html:
            parser.exit(1, "HTML berbeda. Jalankan python3 build.py.\n")
        print("TautTabel.html identik dengan hasil build.")
    else:
        destination.write_bytes(html)
        print(f"{destination.name} dibuat ({len(html)} byte).")


if __name__ == "__main__":
    main()
