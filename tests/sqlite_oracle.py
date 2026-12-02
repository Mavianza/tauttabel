"""Oracle SQLite untuk membandingkan LEFT, INNER, dan FULL JOIN pada data uji."""
import json
import sqlite3
import sys

if sqlite3.sqlite_version_info < (3, 39):
    sys.exit("Tes oracle memerlukan SQLite 3.39+ untuk FULL OUTER JOIN.")

JOINS = {"inner": "INNER JOIN", "left": "LEFT JOIN", "full": "FULL OUTER JOIN"}
WHITESPACE = (
    "\x09\x0a\x0b\x0c\x0d\x20\xa0\u1680\u2000\u2001\u2002\u2003\u2004"
    "\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)

with sqlite3.connect(":memory:") as db:
    for side in ("l", "r"):
        db.execute(f"CREATE TABLE {side} (ord INTEGER PRIMARY KEY, k TEXT, label TEXT)")
    results = []
    for case in json.load(sys.stdin):
        for side, rows in (("l", case["left"]), ("r", case["right"])):
            db.execute(f"DELETE FROM {side}")
            db.executemany(
                f"INSERT INTO {side} (ord, k, label) VALUES (?, ?, ?)",
                ((ordinal, *row) for ordinal, row in enumerate(rows)),
            )
        left_key = "TRIM(l.k, :spaces)" if case["trim"] else "l.k"
        right_key = "TRIM(r.k, :spaces)" if case["trim"] else "r.k"
        result = db.execute(
            f"""SELECT l.k, l.label, r.k, r.label
                FROM l {JOINS[case['mode']]} r
                ON NULLIF({left_key}, '') COLLATE BINARY = NULLIF({right_key}, '') COLLATE BINARY
                ORDER BY l.ord IS NULL, l.ord, r.ord""",
            {"spaces": WHITESPACE},
        ).fetchall()
        results.append(result)
print(json.dumps(results))
