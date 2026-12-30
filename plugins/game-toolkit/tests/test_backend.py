"""Runs the real Lua backend in LuaJIT with stand-ins for Millennium's modules.

Everything happens in a temporary folder; no network and no real Steam files.
"""
import json
import os
import re
import shutil
import tempfile
import unittest
import urllib.parse
from pathlib import Path

from lupa.luajit21 import LuaRuntime

BACKEND = Path(__file__).resolve().parent.parent / "backend"
WIKI = {
    "Test Game": r"""{{Infobox game
|steam appid = 100
|steam appid side = 101, 102
}}
{{Game data|
{{Game data/config|Windows|{{p|userprofile\Documents}}\Test\settings.ini}}
{{Game data/config|Windows|{{p|hkcu}}\Software\Test}}
{{Game data/saves|Steam|{{p|game}}\SAVE\|{{P|steam}}\userdata\{{p|uid}}\100\remote<ref>{{Refcheck|user=a|date=b}}</ref>}}
{{Game data/saves|Linux|{{p|game}}\linux}}
}}""",
    "Test Game 2": "|steam appid = 1000\n",
    "Hostile": r"""|steam appid = 300
{{Game data/saves|Windows|\\server\share|{{p|game}}\..\..|C:\a:b|{{p|game}}\run.exe|{{p|nope}}\x}}""",
}


