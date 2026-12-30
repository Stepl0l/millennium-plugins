"""Remove tests. All but the last replace the Recycle Bin with a pretend one."""
import json, os, shutil, subprocess, unittest, uuid
from pathlib import Path
import harness
from test_scanner import Scanner

FAKE = """
local calls, recycle = { count = 0 }, require("recycle")
local real = recycle.move
recycle.move = function(paths, bytes)
    return real(paths, bytes, {
        limit = function() if LIMIT then return LIMIT end return nil, WHY end,
        contents = function() if USED then return USED, 5 + (ADDED and calls.count or 0) end end,
        recycle = function(list) calls.count = calls.count + #list; for _, p in ipairs(list) do DELETE(p) end return true end,
    })
end
"""

class Remove(Scanner):
    def start(self, limit=10**9, used=0, why=None, added=True, delete=None):
        g = harness.load(self.steam)
        self.moved = []
        def fake_delete(path):
            self.moved.append(path)
            (delete or (lambda p: shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)))(path)
        g.LIMIT, g.WHY, g.USED, g.ADDED, g.DELETE = limit, why, used, added, fake_delete
        g.load(FAKE)()
        found = harness.full_scan(g)
        self.items = {(i["kind"], i.get("appid") or i["name"]): i for i in found["items"]}
        self.number = found["scan"]
        return g

    def remove(self, g, key=("game", "Old Game")):
        return json.loads(g.remove_item(self.number, self.items[key]["id"]))["code"]

    def test_moves_only_the_chosen_item_once(self):
        g = self.start()
        self.assertEqual(self.remove(g), "ok")
        self.assertEqual(self.moved, [self.items["game", "Old Game"]["paths"][0]])
        self.assertEqual(self.remove(g), "changed")
        self.assertEqual(self.remove(g, ("download", 50)), "ok")
        self.assertEqual(len(self.moved), 3)
        self.assertTrue((self.steam / "steamapps/common/installed/game.exe").exists())

    def test_refuses_when_the_bin_would_not_keep_it(self):
        for kw, code in (({"limit": 1024}, "too-big"), ({"limit": 2000, "used": 1000}, "bin-full"),
                         ({"limit": None, "why": "bin-off"}, "bin-off"), ({"used": None}, "bin-unknown")):
            g = self.start(**kw)
            self.assertEqual((self.remove(g), self.moved), (code, []))

    def test_refuses_if_the_game_was_installed_since_the_scan(self):
        g = self.start()
        self.manifest(self.steam, 70, "Old Game")
        self.assertEqual((self.remove(g), self.moved), ("changed", []))

    def test_refuses_if_contents_changed_since_the_scan(self):
        g = self.start()
        self.file(self.steam, "common/Old Game/new.sav", 1)
        self.assertEqual((self.remove(g), self.moved), ("changed", []))

    def test_refuses_links_unmeasured_and_unknown_items(self):
        target = self.root / "elsewhere"
        target.mkdir()
        subprocess.run(["cmd", "/c", "mklink", "/J", str(self.steam / "steamapps/common/Linked"), str(target)], check=True, capture_output=True)
        g = self.start()
        self.assertEqual(self.remove(g, ("game", "Linked")), "changed")
        self.number = json.loads(g.start_scan())["scan"]
        self.assertEqual(self.remove(g), "changed")
        self.assertEqual(json.loads(g.remove_item(self.number, 999))["code"], "changed")
        self.assertEqual(self.moved, [])

    def test_failures_are_never_reported_as_success(self):
        self.assertEqual(self.remove(self.start(delete=lambda p: None)), "in-use")
        self.assertEqual(self.remove(self.start(added=False)), "not-confirmed")

    def test_real_recycle_bin(self):
        """Recycles a small throwaway folder, checks it is intact in the bin, then clears only that entry."""
        name = f"Leftover test é ' & {uuid.uuid4().hex}"
        self.file(self.steam, f"common/{name}/inner/save.dat", 321)
        g = harness.load(self.steam)
        found = harness.full_scan(g)
        item = next(i for i in found["items"] if i["name"] == name)
        self.assertEqual(json.loads(g.remove_item(found["scan"], item["id"]))["code"], "ok")
        self.assertFalse(os.path.exists(item["paths"][0]))
        bin_root = Path(item["paths"][0][:3]) / "$Recycle.Bin"
        entries = []
        for user in bin_root.iterdir():
            try:
                entries += [i for i in user.glob("$I*") if name.encode("utf-16-le") in i.read_bytes()]
            except OSError:
                pass  # another account's bin
        self.assertEqual(len(entries), 1)
        data = entries[0].with_name("$R" + entries[0].name[2:])
        self.assertEqual((data / "inner/save.dat").stat().st_size, 321)
        shutil.rmtree(data)
        entries[0].unlink()

if __name__ == "__main__":
    unittest.main()
