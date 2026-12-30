"""Runs the real storage code in LuaJIT with stand-ins for Millennium's modules, in a temporary folder."""
import json, os, tempfile, unittest
from pathlib import Path
from lupa.luajit21 import LuaRuntime

BACKEND = Path(__file__).resolve().parent.parent / "backend"
GOOD = json.dumps({"games": {}, "alerts": []})
NEWER = json.dumps({"games": {"1": {}}, "alerts": []})


class Storage(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.docs = self.home / "Documents"
        self.docs.mkdir()
        self.locked, self.no_write, self.no_rename = False, False, set()
        self.env = {"USERPROFILE": str(self.home)}
        lua = LuaRuntime(unpack_returned_tuples=True, encoding="utf-8")

        def read(p):
            return None if self.locked else Path(p).read_bytes().decode("utf-8") if os.path.isfile(p) else None

        def write(p, text):
            if self.no_write:
                Path(p).write_bytes(text.encode()[:5])  # as on a full disk
                return True
            Path(p).write_bytes(text.encode())
            return True

        def rename(a, b):
            if Path(b).suffix in self.no_rename:
                return None
            os.replace(a, b)
            return True

        def crash(_):
            os._exit(3)

        modules = {
            "fs": {"exists": os.path.exists, "is_directory": os.path.isdir, "rename": rename,
                   "create_directories": lambda p: not os.path.isdir(p) and (os.makedirs(p) or True)},
            "utils": {"getenv": self.env.get, "read_file": read, "write_file": write},
            "json": {"decode": crash},
        }
        for name, module in modules.items():
            lua.globals().package.loaded[name] = lua.table_from(module)
        lua.globals().package.path = str(BACKEND / "?.lua").replace("\\", "/")
        self.m = lua.execute((BACKEND / "storage.lua").read_text(encoding="utf-8"))
        self.file = self.docs / "Steam Achievement Alert" / "42.json"

    def load(self):
        r = self.m.load("42")
        return r if isinstance(r, tuple) else (r, None)

    def test_round_trip(self):
        self.assertEqual(self.load(), ("none", None))
        self.m.save("42", GOOD)
        self.assertEqual(self.load(), ("ok", GOOD))

    def test_damage_falls_back_to_the_older_copy(self):
        self.m.save("42", GOOD)
        self.m.save("42", NEWER)
        self.file.write_text("")
        self.assertEqual(self.load(), ("restored", GOOD))
        self.file.unlink()  # stopped between the two renames
        self.assertEqual(self.load(), ("restored", GOOD))

    def test_failed_write_leaves_the_record_alone(self):
        self.m.save("42", GOOD)
        self.no_write = True
        self.assertRaises(Exception, self.m.save, "42", NEWER)
        self.assertEqual(self.load(), ("ok", GOOD))

    def test_failed_last_step_still_loads(self):
        self.m.save("42", GOOD)
        self.no_rename = {".json"}
        self.assertRaises(Exception, self.m.save, "42", NEWER)
        self.assertEqual(self.load(), ("restored", GOOD))

    def test_locked_file_is_never_overwritten(self):
        self.m.save("42", GOOD)
        self.locked = True
        self.assertRaisesRegex(Exception, "unreadable", self.m.load, "42")
        self.assertRaisesRegex(Exception, "unreadable", self.m.save, "42", NEWER)
        self.locked = False
        self.assertEqual(self.load(), ("ok", GOOD))

    def test_refuses_bad_input(self):
        for account in ("", "..\\x", "1/2", None, 5):
            self.assertRaises(Exception, self.m.save, account, GOOD)
        for text in ("", "{", "[]", '{"games":{}}', GOOD + "x"):
            self.assertRaises(Exception, self.m.save, "42", text)

    def test_onedrive_documents(self):
        self.docs.rmdir()
        (self.home / "OD/Documents").mkdir(parents=True)
        self.env["OneDrive"] = str(self.home / "OD")
        self.m.save("42", GOOD)
        self.assertTrue((self.home / "OD/Documents/Steam Achievement Alert/42.json").exists())


unittest.main()
