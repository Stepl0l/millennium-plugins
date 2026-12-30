"""Runs the real Lua backend in LuaJIT with stand-ins for Millennium's modules. No network."""
import re, unittest
from pathlib import Path
from lupa.luajit21 import LuaRuntime

ROOT = Path(__file__).resolve().parent.parent
ID = "76561190000000001"  # Made up.

class Backend(unittest.TestCase):
    def setUp(self):
        self.lua, self.calls, self.reply = LuaRuntime(), [], None
        def get(url, options):
            self.calls.append((url, dict(options)))
            return self.lua.table(**self.reply) if self.reply else None
        nothing = lambda *a: None
        modules = {"http": self.lua.table(get=get), "logger": self.lua.table(info=nothing, warn=nothing), "millennium": self.lua.table(ready=nothing)}
        for name, module in modules.items(): self.lua.globals().package.loaded[name] = module
        for name in ("info", "warn"): self.lua.execute(f"local l = package.loaded.logger; local f = l.{name}; l.{name} = function(_, t) f(t) end")
        self.plugin = self.lua.execute((ROOT / "backend/main.lua").read_text("utf-8"))
        self.plugin.on_load()
        self.page = self.lua.globals().get_public_page

    def test_page(self):
        self.reply = {"status": 200, "body": '{"a":\n1}'}
        self.assertEqual(self.page(ID, "german", ""), '200\n{"a":\n1}')
        self.page(ID, "german", "123")
        self.assertEqual([c[0] for c in self.calls], [f"https://steamcommunity.com/inventory/{ID}/753/6?l=german&count=1000" + x for x in ("", "&start_assetid=123")])
        self.assertNotIn("headers", self.calls[0][1])

    def test_failures(self):
        self.assertEqual(self.page(ID, "english", ""), "0\n")
        for status in (403, 429, 500):
            self.reply = {"status": status}
            self.assertEqual(self.page(ID, "english", ""), f"{status}\n")

    def test_odd_input_never_reaches_the_address(self):
        for bad in ("", "1", ID + "/../x", None, 5): self.assertEqual(self.page(bad, "english", ""), "400\n")
        self.assertEqual(self.calls, [])
        self.page(ID, "x&y=1", "1&count=9")
        self.assertTrue(self.calls[0][0].endswith("?l=english&count=1000"))

    def test_versions_match(self):
        front = re.search(r"VERSION = '(.+?)'", (ROOT / "frontend/steam.ts").read_text("utf-8"))[1]
        toml = re.search(r'version = "(.+?)"', (ROOT / "millennium.toml").read_text("utf-8"))[1]
        self.assertEqual({front, toml}, {self.lua.globals().get_version()})

unittest.main()
