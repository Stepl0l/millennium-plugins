"""Runs the packed plugin in Millennium's own Lua host. Real folders are only measured; clearing uses fake temporary ones.

Usage: python tests/real_host.py <Steam folder> <plugin.star>
"""
import ctypes as C, json, os, shutil, struct, subprocess, sys, tempfile, threading, time, uuid, urllib.request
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
    def __init__(self, steam, star, home, entry="backend/main.lua", format=1, fake_steam=None, local=None):
        self.fake_steam = fake_steam or steam
        ws.WSAStartup(0x202, C.create_string_buffer(512))
        self.steam, self.logs, self.next = steam, [], 1
        path = str(home / "h.sock")
        server = ws.socket(1, 1, 0)
        address = struct.pack("<H", 1) + path.encode().ljust(108, b"\0")
        assert ws.bind(server, address, len(address)) == 0 and ws.listen(server, 1) == 0, ws.WSAGetLastError()
        env = {**os.environ, "USERPROFILE": str(home), "APPDATA": str(home / "AppData/Roaming"), "LOCALAPPDATA": str(local or home / "AppData/Local")}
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
        if method == "steam_path": return {"path": str(self.fake_steam).lower().replace("\\", "/")}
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

def scan(h):
    start = time.time(); found = h.call("start_shader_scan")
    for item in found.get("items", []):
        while not item.get("linked") and not item.get("done"): item.update(h.call("measure_shader_cache", found["scan"], item["id"]))
    return found, time.time() - start

def show(found, took):
    for i in sorted(found.get("items", []), key=lambda i: -i.get("bytes", 0)):
        print(f"  {i['kind']:7}{i['name'][:32]:34}{i.get('bytes', 0) / 2**20:10.2f} MB {i.get('files', '-'):>5} files  skipped {i.get('skipped')} linked {i.get('linked', False)}")
    print("  problems:", found.get("problems", []), f"took {took:.2f}s")

def put(path, size):
    path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(b"x" * size)

if __name__ == "__main__":
    steam, star = Path(sys.argv[1]), Path(sys.argv[2])
    real_local = os.environ["LOCALAPPDATA"]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        home = Path(tmp).resolve()
        h = Host(steam, star, home, local=real_local)
        try:
            print("version", h.call("get_version")); print("Real folders, sizes only:")
            show(*scan(h))
        finally: h.close()
        (home / "h.sock").unlink(missing_ok=True)

        fake, local, mark = home / "Steam", home / "AppData/Local", uuid.uuid4().hex
        put(fake / "steamapps/libraryfolders.vdf", 0); put(fake / "steamapps/appmanifest_987654.acf", 0)
        (fake / "steamapps/libraryfolders.vdf").write_text('"path"  "%s"' % str(fake).replace("\\", "\\\\"))
        (fake / "steamapps/appmanifest_987654.acf").write_text('"name"  "Fake"\n"StateFlags"  "4"\n"installdir"  "Fake"')
        put(fake / f"steamapps/shadercache/987654/{mark}.foz", 5000); put(fake / "steamapps/shadercache/987655/x", 50)
        for n in "abc": put(local / f"NVIDIA/DXCache/{mark}-{n}.nvph", 1000)
        h = Host(steam, star, home, fake_steam=fake, local=local)
        try:
            print("Fake folders, cleared for real:"); found, took = scan(h); show(found, took)
            with open(local / f"NVIDIA/DXCache/{mark}-b.nvph", "rb"):
                for item in found["items"]: print("  clear", item["name"], h.call("clear_shader_cache", found["scan"], item["id"]))
            print("  leftovers:", [i["paths"][0].replace(str(fake), "") for i in h.call("start_scan").get("items", [])])
            print("  left:", [str(p.relative_to(home)).replace(mark, "*") for p in home.rglob("*") if p.is_file() and "steamapps" in str(p) or p.suffix == ".nvph"])
        except EOFError as e: print("HOST STOPPED", e)
        finally: h.close()
        print("logs:", [x for x in h.logs if x])
        # Take this test's own entries, and nothing else, back out of the Recycle Bin.
        removed = 0
        for user in (Path(home.anchor) / "$Recycle.Bin").iterdir():
            try: infos = list(user.glob("$I*"))
            except OSError: continue
            for info in infos:
                raw = info.read_bytes()
                if home.name.encode("utf-16-le") in raw:
                    data = info.with_name("$R" + info.name[2:])
                    shutil.rmtree(data) if data.is_dir() else data.unlink()
                    info.unlink(); removed += 1
        print("test entries taken back out of the Recycle Bin:", removed)
