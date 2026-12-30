"""Runs the compiled-from-source Lua backend with stand-ins for Millennium's modules, in a temporary folder.
The Recycle Bin is a pretend one."""
import json, os, tempfile, unittest
from pathlib import Path
from lupa.luajit21 import LuaRuntime

BACKEND = Path(__file__).resolve().parent.parent / "backend"
LINE = json.dumps({"id": "a", "app": 1, "game": "Ünï", "kind": "played", "seconds": 5}, ensure_ascii=False)
FAKE_BIN = """
local recycle, items = require("recycle"), 5
local real = recycle.move
recycle.move = function(paths, bytes)
    return real(paths, bytes, {
        limit = function() if LIMIT then return LIMIT end return nil, "bin-off" end,
        contents = function() return 0, items end,
        recycle = function(list) for _, p in ipairs(list) do DELETE(p); items = items + 1 end return true end,
    })
end
"""

class Backend(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve(); (self.home / "Documents").mkdir()
        self.root = self.home / "Documents/Steam Playtime History"; self.folder = self.root / "Account 5"
        self.locked, self.broken_writes, self.gone = set(), False, []
        lua = self.lua = LuaRuntime(unpack_returned_tuples=True, encoding="latin-1")
        t = lua.table_from
        enc = lambda s: s.encode("latin-1")  # Lua strings are bytes
        path = lambda p: enc(p).decode("utf-8")
        def py(v):
            return {py(k): py(x) for k, x in v.items()} if hasattr(v, "items") else enc(v).decode("utf-8") if isinstance(v, str) else v
        def read(p):
            p = path(p)
            return None if p in self.locked or not os.path.isfile(p) else Path(p).read_bytes().decode("latin-1")
        def write(p, text, mode="wb"):
            if path(p) in self.locked: return None
            with open(path(p), mode) as f: f.write(enc(text)[:3] if self.broken_writes else enc(text))
            return True
        def rename(a, b):
            if path(b) in self.locked: return None, "locked"
            os.replace(path(a), path(b)); return True
        def folders(p):
            new = not os.path.isdir(path(p)); os.makedirs(path(p), exist_ok=True); return new
        modules = {
            "fs": {"exists": lambda p: os.path.exists(path(p)), "is_directory": lambda p: os.path.isdir(path(p)), "create_directories": folders, "rename": rename,
                   "file_size": lambda p: os.path.getsize(path(p)) if os.path.isfile(path(p)) else None,
                   "list": lambda p: t([t({"name": e.name.encode().decode("latin-1"), "is_directory": e.is_dir()}) for e in os.scandir(path(p))])},
            "utils": {"getenv": {"USERPROFILE": str(self.home)}.get, "read_file": read, "write_file": write, "append_file": lambda p, x: write(p, x, "ab")},
            "json": {"encode": lambda v: json.dumps(py(v))},
            "logger": {k: (lambda _s, _m: None) for k in ("info", "warn", "error")},
            "millennium": {"ready": lambda: None},
        }
        for name, module in modules.items(): lua.globals().package.loaded[name] = t(module)
        lua.globals().package.path = str(BACKEND / "?.lua").replace("\\", "/")
        def delete(p): self.gone.append(Path(path(p)).name); os.remove(path(p))
        g = lua.globals(); g.LIMIT, g.DELETE = 10**9, delete
        lua.execute(FAKE_BIN); lua.execute((BACKEND / "main.lua").read_text(encoding="utf-8"))

    def call(self, name, *args):
        return json.loads(self.lua.globals()[name](*[a.encode().decode("latin-1") if isinstance(a, str) else a for a in args]))

    def code(self, *args): return self.call(*args)["code"]

    def test_first_day(self):
        r = self.call("load_history", "5")
        self.assertEqual((r["code"], r["history"], r["state_code"], r["folder"]), ("ok", "", "none", str(self.root)))
        self.assertFalse(self.root.exists())

    def test_round_trip_over_two_years(self):
        self.assertEqual(self.code("append_history", "5", 2027, LINE), "ok")
        self.assertEqual(self.code("append_history", "5", 2026, LINE + "\n" + LINE), "ok")
        self.assertEqual(self.code("append_history", "5", 2026, LINE), "ok")
        self.assertEqual((self.folder / "history 2026.jsonl").read_text("utf-8"), (LINE + "\n") * 3)
        self.assertEqual(self.call("load_history", "5")["history"].split(), "\n".join([LINE] * 4).split())
        self.assertEqual(self.call("load_history", "6")["history"], "")

    def test_a_cut_off_line_does_not_spoil_the_next(self):
        self.folder.mkdir(parents=True); f = self.folder / "history 2026.jsonl"
        f.write_bytes(LINE.encode()[:33])
        self.assertEqual(self.code("append_history", "5", 2026, LINE), "ok")
        self.assertEqual(f.read_text("utf-8").split("\n")[1:], [LINE, ""])

    def test_damaged_bytes_reach_the_menu_as_question_marks(self):
        self.folder.mkdir(parents=True)
        (self.folder / "history 2026.jsonl").write_bytes(LINE.encode() + b"\n\xff\xfe\0\xc3\xed\xa0\x80\xf0\x9f\x8e\xae ok\n")
        self.assertEqual(self.call("load_history", "5")["history"], LINE + "\n?????" + "??" + "🎮 ok\n")

    def test_small_files_survive_damage(self):
        for save, name, key in (("save_state", "recorder state", "state"), ("save_playing", "playing now", "playing")):
            f = self.folder / f"{name}.json"
            self.assertEqual(self.code(save, "5", '{"a":1}'), "ok"); self.assertEqual(self.code(save, "5", '{"a":2}'), "ok")
            self.assertEqual(self.call("load_history", "5")[key], '{"a":2}')
            Path(str(f) + ".new").write_text('{"a":3}'); f.write_text('{"a"')   # stopped between the two copies
            self.assertEqual(self.call("load_history", "5")[key], '{"a":3}')
            Path(str(f) + ".new").write_text(""); r = self.call("load_history", "5")
            self.assertEqual(r.get(key), None)
            self.assertEqual(self.code(save, "5", '{"a":4}'), "ok")
            self.assertEqual((self.folder / f"{name} (damaged).json").read_text(), '{"a"')
        f.write_text(""); self.assertEqual(self.code("load_history", "5"), "ok")

    def test_a_file_that_cannot_be_read_is_never_overwritten(self):
        self.code("append_history", "5", 2026, LINE); self.code("save_state", "5", "{}")
        f = self.folder / "history 2026.jsonl"; before = f.read_bytes(); self.locked = {str(f)}
        self.assertEqual(self.code("load_history", "5"), "unreadable")
        self.assertEqual(self.code("append_history", "5", 2026, LINE), "unreadable")
        self.assertEqual(f.read_bytes(), before)
        self.locked = {str(self.folder / "recorder state.json")}
        self.assertEqual(self.code("save_state", "5", "{}"), "unreadable")

    def test_a_full_disk_is_reported_and_keeps_the_old_state(self):
        self.code("save_state", "5", '{"a":1}'); self.broken_writes = True
        self.assertEqual(self.code("save_state", "5", '{"a":2}'), "failed")
        self.assertEqual(self.code("append_history", "5", 2026, LINE), "failed")
        self.assertEqual(self.code("export_csv", "Game,1"), "failed")
        self.assertEqual(self.call("load_history", "5")["state"], '{"a":1}')

    def test_refuses_bad_input(self):
        for account in ("", "..", "5\\..", "x", "1" * 30): self.assertEqual(self.code("load_history", account), "failed")
        for args in ((2026, ""), (2026, "{"), (2026.5, LINE), (1, LINE), (2026, "{" + "x" * 5000)):
            self.assertEqual(self.code("append_history", "5", *args), "invalid")
        self.assertEqual(self.code("save_state", "5", ""), "invalid")
        self.assertFalse(self.root.exists())

    def test_exports_never_replace_each_other(self):
        names = [self.call("export_csv", "\ufeffGame,é\r\n")["name"] for _ in range(3)]
        self.assertEqual(len(set(names)), 3); self.assertTrue(names[1].endswith(" (2).csv"))
        self.assertEqual((self.root / names[0]).read_bytes(), "\ufeffGame,é\r\n".encode())

    def test_delete_takes_only_this_accounts_history(self):
        self.assertEqual(self.code("delete_history", "5"), "ok")
        for account in "56":
            self.code("append_history", account, 2026, LINE); self.code("save_state", account, "{}"); self.code("save_playing", account, "{}")
        csv = self.call("export_csv", "x")["name"]; (self.folder / "my notes.txt").write_text("mine")
        self.lua.globals().LIMIT = None
        self.assertEqual((self.code("delete_history", "5"), self.gone), ("bin-off", []))
        self.lua.globals().LIMIT = 10**9
        self.assertEqual(self.code("delete_history", "5"), "ok")
        self.assertEqual(sorted(self.gone), ["history 2026.jsonl", "playing now.json", "recorder state.json"])
        self.assertTrue((self.root / csv).exists() and (self.folder / "my notes.txt").exists())
        self.assertEqual(self.call("load_history", "6")["state"], "{}")
        self.assertEqual(self.call("load_history", "5")["history"], "")

if __name__ == "__main__":
    unittest.main()
