"""Compares the plugin's own JSON reader with Python's, and checks that damaged text is refused."""
import json, random, re, unittest
from pathlib import Path
from lupa.luajit21 import LuaRuntime

ROOT = Path(__file__).resolve().parent.parent
lua = LuaRuntime(encoding="utf-8")
decode = lua.execute((ROOT / "backend/safe_json.lua").read_text(encoding="utf-8")).decode

def plain(v):
    if not hasattr(v, "items"): return v
    items = dict(v.items())
    return [plain(items[k]) for k in sorted(items)] if items and all(isinstance(k, int) for k in items) else {k: plain(x) for k, x in items.items()}

class Json(unittest.TestCase):
    def test_reads_what_python_writes(self):
        value = {"a": [1, -2.5, 1e20, "x"], "b": {"c": True, "d": False}, "text": 'q" \\ / \n\t é ™ 😀', "": "empty key"}
        for ascii in (True, False):
            for indent in (None, 2):
                self.assertEqual(plain(decode(json.dumps(value, ensure_ascii=ascii, indent=indent))), value)
        self.assertEqual(plain(decode('{"a":null,"b":[]}')), {"b": {}})

    def test_refuses_every_cut_off_or_damaged_text(self):
        text = r'{"a": [1, {"b": "\u00e9 \" x"}], "c": null}'
        for n in range(len(text)): self.assertIsNone(decode(text[:n]), text[:n])
        for bad in (None, "", " ", "null", "5", '"x"', "{} x", "[1,]", '{"a" 1}', "{1:2}", "<!doctype html>", '["\\q"]', "[" * 5000): self.assertIsNone(decode(bad), bad)
        rng = random.Random(1)
        for _ in range(3000):
            chars = list(text)
            chars[rng.randrange(len(chars))] = rng.choice('{}[]",:\\ 0a')
            decode("".join(chars))

    def test_versions_match(self):
        found = {re.search(p, (ROOT / f).read_text(encoding="utf-8")).group(1) for f, p in
                 {"millennium.toml": r'version = "([^"]+)"', "backend/main.lua": r'VERSION = "([^"]+)"', "frontend/version.ts": r"VERSION = '([^']+)'"}.items()}
        self.assertEqual(len(found), 1, found)

if __name__ == "__main__":
    unittest.main()
