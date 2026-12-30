"""Runs the real Lua backend in LuaJIT with stand-ins for Millennium's modules.

The fs stand-in has no functions that write or delete, so any attempt would crash.
The Recycle Bin is real unless a test replaces it.
"""
import json, os, time
from pathlib import Path
from lupa.luajit21 import LuaRuntime

BACKEND = Path(__file__).resolve().parent.parent / "backend"

def is_dir(path):
    return os.path.isdir(path)

def load(steam, unreadable=(), local=None):
    lua = LuaRuntime(unpack_returned_tuples=True, encoding="utf-8")
    t = lua.table_from
    blocked = {os.path.normcase(str(p)) for p in unreadable}

    def py(v):
        if not hasattr(v, "items"):
            return v
        items = dict(v.items())
        return [py(x) for x in items.values()] if items and all(isinstance(k, int) for k in items) else {k: py(x) for k, x in items.items()}

    def listing(path):
        if os.path.normcase(path) in blocked:
            return None, "access denied"
        try:
            out = []
            with os.scandir(path) as entries:
                for e in entries:
                    d = is_dir(e.path)
                    row = {"name": e.name, "path": e.path, "is_directory": d, "is_file": not d, "is_symlink": e.is_symlink()}
                    if not d:
                        row["size"] = e.stat(follow_symlinks=False).st_size
                    out.append(t(row))
            return t(out)
        except OSError as error:
            return None, str(error)

    def read(path):
        if os.path.normcase(path) in blocked or not os.path.isfile(path):
            return None
        return Path(path).read_text(encoding="utf-8")

    modules = {
        "fs": {"is_directory": is_dir, "is_symlink": os.path.islink, "list": listing, "join": lambda *p: os.path.join(*p),
               "canonical": os.path.realpath, "file_size": lambda p: os.path.getsize(p) if os.path.isfile(p) else None, "last_write_time": lambda p: int(os.path.getmtime(p))},
        "utils": {"getenv": lambda name: {"LOCALAPPDATA": local and str(local)}[name], "read_file": read, "time_ms": lambda: int(time.time() * 1000)},
        "json": {"encode": lambda v: json.dumps(py(v))},
        "logger": {k: (lambda _self, _msg: None) for k in ("info", "warn", "error")},
        "millennium": {"steam_path": lambda: str(steam), "ready": lambda: None},
    }
    for name, module in modules.items():
        lua.globals().package.loaded[name] = t(module)
    lua.globals().package.path = str(BACKEND / "?.lua").replace("\\", "/")
    lua.execute((BACKEND / "main.lua").read_text(encoding="utf-8"))
    return lua.globals()

def full_scan(g):
    found = json.loads(g.start_scan())
    for item in found.get("items", []):
        while not item.get("linked") and not item.get("done"):
            reply = json.loads(g.measure_item(found["scan"], item["id"]))
            assert "error" not in reply, reply
            item.update(reply)
    return found
