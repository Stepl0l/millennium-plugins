"""Backup and restore tests. Every file involved is in a temporary folder."""
import json, os, shutil, subprocess, unittest, zlib
from pathlib import Path
import test_backend as base

class Backup(base.Backend):
    def setUp(self):
        super().setUp()
        self.saves, self.remote = self.game / "SAVE", self.steam / "userdata/11/100/remote"
        self.write(self.saves / "slot1.sav", "one")
        self.write(self.saves / "deep/er/slot2.sav", "two!")
        self.write(self.remote / "cloud.dat", "cloud")
        self.write(self.remote.parent / "remotecache.vdf", "steam's own")
        self.settings = self.home / "Documents/Test"
        self.write(self.settings / "settings.ini", "cfg")
        self.root_dir = self.home / "Documents/Game Toolkit Backups"
        self.clock = [1_800_000_000]
        self.attach()

    def write(self, path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def attach(self):
        g, t = self.lua.globals(), self.lua.table_from
        def attempt(work):
            def run(*args):
                try:
                    work(*args)
                    return True
                except OSError as error:
                    return None, str(error)
            return run
        def listing(path):
            try:
                return t([t({"name": e.name, "is_directory": e.is_dir(), **({} if e.is_dir() else {"size": e.stat().st_size})}) for e in os.scandir(path)])
            except OSError as error:
                return None, str(error)
        def rename(a, b):
            if self.locked and os.path.normcase(a) == os.path.normcase(str(self.locked)): raise OSError("in use")
            os.rename(a, b)
        def copy(a, b):
            shutil.copy2(a, b)
            self.on_copy(a, b)
        def make_folders(path):
            # Like Millennium: false when the folder already exists, and false plus a message on an error.
            if os.path.isdir(path): return False
            try: os.makedirs(path)
            except OSError as error: return False, str(error)
            return True
        self.readings = 0
        def jittery_time(path):
            # Like Millennium: two readings of the same untouched file can differ by a second.
            self.readings += 1
            return int(os.path.getmtime(path)) + self.readings % 2
        self.locked, self.on_copy, self.available = None, lambda a, b: None, 10**12
        for k, v in {"is_symlink": os.path.islink, "canonical": os.path.realpath, "list": listing,
                     "file_size": lambda p: os.path.getsize(p) if os.path.isfile(p) else None,
                     "last_write_time": jittery_time, "rename": attempt(rename), "copy": attempt(copy),
                     "create_directories": make_folders,
                     "remove": attempt(lambda p: os.remove(p)),
                     "remove_all": lambda p: (shutil.rmtree(p), 1)[1] if os.path.isdir(p) else 0,
                     "space_info": lambda p: t({"available": self.available})}.items():
            g.package.loaded.fs[k] = v
        env = {"USERPROFILE": str(self.home), "APPDATA": str(self.home / "AppData/Roaming")}
        for k, v in {"getenv": env.get, "hash": lambda s: float(zlib.crc32(s.encode()) * -2.0**31), "time": lambda: self.clock[0],
                     "write_file": attempt(lambda p, s: Path(p).write_text(s, encoding="utf-8")),
                     "read_file": lambda p: Path(p).read_text(encoding="utf-8") if os.path.isfile(p) else None}.items():
            g.package.loaded.utils[k] = v
        g.STAMP = lambda: self.clock[0]
        self.lua.execute('local real = os.date; os.date = function(f) return real("!" .. f, STAMP()) end')

    def save(self, reason="manual", appid=100, name="Test Game", account="11"):
        self.clock[0] += 60
        return json.loads(self.lua.globals().backup_saves(appid, name, account, reason))["code"]

    def backups(self):
        return json.loads(self.lua.globals().list_backups(100, "Test Game")).get("backups", [])

    def restore(self, id):
        self.clock[0] += 60
        return json.loads(self.lua.globals().restore_backup(100, "Test Game", id))["code"]

    def snapshot(self, folder):
        return {str(p.relative_to(folder)): p.read_text() for p in Path(folder).rglob("*") if p.is_file()}

    def no_litter(self):
        return not [p for p in self.root.rglob("*") if p.name.endswith((".toolkit-new", ".toolkit-old", ".partial"))]

    def test_backs_up_saves_but_not_steams_cloud_records(self):
        self.assertEqual(self.save(), "ok")
        [b] = self.backups()
        self.assertEqual((b["files"], b["bytes"], b["reason"]), (4, 15, "manual"))
        names = {p.name for p in self.root_dir.rglob("*") if p.is_file()}
        self.assertEqual(names, {"slot1.sav", "slot2.sav", "cloud.dat", "settings.ini", "backup.json", "times.txt"})

    def test_same_size_change_is_a_new_backup(self):
        self.save()
        self.write(self.saves / "slot1.sav", "two")
        os.utime(self.saves / "slot1.sav", (1_900_000_000, 1_900_000_000))
        self.assertEqual(self.save(), "ok")

    def test_folder_that_cannot_be_created_reports_why(self):
        self.write(self.root_dir, "a file is in the way")
        reply = json.loads(self.lua.globals().backup_saves(100, "Test Game", "11", "manual"))
        self.assertEqual(reply["code"], "failed")
        self.assertIn("cannot create folder", reply["detail"])

    def test_damaged_files_do_not_stop_backups(self):
        for text in ("", " ", '{"a":', "[1,", "nonsense"):
            self.write(self.root_dir / "chosen folders.json", text)
            self.assertIn(self.save(), ("ok", "unchanged"))
            self.write(next(self.root_dir.rglob("backup.json")), text)
            self.assertEqual(self.backups(), [])
            shutil.rmtree(self.root_dir)

    def test_skips_when_nothing_changed(self):
        self.assertEqual([self.save("before"), self.save("after"), self.save()], ["ok", "unchanged", "unchanged"])
        self.write(self.saves / "slot1.sav", "changed")
        self.assertEqual(self.save("after"), "ok")

    def test_keeps_ten_automatic_backups_and_every_manual_one(self):
        self.save("manual")
        for i in range(13):
            self.write(self.saves / "slot1.sav", "x" * (i + 10))
            self.assertEqual(self.save("after"), "ok")
        kinds = [b["reason"] for b in self.backups()]
        self.assertEqual((kinds.count("after"), kinds.count("manual")), (10, 1))
        self.assertEqual(self.backups()[0]["bytes"], 22 + 9 + 3)

    def test_restore_brings_back_exact_files_and_keeps_current_ones(self):
        old = self.snapshot(self.saves)
        self.save()
        first = self.backups()[0]["id"]
        self.write(self.saves / "slot1.sav", "newer progress")
        self.write(self.saves / "slot3.sav", "extra")
        newer = self.snapshot(self.saves)
        self.assertEqual(self.restore(first), "ok")
        self.assertEqual(self.snapshot(self.saves), old)
        self.assertEqual((self.remote.parent / "remotecache.vdf").read_text(), "steam's own")
        self.assertTrue(self.no_litter())
        safety = self.backups()[0]
        self.assertEqual(safety["reason"], "restore")
        self.assertEqual(self.restore(safety["id"]), "ok")
        self.assertEqual(self.snapshot(self.saves), newer)

    def test_restore_works_after_the_saves_are_gone(self):
        old = self.snapshot(self.saves)
        self.save()
        shutil.rmtree(self.saves)
        self.assertEqual(self.restore(self.backups()[0]["id"]), "ok")
        self.assertEqual(self.snapshot(self.saves), old)

    def test_uninstall_wipes_saves_then_reinstall_and_restore(self):
        old = self.snapshot(self.saves), self.snapshot(self.remote)
        self.save()
        manifest = self.game.parent.parent / "appmanifest_100.acf"
        text = manifest.read_text()
        manifest.unlink()
        shutil.rmtree(self.game)
        shutil.rmtree(self.remote)
        shutil.rmtree(self.settings)
        self.assertEqual(len(self.backups()), 1)
        self.assertEqual(self.save("after"), "no-saves")
        manifest.write_text(text)
        self.write(self.game / "game.exe", "reinstalled")
        self.write(self.saves / "slot1.sav", "brand new game")
        self.assertEqual(self.restore(self.backups()[0]["id"]), "ok")
        self.assertEqual((self.snapshot(self.saves), self.snapshot(self.remote)), old)
        self.assertEqual((self.game / "game.exe").read_text(), "reinstalled")

    def test_restore_while_uninstalled_still_protects_steam(self):
        self.save()
        (self.game.parent.parent / "appmanifest_100.acf").unlink()
        info = next(self.root_dir.rglob("backup.json"))
        data = json.loads(info.read_text())
        data["folders"][0]["path"] = str(self.steam)
        info.write_text(json.dumps(data))
        self.assertEqual(self.restore(self.backups()[0]["id"]), "missing")

    def wiki(self, text):
        old = base.WIKI["Test Game"]
        self.addCleanup(base.WIKI.__setitem__, "Test Game", old)
        base.WIKI["Test Game"] = "|steam appid = 100\n" + text

    def test_settings_are_restored_with_the_saves(self):
        self.save()
        self.write(self.settings / "settings.ini", "changed")
        self.assertEqual(self.restore(self.backups()[0]["id"]), "ok")
        self.assertEqual(self.snapshot(self.settings), {"settings.ini": "cfg"})

    def test_settings_inside_the_game_are_backed_up_but_not_restored(self):
        self.wiki(r"{{Game data/config|Windows|{{p|game}}\cfg\}}" + "\n" + r"{{Game data/saves|Windows|{{p|game}}\SAVE\}}")
        self.write(self.game / "cfg/autoexec.cfg", "mine")
        self.save()
        self.assertEqual(self.backups()[0]["files"], 3)
        self.write(self.game / "cfg/autoexec.cfg", "updated game file")
        self.write(self.saves / "slot1.sav", "newer")
        self.assertEqual(self.restore(self.backups()[0]["id"]), "ok")
        self.assertEqual((self.game / "cfg/autoexec.cfg").read_text(), "updated game file")
        self.assertEqual((self.saves / "slot1.sav").read_text(), "one")

    def test_game_with_only_inner_settings_explains_itself(self):
        self.wiki(r"{{Game data/config|Windows|{{p|game}}\cfg\}}")
        self.write(self.game / "cfg/a.cfg", "mine")
        self.assertEqual(self.save(), "ok")
        self.assertEqual(self.restore(self.backups()[0]["id"]), "by-hand")

    def test_unusable_settings_never_block_the_saves(self):
        subprocess.run(["cmd", "/c", "mklink", "/J", str(self.settings / "link"), str(self.steam)], check=True, capture_output=True)
        self.assertEqual(self.save(), "ok")
        self.assertEqual(self.backups()[0]["files"], 3)

    def test_finds_every_steam_save_subfolder(self):
        self.wiki(r"{{Game data/saves|Steam|{{P|steam}}\userdata\{{p|uid}}\100}}")
        self.write(self.remote.parent / "local/link/Profile.Save", "bloons")
        self.save()
        names = {p.name for p in self.root_dir.rglob("*") if p.is_file()}
        self.assertEqual(names, {"cloud.dat", "Profile.Save", "backup.json", "times.txt"})

    def test_failed_restore_puts_everything_back(self):
        self.save()
        first = self.backups()[0]["id"]
        self.write(self.saves / "slot1.sav", "newer")
        self.write(self.remote / "cloud.dat", "newer cloud")
        before = self.snapshot(self.saves), self.snapshot(self.remote)
        for locked in (self.saves, self.remote):  # whichever is swapped second forces a rollback of the first
            self.locked = locked
            self.assertEqual(self.restore(first), "in-use")
            self.assertEqual((self.snapshot(self.saves), self.snapshot(self.remote)), before)
            self.assertTrue(self.no_litter())

    def test_damaged_or_unknown_backups_are_refused(self):
        self.save()
        b = self.backups()[0]["id"]
        self.write(self.saves / "slot1.sav", "newer")
        next(self.root_dir.rglob("slot2.sav")).unlink()
        self.assertEqual(self.restore(b), "damaged")
        self.assertEqual(self.restore("..\\..\\x"), "missing")
        self.assertEqual((self.saves / "slot1.sav").read_text(), "newer")

    def test_edited_backup_cannot_target_a_broad_folder(self):
        self.save()
        info = next(self.root_dir.rglob("backup.json"))
        data = json.loads(info.read_text())
        for bad in (str(self.home), str(self.home / "Documents"), "C:\\", "\\\\server\\share", str(self.game / ".." / "..")):
            data["folders"][0]["path"] = bad
            info.write_text(json.dumps(data))
            self.assertEqual(self.restore(self.backups()[0]["id"]), "missing")

    def test_saves_changing_during_the_copy_are_not_kept(self):
        self.on_copy = lambda a, b: self.write(self.saves / "slot1.sav", "written by the game" * len(a))
        self.assertEqual(self.save("before"), "changing")
        self.assertEqual(self.backups(), [])
        self.assertTrue(self.no_litter())

    def test_low_disk_space_and_links_stop_the_backup(self):
        self.available = 1000
        self.assertEqual(self.save(), "no-space")
        self.available = 10**12
        subprocess.run(["cmd", "/c", "mklink", "/J", str(self.saves / "link"), str(self.home)], check=True, capture_output=True)
        self.assertEqual(self.save(), "linked")

    def test_choosing_a_folder(self):
        choose = lambda p: json.loads(self.lua.globals().choose_save_folder(300, str(p)))["code"]
        mine = self.home / "Documents/My Saves"
        self.write(mine / "a.sav", "mine")
        self.assertEqual([choose(self.home / "Documents"), choose(self.home / "nope"), choose(self.steam)], ["too-broad", "missing", "too-broad"])
        self.assertEqual(choose(mine), "ok")
        self.assertEqual(self.save(appid=300, name="Hostile"), "ok")

    def test_offline_uses_the_folders_from_the_last_backup(self):
        self.offline = True
        self.assertEqual(self.save(), "lookup")
        self.offline = False
        self.save()
        self.load(); self.attach()
        self.offline = True
        self.write(self.saves / "slot1.sav", "later")
        self.assertEqual(self.save("after"), "ok")

    def test_lists_installed_backed_up_and_chosen_games(self):
        (self.game.parent.parent / "appmanifest_228980.acf").write_text('"name" "Shared"')
        self.save()
        for i in (100, 300, 666):
            (self.game.parent.parent / f"appmanifest_{i}.acf").unlink()
        (self.game.parent.parent / "appmanifest_50.acf").write_text('"name"\t"New Game"')
        reply = json.loads(self.lua.globals().list_games())
        self.assertEqual({g["appid"]: g["name"] for g in reply["games"]}, {50: "New Game", 100: "Test Game"})
        self.assertEqual((Path(reply["folder"]), reply["started"]), (self.root_dir, True))

    def profiles(self, appid=100):
        return json.loads(self.lua.globals().get_launch_profiles(appid))

    def set_profiles(self, items, appid=100):
        return json.loads(self.lua.globals().set_launch_profiles(appid, json.dumps(items)))["code"]

    def test_launch_profiles_are_kept_per_game(self):
        self.assertEqual(self.profiles(), {"code": "ok"})
        mine = [{"name": "Modded é", "options": '-mod "C:\\My Mods" %command%'}, {"name": "Plain", "options": ""}]
        self.assertEqual([self.set_profiles(mine), self.set_profiles([{"name": " B ", "options": "-b"}], 300)], ["ok", "ok"])
        self.load(); self.attach()
        self.assertEqual(self.profiles()["profiles"], mine)
        self.assertEqual(self.profiles(300)["profiles"], [{"name": "B", "options": "-b"}])
        self.assertEqual(self.set_profiles([]), "ok")
        self.assertEqual((self.profiles(), len(self.profiles(300)["profiles"])), ({"code": "ok"}, 1))
        self.assertEqual([p.name for p in self.root_dir.iterdir()], ["launch profiles.json"])

    def test_invalid_launch_profiles_change_nothing(self):
        good = [{"name": "A", "options": "-a"}]
        self.set_profiles(good)
        for bad in ([{"name": " ", "options": ""}], [{"name": "A", "options": ""}, {"name": "a", "options": ""}], [{"name": "A"}],
                    [{"name": "A", "options": "x\ny"}], [{"name": "A", "options": "x" * 5000}], [{"name": str(i), "options": ""} for i in range(31)]):
            self.assertEqual(self.set_profiles(bad), "invalid")
        self.assertEqual(self.profiles()["profiles"], good)

    def test_damaged_profile_file_is_never_overwritten(self):
        self.write(self.root_dir / "launch profiles.json", "{broken")
        self.assertEqual((self.profiles()["code"], self.set_profiles([{"name": "A", "options": ""}])), ("unreadable", "unreadable"))
        self.assertEqual((self.root_dir / "launch profiles.json").read_text(), "{broken")

    def shoot(self, name, text="pic", id="100"):
        self.write(self.steam / "userdata/11/760/remote" / id / "screenshots" / name, text)

    def copy_shots(self, recent=False, id="100", name="Test: Game™"):
        r = json.loads(self.lua.globals().copy_screenshots("11", id, name, recent))
        return r["code"], r["copied"]

    def test_copies_screenshots_into_named_folders_once(self):
        shots = self.home / "Pictures/Steam Screenshots"
        self.shoot("20261221075547_1.jpg", "a"); self.shoot("20261221075547_2.png", "b"); self.shoot("notes.txt")
        self.shoot("thumbnails/20261221075547_1.jpg", "tiny")
        self.shoot("20261222000000_1.jpg", "c", id="13835058055282163712")
        listed = json.loads(self.lua.globals().list_screenshot_games("11"))
        self.assertEqual((sorted(listed["games"]), listed["started"], Path(listed["folder"])), (["100", "13835058055282163712"], False, shots))
        self.assertEqual([self.copy_shots(), self.copy_shots()], [("ok", 2), ("ok", 0)])
        self.assertEqual(self.copy_shots(id="13835058055282163712", name="CON"), ("ok", 1))
        self.assertEqual(self.snapshot(shots), {"Test Game\\2026-12-21 07-55-47.jpg": "a", "Test Game\\2026-12-21 07-55-47 (2).png": "b",
                                                "Game 13835058055282163712\\2026-12-22 00-00-00.jpg": "c"})

    def test_new_screenshot_does_not_bring_back_deleted_or_replace_edited_copies(self):
        folder = self.home / "Pictures/Steam Screenshots/Test Game"
        self.shoot("20261221075547_1.jpg"); self.shoot("20261221080000_1.jpg")
        self.copy_shots()
        (folder / "2026-12-21 07-55-47.jpg").unlink()
        self.write(folder / "2026-12-21 08-00-00.jpg", "cropped by me")
        self.shoot("20261221080130_1.jpg", "new"); self.shoot("20261221080131_1.jpg", "burst")
        self.assertEqual(self.copy_shots(recent=True), ("ok", 2))
        self.assertEqual(self.snapshot(folder), {"2026-12-21 08-00-00.jpg": "cropped by me", "2026-12-21 08-01-30.jpg": "new", "2026-12-21 08-01-31.jpg": "burst"})

    def test_only_an_identical_copy_counts_as_copied(self):
        same = lambda file, id="100", user="11", name="Test: Game™": self.lua.globals().screenshot_is_copied(user, id, name, file)
        one, two = "20261221075547_1.jpg", "20261221080000_2.jpg"
        self.shoot(one, "first"); self.shoot(two, "other")
        self.assertIs(same(one), False)
        self.copy_shots()
        self.assertEqual((same(one), same(two)), (True, True))
        folder = self.home / "Pictures/Steam Screenshots/Test Game"
        self.write(folder / "2026-12-21 07-55-47.jpg", "firsT")
        (folder / "2026-12-21 08-00-00 (2).jpg").unlink()
        self.assertEqual((same(one), same(two)), (False, False))
        self.shoot("20261221090000_1.jpg", ""); self.write(folder / "2026-12-21 09-00-00.jpg", "")
        for bad in (same("20261221090000_1.jpg"), same(""), same("..\\" + one), same(one, id="..\\x"), same(one, user="x"), same("missing.jpg")):
            self.assertIs(bad, False)

    def test_failed_screenshot_copies_leave_nothing_behind(self):
        self.shoot("20261221075547_1.jpg")
        self.on_copy = lambda a, b: Path(b).write_text("p")
        self.assertEqual(self.copy_shots(), ("failed", 0))
        self.assertEqual([p for p in (self.home / "Pictures").rglob("*") if p.is_file()], [])
        self.on_copy, self.available = lambda a, b: None, 10
        self.assertEqual(self.copy_shots(), ("no-space", 0))
        self.assertEqual(self.copy_shots(id="..\\x"), ("failed", 0))

    def test_folder_as_broad_as_the_whole_game_is_refused(self):
        self.assertEqual(self.save(appid=300, name="Hostile"), "too-broad")

if __name__ == "__main__":
    unittest.main()
