"""Runs the real Lua backend in LuaJIT with stand-ins for Millennium's modules. No network."""
import json
import unittest
from pathlib import Path

from lupa.luajit21 import LuaRuntime

BACKEND = Path(__file__).resolve().parent.parent / "backend"


class Backend(unittest.TestCase):
    def setUp(self):
        self.lua = LuaRuntime(unpack_returned_tuples=True, encoding="utf-8")
        self.requests, self.answer = [], None

        def get(url, options=None):
            self.requests.append((url, dict(options.items())))
            if self.answer is None:
                return None, "offline"
            status, body = self.answer
            return self.lua.table_from({"status": status, "body": body})

        log = {k: (lambda _self, _msg: None) for k in ("info", "warn", "error")}
        for name, module in {"http": {"get": get}, "logger": log, "millennium": {"ready": lambda: None}}.items():
            self.lua.globals().package.loaded[name] = self.lua.table_from(module)
        self.entry = self.lua.execute((BACKEND / "main.lua").read_text(encoding="utf-8"))

    def news(self, appid=440):
        return self.lua.globals().get_news(appid)

    def test_passes_the_reply_on_unread(self):
        self.answer = (200, '{"appnews":')
        self.assertEqual(self.news(), '{"appnews":')

    def test_sends_only_the_app_id(self):
        self.answer = (200, "{}")
        self.news(2147483647)
        self.assertEqual(self.requests, [(
            "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?feeds=steam_community_announcements&count=100&appid=2147483647",
            {"timeout": 10})])

    def test_failures(self):
        error = {"status": "error"}
        self.assertEqual(json.loads(self.news()), error)
        for answer in ((500, "x"), (403, "<html>Forbidden</html>"), (200, ""), (200, "x" * (8 * 1024 * 1024 + 1)), (200, None)):
            self.answer = answer
            self.assertEqual(json.loads(self.news()), error)
        self.lua.execute('package.loaded.http.get = function() error("boom") end')
        self.assertEqual(json.loads(self.news()), error)

    def test_game_without_news(self):
        self.answer = (403, "{}")
        self.assertEqual(json.loads(self.news()), {"status": "none"})

    def test_bad_ids_are_never_sent(self):
        for bad in (0, -1, 1.5, 2 ** 31, "440", None, float("nan"), float("inf")):
            self.assertEqual(json.loads(self.news(bad)), {"status": "error"})
        self.assertEqual(self.requests, [])

    def test_versions_match(self):
        version = self.lua.globals().get_version()
        root = BACKEND.parent
        self.assertIn(f"VERSION = '{version}'", (root / "frontend/version.ts").read_text(encoding="utf-8"))
        self.assertIn(f'version = "{version}"', (root / "millennium.toml").read_text(encoding="utf-8"))
        self.entry["on_load"]()


if __name__ == "__main__":
    unittest.main()
