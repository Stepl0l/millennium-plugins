"""Runs a compiled plugin inside Millennium's own Lua host, with the user folders pointed at a temporary copy.

Usage: python tests/real_host.py <Steam folder> <plugin.star>
"""
import ctypes as C, json, os, shutil, struct, subprocess, sys, tempfile, threading, time, urllib.request
from pathlib import Path

def pack(v):
    if v is None: return b"\xc0"
    if v is True: return b"\xc3"
    if v is False: return b"\xc2"
    if isinstance(v, int): return b"\xd3" + struct.pack(">q", v)
    if isinstance(v, float): return b"\xcb" + struct.pack(">d", v)
    if isinstance(v, str): b = v.encode(); return b"\xdb" + struct.pack(">I", len(b)) + b
    if isinstance(v, (list, tuple)): return b"\xdd" + struct.pack(">I", len(v)) + b"".join(map(pack, v))
    return b"\xdf" + struct.pack(">I", len(v)) + b"".join(pack(k) + pack(x) for k, x in v.items())

def unpack(b, i=0):
    t = b[i]; i += 1
    def text(n, i): return b[i:i + n].decode("utf-8", "replace"), i + n
    def seq(n, i):
        out = []
        for _ in range(n): x, i = unpack(b, i); out.append(x)
        return out, i
    def table(n, i):
        flat, i = seq(n * 2, i); return dict(zip(flat[::2], flat[1::2])), i
    if t < 0x80: return t, i
    if t < 0x90: return table(t & 15, i)
    if t < 0xa0: return seq(t & 15, i)
    if t < 0xc0: return text(t & 31, i)
    if t >= 0xe0: return t - 256, i
    if t in (0xc0, 0xc2, 0xc3): return {0xc0: None, 0xc2: False, 0xc3: True}[t], i
    f = {0xca: ">f", 0xcb: ">d", 0xcc: ">B", 0xcd: ">H", 0xce: ">I", 0xcf: ">Q", 0xd0: ">b", 0xd1: ">h", 0xd2: ">i", 0xd3: ">q",
         0xd9: ">B", 0xda: ">H", 0xdb: ">I", 0xdc: ">H", 0xdd: ">I", 0xde: ">H", 0xdf: ">I"}[t]
    n, = struct.unpack_from(f, b, i); i += struct.calcsize(f)
    return text(n, i) if t in (0xd9, 0xda, 0xdb) else seq(n, i) if t in (0xdc, 0xdd) else table(n, i) if t in (0xde, 0xdf) else (n, i)

ws = C.WinDLL("ws2_32"); SOCK = C.c_size_t
ws.socket.restype = ws.accept.restype = SOCK
ws.accept.argtypes = [SOCK, C.c_void_p, C.c_void_p]; ws.bind.argtypes = [SOCK, C.c_char_p, C.c_int]; ws.listen.argtypes = [SOCK, C.c_int]
ws.send.argtypes = ws.recv.argtypes = [SOCK, C.c_char_p, C.c_int, C.c_int]; ws.closesocket.argtypes = [SOCK]

