import json, re, subprocess, tempfile, unittest
from pathlib import Path
import harness

class Scanner(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.steam, self.lib = self.root / "Steam", self.root / "lib2"
        self.library_list(self.steam, self.lib)
        self.manifest(self.steam, 10, "Installed")
        self.manifest(self.lib, 20, "Other Drive")
        self.file(self.steam, "common/installed/game.exe", 5)  # differs only in case
        self.file(self.lib, "common/Other Drive/game.exe", 5)
        self.file(self.steam, "common/Old Game/data/deep/a.pak", 1000)
        self.file(self.steam, "common/Old Game/b.txt", 24)
        self.file(self.steam, "common/Steamworks Shared/x", 1)
        self.file(self.steam, "common/Steam Controller Configs/x", 1)
        for i in (10, 20, 30):
            self.file(self.steam, f"shadercache/{i}/c.bin", i)
        for i in (10, 241100, 40):
            self.file(self.steam, f"workshop/content/{i}/1/m.vpk", i)
        self.file(self.steam, "downloading/50/part", 50)
        self.file(self.steam, "downloading/state_50_51.patch", 7)
        self.file(self.steam, "downloading/state_10_11.patch", 7)
        self.file(self.steam, "temp/60/part", 60)
        self.file(self.steam, "shadercache/not-a-number/x", 1)

    def library_list(self, *paths):
        apps = self.steam / "steamapps"
        apps.mkdir(parents=True, exist_ok=True)
        (apps / "libraryfolders.vdf").write_text("\n".join('"path"\t\t"%s"' % str(p).replace("\\", "\\\\") for p in paths))

    def manifest(self, library, appid, folder):
        self.file(library, f"appmanifest_{appid}.acf", 0).write_text(f'"installdir"\t\t"{folder}"')

    def file(self, library, name, size):
        path = library / "steamapps" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * size)
        return path

    def scan(self, **kw):
        found = harness.full_scan(harness.load(self.steam, **kw))
        return {(i["kind"], i.get("appid") or i["name"]): i for i in found.get("items", [])}, found.get("problems", [])

    def test_finds_only_leftovers_with_right_sizes(self):
        items, problems = self.scan()
        self.assertEqual({k: v["bytes"] for k, v in items.items()}, {
            ("game", "Old Game"): 1024, ("shader", 30): 30, ("workshop", 40): 40, ("download", 50): 57, ("download", 60): 60})
        self.assertEqual(items["game", "Old Game"]["files"], 2)
        self.assertEqual(problems, [])

    def test_missing_library_limits_the_scan(self):
        self.library_list(self.steam, self.root / "unplugged")
        items, problems = self.scan()
        self.assertEqual(set(items), {("game", "Old Game")})
        self.assertEqual(len(problems), 1)

    def test_unreadable_manifest_skips_that_library(self):
        self.file(self.lib, "common/Mystery/x", 1)
        items, problems = self.scan(unreadable=[self.lib / "steamapps/appmanifest_20.acf"])
        self.assertEqual(set(items), {("game", "Old Game")})
        self.assertEqual(len(problems), 1)

    def test_missing_library_list_is_reported(self):
        (self.steam / "steamapps/libraryfolders.vdf").unlink()
        items, problems = self.scan()
        self.assertEqual(set(items), {("game", "Old Game")})
        self.assertEqual(len(problems), 1)

    def test_links_are_not_followed(self):
        target = self.root / "elsewhere"
        target.mkdir()
        (target / "big").write_bytes(b"x" * 9999)
        common = self.steam / "steamapps/common"
        for link in (common / "Linked", common / "Old Game/data/loop"):
            subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], check=True, capture_output=True)
        items, _ = self.scan()
        self.assertTrue(items["game", "Linked"]["linked"])
        self.assertEqual((items["game", "Old Game"]["bytes"], items["game", "Old Game"]["skipped"]), (1024, 1))

    def test_old_scan_numbers_are_refused(self):
        g = harness.load(self.steam)
        first = json.loads(g.start_scan())["scan"]
        g.start_scan()
        self.assertIn("error", json.loads(g.measure_item(first, 1)))
        self.assertIn("error", json.loads(g.measure_item(first + 1, 999)))

    def test_only_the_recycle_module_can_change_files(self):
        for path in (harness.BACKEND / name for name in ("scanner.lua", "main.lua", "shaders.lua")):
            text = path.read_text(encoding="utf-8")
            used = set(re.findall(r"\bfs\.(\w+)", text))
            self.assertLessEqual(used, {"is_directory", "is_symlink", "list", "join", "canonical", "file_size", "last_write_time"})
            self.assertNotIn("ffi.", text)
            self.assertIsNone(re.search(r"\b(os|io)\.|write_file|append_file|utils\.exec|require\(\"http\"\)", text))

if __name__ == "__main__":
    unittest.main()
