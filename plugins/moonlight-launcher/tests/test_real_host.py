"""Runs the packed plugin in Millennium's real Lua host against a fake Moonlight. Everything is in a temporary folder.

Usage: python tests/test_real_host.py [Steam folder]
"""
import json, os, subprocess, sys, tempfile, time, unittest
from pathlib import Path
from real_host import Host

HERE = Path(__file__).resolve().parent
STAR = HERE.parent / "build/local.moonlight-launcher.star"
STEAM = Path(sys.argv.pop(1) if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else r"C:\Program Files (x86)\Steam")
CSC = r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
ODD = ["Desktop", "Steam Big Picture", "Hades II", "--help", "-hdr", "quit", "50% Off & More | <b> ^ > x", "$(calc) `calc` %PATH%", "C:\\Games\\", "ends with \\\\",
       "Pokémon™: Café ®", "  spaced  out  ", "a;b,c 'd'", 'The "Quoted" Game', "東京 Game"]

tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
FAKE = Path(tmp.name).resolve() / "fake.exe"
subprocess.run([CSC, "/nologo", "/target:winexe", "/platform:x64", f"/out:{FAKE}", str(HERE / "FakeMoonlight.cs")], check=True)

class RealHost(unittest.TestCase):
    def setUp(self):
        box = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); self.addCleanup(box.cleanup)
        self.home = Path(box.name).resolve() / "Zoë"  # Windows user names are not always plain letters. (Millennium itself cannot use ones outside the PC's code page.)
        (self.home / "AppData/Local").mkdir(parents=True)
        self.start()
    def start(self):
        self.host = Host(STEAM, STAR, self.home); self.addCleanup(self.host.close)
        self.call = self.host.call
    def install(self, where="Program Files/Moonlight Game Streaming", mode="ok", apps=ODD):
        self.dir = self.home / where; self.dir.mkdir(parents=True, exist_ok=True)
        self.exe = self.dir / "Moonlight.exe"; self.exe.write_bytes(FAKE.read_bytes())
        (self.dir / "apps.txt").write_text("\n".join(apps) + "\n", encoding="utf-8"); self.mode(mode)
    def mode(self, mode): (self.dir / "mode.txt").write_text(mode)
    def calls(self):
        log = self.dir / "calls.txt"
        out = []
        for part in (log.read_text(encoding="utf-8").split("START\n")[1:] if log.exists() else []):
            lines = part.splitlines()
            out.append([x[4:] for x in lines if x.startswith("ARG ")])
            self.assertIn("CONSOLE False", lines); self.assertIn("FOLDER " + str(self.dir), [x.rstrip("\\") for x in lines])
        return out
    def list(self):
        reply = self.call("start_list")
        while reply["code"] in ("ok", "working"):
            time.sleep(.05); reply = self.call("poll_list")
            if reply["code"] == "ok": break
        return reply
    def ready(self, **options):
        self.install(**options)
        self.assertEqual(self.call("set_host", "GAMING-PC"), {"code": "ok"})

    def test_missing_pieces_are_named(self):
        self.assertEqual(self.call("start_list")["code"], "no-moonlight")
        self.install()
        self.assertEqual(self.call("get_state")["program"], str(self.exe))
        for name in ("start_list", "pair"): self.assertEqual(self.call(name)["code"], "no-host")
        self.assertEqual(self.call("start_stream", "Desktop")["code"], "no-host")
        self.assertEqual(self.calls(), [])

    def test_odd_names_arrive_whole_and_as_one_argument(self):
        self.ready()
        self.assertEqual(self.list()["code"], "ok")
        self.assertEqual(self.call("set_quality", '{"resolution":"3840x2160","fps":120,"bitrate":80000}')["code"], "ok")
        listed = self.call("get_state")["apps"]
        self.assertEqual(listed, ODD[:-1] + ["?? Game"])
        for name in ODD:
            code = self.call("start_stream", name)["code"]
            if '"' in name: self.assertEqual(code, "bad-name"); continue
            self.assertEqual(code, "ok", name)
            deadline = time.time() + 10
            while self.call("check_stream")["code"] == "open" and time.time() < deadline: time.sleep(.05)
            self.assertEqual(self.calls()[-1], ["stream", "--resolution", "3840x2160", "--fps", "120", "--bitrate", "80000", "--", "GAMING-PC", name])
        self.assertEqual(self.calls()[0], ["list", "GAMING-PC"])
        self.assertEqual(len(self.calls()), len(ODD))

    def test_names_not_in_the_list_never_start(self):
        self.ready(); self.list()
        for name in ("Hades", "Hades II ", "x\n", "", "?? Gam", "calc.exe"): self.assertEqual(self.call("start_stream", name)["code"], "not-listed", name)
        self.assertEqual(len(self.calls()), 1)

    def test_only_moonlight_exe_on_a_drive_is_accepted(self):
        self.install()
        other = self.dir / "calc.exe"; other.write_bytes(b"x"); folder = self.dir / "x/Moonlight.exe"; folder.mkdir(parents=True)
        for bad in (str(other), str(folder), r"\\server\share\Moonlight.exe", "Moonlight.exe", str(self.dir / ".." / "Moonlight Game Streaming" / "Moonlight.exe"),
                    str(self.exe) + '" --x', str(self.exe) + ":x", str(self.home / "nowhere/Moonlight.exe"), "C:Moonlight.exe"):
            self.assertEqual(self.call("choose_program", bad), {"code": "not-moonlight"}, bad)
        self.install("Portable 東 stuff & more"); self.assertEqual(self.call("choose_program", str(self.exe).replace("\\", "/")), {"code": "ok"})
        self.call("set_host", "10.0.0.5"); self.assertEqual(self.list()["code"], "ok"); self.assertEqual(self.calls(), [["list", "10.0.0.5"]])
        self.exe.unlink()
        self.assertEqual(self.call("start_list")["code"], "no-moonlight")
        self.assertEqual(self.call("choose_program", ""), {"code": "ok"}); self.assertIn("Program Files", self.call("get_state")["program"])

    def test_host_names(self):
        for good in ("GAMING-PC", "pc.local", "192.168.1.20", "192.168.1.20:47989", "fe80::1", "[fe80::1]:47989", "my_pc", " pc "): self.assertEqual(self.call("set_host", good)["code"], "ok", good)
        self.assertEqual(self.call("get_state")["host"], "pc")
        for bad in ("", "--help", "-x", "a b", "a;b", 'a"b', "a\nb", "http://pc", "pc/x", "u@pc", "300.1.1.1", "1.2.3", "pc:0", "pc:70000", "pc:", "[::1", "pc..x", "a" * 64, "&calc", "é"):
            self.assertEqual(self.call("set_host", bad)["code"], "bad-host", bad)

    def test_quality_is_checked(self):
        for bad in ('{"resolution":"1x1"}', '{"resolution":"1920x1080 --x"}', '{"fps":"60"}', '{"fps":5}', '{"fps":60.5}', '{"bitrate":1}', "", "{", "[1"): self.assertEqual(self.call("set_quality", bad)["code"], "bad-quality", bad)
        self.ready(); self.list()
        self.call("start_stream", "Desktop"); time.sleep(.6)
        self.assertEqual(self.calls()[-1], ["stream", "--", "GAMING-PC", "Desktop"])

    def test_failures_are_told_apart(self):
        self.ready()
        for mode, code in (("unreachable", "unreachable"), ("unpaired", "not-paired"), ("unpaired-translated", "not-paired"), ("old", "old-moonlight"), ("error", "list-failed"), ("flood", "list-failed")):
            self.mode(mode); reply = self.list(); self.assertEqual(reply["code"], code, mode)
            if mode == "error": self.assertEqual(reply["detail"], "Certificate verification failed")
        self.mode("big"); self.assertEqual(self.list()["code"], "ok"); self.assertEqual(len(self.call("get_state")["apps"]), 2000)
        self.mode("unreachable"); self.list(); self.assertEqual(len(self.call("get_state")["apps"]), 2000)  # The last good list is kept.
        self.mode("empty"); self.assertEqual(self.list()["code"], "ok"); self.assertNotIn("apps", self.call("get_state"))

    def test_waiting_does_not_block_and_changing_host_stops_the_old_search(self):
        self.ready(mode="slow")
        begun = time.time(); self.call("start_list"); self.assertEqual(self.call("poll_list")["code"], "working"); self.assertLess(time.time() - begun, 1); time.sleep(.5)
        self.call("set_host", "OTHER"); self.mode("ok"); self.assertEqual(self.list()["code"], "ok")
        self.assertEqual([c[1] for c in self.calls()], ["GAMING-PC", "OTHER"])

    def test_stream_state(self):
        self.ready(mode="ok"); self.list(); self.mode("stay")
        self.assertEqual(self.call("start_stream", "Desktop")["code"], "ok")
        self.assertEqual(self.call("start_stream", "Desktop")["code"], "already-open"); self.assertEqual(self.call("check_stream")["code"], "open")
        time.sleep(4.5); self.assertEqual(self.call("check_stream")["code"], "closed")
        self.mode("crash"); self.call("start_stream", "Desktop"); time.sleep(.8); self.assertEqual(self.call("check_stream")["code"], "failed")

    def test_pairing(self):
        self.ready(); self.assertEqual(self.call("pair"), {"code": "ok"}); time.sleep(.6); self.assertEqual(self.calls(), [["pair", "GAMING-PC"]])

    def test_settings_survive_a_restart_and_damage(self):
        self.ready(); self.list(); self.assertEqual(self.call("set_match", 1145350, "Hades II")["code"], "ok")
        self.assertEqual(self.call("set_match", 5, "Nope")["code"], "not-listed")
        before = self.call("get_state"); self.host.close(); self.start(); self.assertEqual(self.call("get_state"), before)
        self.assertEqual(before["matches"], [{"appid": 1145350, "name": "Hades II"}])
        self.call("set_match", 1145350, ""); self.assertNotIn("matches", self.call("get_state"))
        file = self.home / "AppData/Local/Moonlight Launcher for Steam/settings.json"
        for text in ("", '{"host":', "[]", '{"host":5,"apps":"x","fps":"a","program":7}'):
            self.host.close(); file.write_text(text); self.start(); self.assertEqual(self.call("get_state")["code"], "ok", text)
            self.assertIn(self.call("start_list")["code"], ("no-host", "no-moonlight"))
        self.assertTrue(file.with_name("settings (damaged).json").exists())

if __name__ == "__main__":
    unittest.main()