class Host:
    def __init__(self, steam, star, home, entry="backend/main.lua", format=1):
        ws.WSAStartup(0x202, C.create_string_buffer(512))
        self.steam, self.logs, self.next = steam, [], 1
        path = str(home / "h.sock")
        server = ws.socket(1, 1, 0)
        address = struct.pack("<H", 1) + path.encode().ljust(108, b"\0")
        assert ws.bind(server, address, len(address)) == 0 and ws.listen(server, 1) == 0, ws.WSAGetLastError()
        env = {**os.environ, "USERPROFILE": str(home), "APPDATA": str(home / "AppData/Roaming"), "LOCALAPPDATA": str(home / "AppData/Local")}
        env.pop("OneDrive", None)
        self.process = subprocess.Popen([str(steam / "millennium/bin/millennium.luavm64.exe"), path], env=env, stderr=subprocess.PIPE, creationflags=0x08000000)
        self.fd = ws.accept(server, None, None); ws.closesocket(server)
        self.request("init", {"plugin_name": star.stem, "backend_dir": "", "backend_file": str(star), "backend_entry": entry,
                              "steam_path": str(home), "crash_dump_dir": str(home), "steam_pid": 0, "plugin_format": format})
    def send(self, m):
        b = pack(m); b = struct.pack("<I", len(b)) + b
        assert ws.send(self.fd, b, len(b), 0) == len(b)
    def read(self, n):
        out = b""
        while len(out) < n:
            buf = C.create_string_buffer(n - len(out)); r = ws.recv(self.fd, buf, n - len(out), 0)
            if r <= 0: raise EOFError(self.process.stderr.read1(4000).decode(errors="replace"))
            out += buf.raw[:r]
        return out
    def request(self, method, params):
        id, self.next = self.next, self.next + 1
        self.send({"type": "req", "id": id, "method": method, "params": params})
        while True:
            m, _ = unpack(self.read(struct.unpack("<I", self.read(4))[0]))
            if m["type"] == "res" and m["id"] == id:
                if m.get("error"): raise RuntimeError(m["error"])
                return m["result"]
            if m["type"] == "notify": self.logs.append(m["params"].get("message"))
            if m["type"] == "req": self.send({"type": "res", "id": m["id"], "result": self.answer(m["method"], m.get("params"))})
    def answer(self, method, params):
        if method == "steam_path": return {"path": str(self.steam).lower().replace("\\", "/")}
        if method == "version": return "3.10.0"
        if method == "http_request":
            try:
                r = urllib.request.urlopen(urllib.request.Request(params["url"], headers={"User-Agent": "Lua-HTTP/1.0"}), timeout=10)
                return {"success": True, "status": r.status, "body": r.read().decode(), "headers": {}}
            except Exception as e: return {"success": False, "error": str(e)}
        return True
    def call(self, name, *args):
        r = self.request("evaluate", {"methodName": name, "argumentList": list(args)})
        if not r["success"]: return "ERROR " + r["error"]
        try: return json.loads(r["value"])
        except Exception: return r["value"]
    def close(self):
        self.process.kill(); ws.closesocket(self.fd)

if __name__ == "__main__":
    steam, star = Path(sys.argv[1]), Path(sys.argv[2])
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        home = Path(tmp).resolve(); (home / "Documents").mkdir()
        folder = home / "Documents/Steam Achievement Alert"; f = folder / "42.json"
        h = Host(steam, star, home)
        ok = lambda name, good: print("PASS" if good else "FAIL", name)
        record = lambda n: json.dumps({"version": 1, "games": {"7": {"name": "Tést \u2122 \"q\"", "n": n}}, "alerts": []}, ensure_ascii=False)
        load = lambda: h.call("load_record", "42")
        try:
            ok("version", h.call("get_version") == "0.1.1")
            ok("no record yet, no folder made", load()["code"] == "none" and not folder.exists())
            ok("save", h.call("save_record", "42", record(1)) == {"code": "ok"} and load()["record"] == json.loads(record(1)))
            ok("save again keeps the older copy", h.call("save_record", "42", record(2)) == {"code": "ok"} and json.loads((folder / "42.json.bak").read_text("utf-8")) == json.loads(record(1)))
            ok("no spare file left", not (folder / "42.json.new").exists())
            for text in ("", '{"games":', "\0" * 200, "[]", "null"):
                f.write_text(text, "utf-8"); ok("damaged file %r: older copy used" % text[:9], load()["code"] == "restored")
            ok("saving sets the damaged file aside", h.call("save_record", "42", record(3))["code"] == "ok" and (folder / "42.json.damaged").exists() and load()["record"] == json.loads(record(3)))
            for g in (f, folder / "42.json.bak"): g.write_text("{", "utf-8")
            ok("both damaged", load()["code"] == "damaged")
            ok("bad input refused", all(h.call("save_record", a, t)["code"] == "failed" for a, t in (("../x", record(1)), ("", record(1)), ("42", ""), ("42", "{}"))))
            ok("big record", h.call("save_record", "42", json.dumps({"games": {str(i): {"known": {"A%d" % j: {"name": "Name"} for j in range(60)}} for i in range(1500)}, "alerts": []}))["code"] == "ok" and len(load()["record"]["games"]) == 1500)
        except EOFError as e: print("FAIL host stopped", e)
        finally: h.close()
