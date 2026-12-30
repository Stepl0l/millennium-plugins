"""Runs the compiled plugin inside Millennium's own Lua host, with the user folders in a temporary folder.
Deletes into the real Recycle Bin, then clears only the entries it made. Usage: real_host_check.py <plugin.star>"""
import json, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "game-toolkit/tests"))
from real_host import Host

def check(name, ok, extra=""):
    print("PASS" if ok else "FAIL", name, extra)
    if not ok: check.failed = True
check.failed = False

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    home = Path(tmp).resolve(); (home / "Documents").mkdir()
    h = Host(Path(r"C:\Program Files (x86)\Steam"), Path(sys.argv[1]).resolve(), home)
    try:
        root = home / "Documents/Steam Playtime History"; folder = root / "Account 5"
        line = json.dumps({"id": "a", "app": 1, "game": "Ünï 🎮", "kind": "played", "seconds": 5}, ensure_ascii=False)
        check("version", h.call("get_version") in ("0.1.0", 0.1), str(h.call("get_version")))
        check("empty", h.call("load_history", "5")["code"] == "ok")
        check("append", [h.call("append_history", "5", 2026, line)["code"] for _ in range(2)] == ["ok", "ok"])
        check("state replaced", [h.call("save_state", "5", '{"n":%d}' % n)["code"] for n in (1, 2)] == ["ok", "ok"] and h.call("load_history", "5")["state"] == '{"n":2}')
        check("no spare left", sorted(p.name for p in folder.iterdir()) == ["history 2026.jsonl", "recorder state.json"])
        check("text is unchanged", h.call("load_history", "5")["history"].split("\n")[:2] == [line, line])
        for text in (b"", b'{"a":', b"\xff\xfe\0\0"):
            (folder / "recorder state.json").write_bytes(text); (folder / "playing now.json").write_bytes(text)
            with open(folder / "history 2026.jsonl", "ab") as f: f.write(text)
            r = h.call("load_history", "5"); check("damaged " + repr(text), r["code"] == "ok" and r["state_code"] == "damaged")
        check("appends after damage", h.call("append_history", "5", 2026, line)["code"] == "ok" and h.call("load_history", "5")["history"].rstrip().endswith(line))
        big = "\n".join(json.dumps({"id": f"x{i}", "app": i, "game": "Game " * 6, "kind": "played", "start": "2026-01-01T00:00:00+01:00", "end": "2026-01-01T01:00:00+01:00", "seconds": 60}) for i in range(5000))
        for _ in range(4): h.call("append_history", "5", 2025, big)
        t = time.time(); r = h.call("load_history", "5"); check("20,000 entries", len(r["history"]) > 3e6, f"{time.time() - t:.2f} s")
        t = time.time(); h.call("append_history", "5", 2025, line); print("     one more line:", f"{time.time() - t:.2f} s")
        a, b = h.call("export_csv", "\ufeffé"), h.call("export_csv", big * 3); check("exports", a["code"] == b["code"] == "ok" and a["name"] != b["name"], f'{a["name"]}, {b["name"]}')
        files = [str(p) for p in folder.iterdir()]
        code = h.call("delete_history", "5")["code"]; check("delete", code == "ok" and not list(folder.iterdir()), code)
        entries = []
        for user in (home.anchor and Path(home.anchor) / "$Recycle.Bin").iterdir():
            try: entries += [i for i in user.glob("$I*") if str(folder).encode("utf-16-le") in i.read_bytes()]
            except OSError: pass
        check("all of it is in the Recycle Bin", len(entries) == len(files), f"{len(entries)} files")
        for i in entries: i.with_name("$R" + i.name[2:]).unlink(); i.unlink()
        check("export kept, starts afresh", (root / a["name"]).exists() and h.call("load_history", "5")["history"] == "")
    except EOFError as e: check("host kept running", False, str(e))
    finally: h.close()
sys.exit(check.failed)
