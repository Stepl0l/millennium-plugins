"""Shader cache tests, in temporary folders. The Recycle Bin and Steam's registry records are pretend,
except in the last tests. Checking whether a file is in use is always the real Windows check."""
import json, os, re, shutil, subprocess, unittest, uuid
from pathlib import Path
import harness
from test_scanner import Scanner as Base

FAKE = """
local recycle = require("recycle")
local real, binned = recycle.windows(), 0
local fake = {
    limit = function() if LIMIT then return LIMIT end return nil, WHY end,
    contents = function() return USED, 5 + binned end,
    recycle = function(list)
        for _, p in ipairs(list) do if DELETE(p) and not SILENT then binned = binned + 1 end end
        return true
    end,
    steam_number = function(path, name) return REGISTRY(path, name) end,
    is_free = real.is_free,
}
if FAKE_BIN then recycle.windows = function() return fake end else real.steam_number = fake.steam_number end
"""

class Shaders(unittest.TestCase):
    library_list, manifest, file = Base.library_list, Base.manifest, Base.file

    def setUp(self):
        Base.setUp(self)
        self.file(self.lib, "shadercache/10/deep/er/c.bin", 700)  # game 10 is installed in the other library
        self.file(self.steam, "shadercache/020/c.bin", 1)         # not how Steam writes an ID
        self.file(self.steam, "shadercache/30x/c.bin", 1)
        self.local = self.root / "Local"
        self.put("NVIDIA/DXCache/a.nvph", 100)
        self.put("NVIDIA/DXCache/b.bin", 200)
        self.put("NVIDIA/DXCache/b.toc", 20)
        self.put("D3DSCache/one/x.idx", 1000)
        self.put("D3DSCache/one/y.val", 1000)
        self.put("D3DSCache/two/x.idx", 3000)
        self.put("NVIDIA/Other/keep.txt", 9)
        self.put("Documents/keep.txt", 9)
        self.registry = {("", "RunningAppID"): 0}
        self.moved = []

    def put(self, name, size):
        path = self.local / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * size)
        return path

    def start(self, limit=10**9, used=0, why=None, silent=False, delete=None, fake_bin=True, **kw):
        g = self.g = harness.load(self.steam, local=self.local, **kw)
        def fake_delete(path):
            if delete and delete(path) is False:
                return False
            self.moved.append(path)
            shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
            return True
        g.LIMIT, g.WHY, g.USED, g.SILENT, g.DELETE, g.FAKE_BIN = limit, why, used, silent, fake_delete, fake_bin
        g.REGISTRY = lambda path, name: self.registry.get((path, name))
        g.load(FAKE)()
        found = json.loads(g.start_shader_scan())
        self.number, self.problems, self.items = found["scan"], found.get("problems", []), {}
        for item in found.get("items", []):
            while not item.get("linked") and not item.get("done"):
                item.update(json.loads(g.measure_shader_cache(self.number, item["id"])))
            self.items[(item["appid"], Path(item["library"]).name) if item["kind"] == "game" else item["name"]] = item
        return g

    def clear(self, key):
        return json.loads(self.g.clear_shader_cache(self.number, self.items[key]["id"]))

    def snapshot(self):
        return {p: p.stat().st_size for p in self.root.rglob("*") if p.is_file()}

    G10, NV, D3D = (10, "Steam"), "NVIDIA DirectX cache", "Windows DirectX cache"

    def test_lists_installed_games_and_driver_caches_with_sizes(self):
        self.start()
        self.assertEqual({k: v["bytes"] for k, v in self.items.items()},
                         {(10, "Steam"): 10, (20, "Steam"): 20, (10, "lib2"): 700, self.NV: 320, self.D3D: 5000})
        self.assertEqual(self.problems, [])

    def test_no_folder_is_listed_both_here_and_as_a_leftover(self):
        g = self.start()
        leftovers = {p for i in harness.full_scan(g)["items"] for p in i["paths"]}
        self.assertTrue(any("shadercache" in p for p in leftovers))
        self.assertEqual(leftovers & {i["folder"] for i in self.items.values()}, set())

    def test_game_names_come_from_steams_records(self):
        self.file(self.steam, "appmanifest_10.acf", 0).write_text('"name"\t\t"Test Gäme"\n"StateFlags"\t\t"4"\n"installdir"\t\t"Installed"', encoding="utf-8")
        self.start()
        self.assertEqual((self.items[self.G10]["name"], self.items[20, "Steam"]["name"]), ("Test Gäme", "App 20"))

    def test_clears_one_game_and_touches_nothing_else(self):
        self.start()
        before = self.snapshot()
        self.assertEqual(self.clear(self.G10), {"code": "ok", "files": 1, "bytes": 10})
        self.assertEqual(self.moved, [self.items[self.G10]["folder"]])
        gone = set(before) - set(self.snapshot())
        self.assertEqual(gone, {self.steam / "steamapps/shadercache/10/c.bin"})
        self.assertEqual(self.clear(self.G10)["code"], "changed")

    def test_driver_cache_loses_files_but_keeps_folders(self):
        self.start()
        self.assertEqual(self.clear(self.D3D), {"code": "ok", "files": 3, "bytes": 5000, "busy_files": 0, "busy_bytes": 0})
        self.assertTrue((self.local / "D3DSCache/one").is_dir())
        self.assertTrue((self.local / "NVIDIA/DXCache/a.nvph").exists())
        self.assertTrue((self.local / "NVIDIA/Other/keep.txt").exists())
        self.assertEqual(self.clear(self.D3D)["code"], "empty")

    def test_driver_files_in_use_are_left_with_their_partners(self):
        self.start()
        with open(self.local / "NVIDIA/DXCache/b.toc", "rb"), open(self.local / "D3DSCache/one/x.idx", "rb"):
            self.assertEqual(self.clear(self.NV), {"code": "ok", "files": 1, "bytes": 100, "busy_files": 2, "busy_bytes": 220})
            self.assertEqual(self.clear(self.D3D), {"code": "ok", "files": 1, "bytes": 3000, "busy_files": 2, "busy_bytes": 2000})
            self.assertEqual(self.clear(self.NV)["code"], "busy")
        self.assertEqual(self.clear(self.NV)["files"], 2)

    def test_game_cache_in_use_is_left_whole(self):
        self.file(self.steam, "shadercache/10/other.bin", 5)
        self.start()
        with open(self.steam / "steamapps/shadercache/10/c.bin", "rb"):
            self.assertEqual((self.clear(self.G10)["code"], self.moved), ("busy", []))

    def test_refuses_while_running_or_updating(self):
        def flags(n):
            self.file(self.steam, "appmanifest_10.acf", 0).write_text(f'"StateFlags"\t\t"{n}"\n"installdir"\t\t"Installed"')
        key = "\\Apps\\10"
        for registry, n, game, driver in (({("", "RunningAppID"): 10}, 4, "game-running", "any-running"),
                                          ({("", "RunningAppID"): 0, (key, "Running"): 1}, 4, "game-running", "any-running"),
                                          ({("", "RunningAppID"): 0, (key, "Updating"): 1}, 4, "game-updating", None),
                                          ({("", "RunningAppID"): 0}, 4 + 64, "game-running", "any-running"),
                                          ({("", "RunningAppID"): 0}, 2 + 1024, "game-updating", None),
                                          ({}, 4, "steam-unknown", "steam-unknown")):
            flags(n)
            self.registry = registry
            self.start()
            self.assertEqual(self.clear(self.G10)["code"], game)
            if driver:
                self.assertEqual(self.clear(self.NV)["code"], driver)
            self.assertEqual(self.moved, [])
        self.registry = {("", "RunningAppID"): 20}
        self.start()
        self.assertEqual(self.clear(self.G10)["code"], "ok")  # another game running does not matter

    def test_refuses_when_the_bin_would_not_keep_it(self):
        for kw, code in (({"limit": 2000}, "too-big"), ({"limit": 6000, "used": 2000}, "bin-full"), ({"limit": None, "why": "bin-off"}, "bin-off")):
            self.start(**kw)
            self.assertEqual((self.clear(self.D3D)["code"], self.moved), (code, []))

    def test_links_are_never_followed(self):
        target = self.root / "elsewhere"
        target.mkdir()
        (target / "precious").write_bytes(b"x" * 99)
        def link(path):
            subprocess.run(["cmd", "/c", "mklink", "/J", str(path), str(target)], check=True, capture_output=True)
        link(self.steam / "steamapps/shadercache/10/inner")
        shutil.rmtree(self.steam / "steamapps/shadercache/20")
        link(self.steam / "steamapps/shadercache/20")
        link(self.local / "NVIDIA/DXCache/inner")
        link(self.local / "NVIDIA/GLCache")
        link(self.local / "AMD")
        (target / "DxCache").mkdir()
        (target / "DxCache/precious").write_bytes(b"x")
        self.start()
        for key in ((20, "Steam"), "NVIDIA OpenGL cache", "AMD DirectX cache"):
            self.assertTrue(self.items[key]["linked"])
            self.assertEqual(self.clear(key)["code"], "links")
        self.assertEqual(self.clear(self.G10)["code"], "links")
        self.assertEqual(self.moved, [])
        self.assertEqual(self.clear(self.NV)["files"], 3)
        self.assertTrue((target / "precious").exists() and (target / "DxCache/precious").exists())

    def test_folder_swapped_for_a_link_after_the_check(self):
        self.start()
        folder, target = self.steam / "steamapps/shadercache/10", self.root / "elsewhere"
        shutil.move(folder, target)
        subprocess.run(["cmd", "/c", "mklink", "/J", str(folder), str(target)], check=True, capture_output=True)
        self.assertEqual((self.clear(self.G10)["code"], self.moved), ("links", []))

    def test_uninstalled_or_unknown_or_old_items_are_refused(self):
        g = self.start()
        (self.steam / "steamapps/appmanifest_10.acf").unlink()
        self.assertEqual(self.clear(self.G10)["code"], "changed")
        self.assertEqual(json.loads(g.clear_shader_cache(self.number, 999))["code"], "changed")
        self.assertEqual(json.loads(g.clear_shader_cache(self.number + 1, 1))["code"], "changed")
        g.start_shader_scan()
        self.assertEqual(self.clear(self.NV)["code"], "changed")
        self.assertIn("error", json.loads(g.measure_shader_cache(self.number, 1)))
        self.assertEqual(self.moved, [])

    def test_failures_are_never_reported_as_success(self):
        self.start(delete=lambda p: False)
        self.assertEqual(self.clear(self.G10)["code"], "in-use")
        self.assertEqual(self.clear(self.NV)["code"], "in-use")
        self.start(silent=True)
        self.assertEqual(self.clear(self.NV)["code"], "not-confirmed")
        self.start(delete=lambda p: not p.endswith("y.val"))
        reply = self.clear(self.D3D)
        self.assertEqual((reply["code"], reply["files"], reply["busy_files"]), ("not-confirmed", 2, 1))

    def test_many_files_and_a_second_batch_that_stops(self):
        for i in range(100):
            self.put(f"NVIDIA/GLCache/{i:03}.bin", 1)
        self.start(delete=lambda p: not (p.endswith(".bin") and len(self.moved) >= 40))
        reply = self.clear("NVIDIA OpenGL cache")
        self.assertEqual((reply["code"], reply["files"], reply["busy_files"]), ("stopped", 40, 40))
        self.start()
        self.assertEqual((self.clear("NVIDIA OpenGL cache")["files"], self.clear("NVIDIA OpenGL cache")["code"]), (60, "empty"))

    def test_missing_local_folder_is_fine(self):
        self.local = None
        self.start()
        self.assertEqual(len(self.items), 3)

    def test_versions_match(self):
        root = harness.BACKEND.parent
        found = {re.search(p, (root / f).read_text(encoding="utf-8")).group(1) for f, p in (
            ("millennium.toml", r'version = "([\d.]+)"'), ("backend/main.lua", r'VERSION = "([\d.]+)"'), ("frontend/version.ts", r"VERSION = '([\d.]+)'"))}
        self.assertEqual(found, {harness.load(self.steam).get_version()})

    def test_real_recycle_bin(self):
        """Clears a throwaway driver cache for real, with one file in use, then removes only those entries from the bin."""
        mark = uuid.uuid4().hex
        shutil.rmtree(self.local / "NVIDIA/DXCache")
        for name, size in (("a", 111), ("b", 222), ("c", 333)):
            self.put(f"NVIDIA/DXCache/{mark}-{name}.nvph", size)
        self.start(fake_bin=False)
        with open(self.local / f"NVIDIA/DXCache/{mark}-b.nvph", "rb"):
            reply = self.clear(self.NV)
        entries = []
        for user in (Path(self.root.anchor) / "$Recycle.Bin").iterdir():
            try:
                entries += [i for i in user.glob("$I*") if mark.encode("utf-16-le") in i.read_bytes()]
            except OSError:
                pass  # another account's bin
        sizes = set()
        for entry in entries:
            data = entry.with_name("$R" + entry.name[2:])
            sizes.add(data.stat().st_size)
            data.unlink()
            entry.unlink()
        self.assertEqual(reply, {"code": "ok", "files": 2, "bytes": 444, "busy_files": 1, "busy_bytes": 222})
        self.assertEqual(sizes, {111, 333})
        self.assertEqual([p.name for p in (self.local / "NVIDIA/DXCache").iterdir()], [f"{mark}-b.nvph"])

if __name__ == "__main__":
    unittest.main()