class Backend(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.steam, self.home, lib = self.root / "Steam", self.root / "home", self.root / "lib2"
        self.game = lib / "steamapps/common/Test Game"
        for d in (self.steam / "steamapps", self.game / "SAVE", self.game / "linux", self.home / "Documents/Test",
                  self.steam / "userdata/11/100/remote", self.steam / "userdata/22/100/remote"):
            d.mkdir(parents=True)
        (self.home / "Documents/Test/settings.ini").write_text("x")
        (self.game / "run.exe").write_text("x")
        escaped = str(lib).replace("\\", "\\\\")
        (self.steam / "steamapps/libraryfolders.vdf").write_text(f'"0" {{ "path"\t\t"{escaped}" }}')
        for i in (100, 300):
            (lib / f"steamapps/appmanifest_{i}.acf").write_text('"installdir"\t\t"Test Game"')
        (lib / "steamapps/appmanifest_666.acf").write_text('"installdir"\t\t".."')
        self.requests, self.probed, self.offline = [], [], False
        self.load()

    def load(self):
        lua = self.lua = LuaRuntime(unpack_returned_tuples=True, encoding="utf-8")
        t = lua.table_from

        def lua_value(v):
            if isinstance(v, dict):
                return t({k: lua_value(x) for k, x in v.items()})
            return t([lua_value(x) for x in v]) if isinstance(v, list) else v

        def py_value(v):
            if not hasattr(v, "items"):
                return v
            items = dict(v.items())
            is_list = items and all(isinstance(k, int) for k in items)
            return [py_value(x) for x in items.values()] if is_list else {k: py_value(x) for k, x in items.items()}

        def probe(check):
            def run(path):
                self.probed.append(path)
                return check(path)
            return run

        def listing(path):
            return t([t({"name": e.name, "is_directory": e.is_dir()}) for e in sorted(os.scandir(path), key=lambda e: e.name)])

        def get(url, _options=None):
            if self.offline:
                return None, "offline"
            q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(url).query).items()}
            self.requests.append(q)
            if q["action"] == "query":
                body = {"query": {"search": [{"title": x} for x in reversed(WIKI) if q["srsearch"] in x]}}
            else:
                body = {"parse": {"wikitext": {"*": WIKI[q["page"]]}}}
            return t({"status": 200, "body": json.dumps(body)})

        def crash(_text):
            # Millennium 3.10.0's decoder takes the whole backend down on bad text, so it is never to be called.
            os.write(2, b"json.decode was called; this would crash the plugin\n")
            os._exit(3)

        env = {"USERPROFILE": str(self.home)}
        modules = {
            "fs": {"exists": probe(os.path.exists), "is_directory": probe(os.path.isdir), "list": listing,
                   "join": lambda *p: os.path.join(*p)},
            "utils": {"getenv": env.get, "url_encode": urllib.parse.quote,
                      "read_file": lambda p: Path(p).read_text() if os.path.isfile(p) else None},
            "http": {"get": get},
            "json": {"decode": crash, "encode": lambda v: json.dumps(py_value(v))},
            "logger": {k: (lambda _self, _msg: None) for k in ("info", "warn", "error")},
            "millennium": {"steam_path": lambda: str(self.steam).replace("\\", "/"), "ready": lambda: None},
        }
        for name, module in modules.items():
            lua.globals().package.loaded[name] = t(module)
        lua.globals().package.path = str(BACKEND / "?.lua").replace("\\", "/")
        self.entry = lua.execute((BACKEND / "main.lua").read_text(encoding="utf-8"))

    def folders(self, appid=100, name="Test Game", account="11"):
        return json.loads(self.lua.globals().get_data_folders(appid, name, account))

    def test_install_folder_in_second_library(self):
        get = self.lua.globals().get_install_folder
        self.assertEqual(Path(get(100)), self.game)
        for bad in (999, 666, -1, 1.5, "100"):
            self.assertEqual(get(bad), "")

    def test_engine_is_found_from_the_files(self):
        get = self.lua.globals().get_engine
        self.assertEqual([get(100), get(999), get("x")], ["", "", ""])
        for path, engine in (("a/Game/Content/Paks/x.pak", "unreal"), ("hl2/gameinfo.txt", "source"), ("in/UnityPlayer.dll", "unity"),
                             ("Old_Data/globalgamemanagers", "unity"), ("game/bin/win64/engine2.dll", "source2")):
            file = self.game / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("x")
            self.assertEqual(get(100), engine, path)
            shutil.rmtree(self.game / path.split("/")[0])

    def test_volume_only_reaches_the_games_own_programs_once(self):
        lua, level = self.lua, {}
        inside, beside = str(self.game / "bin/Run.exe"), str(self.game) + " 2\\x.exe"
        def each(visit):
            for path, name in ((inside, "a"), (beside, "b"), ("C:\\Windows\\x.exe", "c")):
                level.setdefault(name, 1.0)
                visit(path, name, lambda n=name: level[n], lambda value, n=name: level.update({n: value}) or True)
        lua.globals().package.loaded["volume"].windows = lambda: lua.table_from({"each": each})
        put = lambda *a: json.loads(lua.globals().set_game_volume(*a))
        self.assertEqual(put(100, 30, False), {"code": "ok", "changed": 1})
        self.assertEqual(level, {"a": 0.3, "b": 1.0, "c": 1.0})
        level["a"] = 0.8  # turned up by hand
        self.assertEqual(json.loads(lua.globals().get_game_volume(100)), {"code": "ok", "sounds": [{"name": "a", "percent": 80}]})
        self.assertEqual(json.loads(lua.globals().get_game_volume(999))["code"], "failed")
        self.assertEqual(put(100, 30, False)["changed"], 0)
        self.assertEqual(level["a"], 0.8)
        put(100, 0, True)
        self.assertEqual(level["a"], 0)
        for bad in ((999, 30), (100, 101), (100, -1), (100, "5"), (100, float("nan"))):
            self.assertEqual(put(*bad, False)["code"], "failed")

    def test_finds_saves_and_config(self):
        r = self.folders()
        self.assertEqual([Path(p) for p in r["saves"]], [self.game / "SAVE", self.steam / "userdata/11/100/remote"])
        self.assertEqual([Path(p) for p in r["configs"]], [self.home / "Documents/Test"])

    def test_unknown_account_lists_every_account(self):
        self.assertEqual(len(self.folders(account="")["saves"]), 3)

    def test_requires_exact_steam_id(self):
        self.assertEqual(self.folders(appid=10), {"status": "unlisted"})
        self.assertEqual(self.folders(appid=102)["status"], "ok")

    def test_trademark_signs_are_removed(self):
        self.assertEqual(self.folders(name="Test Game®™")["status"], "ok")
        self.assertEqual(self.requests[0]["srsearch"], "Test Game")

    def test_hostile_paths_are_never_opened_or_probed(self):
        r = self.folders(300, "Hostile")
        # A file resolves to the folder holding it, never to the file itself.
        self.assertEqual([Path(p) for p in r["saves"]], [self.game])
        self.assertFalse([p for p in self.probed if p.startswith("\\\\") or re.search(r"\\\.\.(\\|$)", p)])

    def test_caches_answers_but_not_failures(self):
        self.offline = True
        self.assertEqual(self.folders(), {"status": "error", "reason": "PCGamingWiki: offline"})
        self.offline = False
        self.assertEqual(self.folders()["status"], "ok")
        count = len(self.requests)
        self.folders()
        self.assertEqual(len(self.requests), count)

    def test_missing_name_falls_back_to_the_installed_game(self):
        manifest = self.game.parent.parent / "appmanifest_100.acf"
        manifest.write_text('"name"\t\t"Test Game"\n"installdir"\t\t"Test Game"')
        self.assertEqual(self.folders(name="")["status"], "ok")
        self.assertEqual(self.folders(appid=999, name="")["reason"], "game name unavailable")

    def test_crash_in_web_request_is_reported(self):
        self.lua.execute('package.loaded.http.get = function() error("boom") end')
        self.assertIn("boom", self.folders()["reason"])

    def test_entry_point_loads(self):
        self.entry["on_load"]()


if __name__ == "__main__":
    unittest.main()
