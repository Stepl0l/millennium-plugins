"""Runs the packed backend in Millennium's own plugin host with made-up answers; no request leaves this PC.

Usage: python tests/real_host.py build/local.surplus-finder.star   (uses the host driver in ../game-toolkit/tests)
"""
import sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "game-toolkit/tests"))
from real_host import Host

ID, asked = "76561190000000001", []  # Made up.
class Offline(Host):
    reply = {"success": True, "status": 200, "body": "", "headers": {}}
    def answer(self, method, params):
        if method == "http_request": asked.append(params); return self.reply
        return super().answer(method, params)

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    host = Offline(Path(r"C:\Program Files (x86)\Steam"), Path(sys.argv[1]).resolve(), Path(tmp).resolve())
    try:
        raw = lambda *a: host.request("evaluate", {"methodName": "get_public_page", "argumentList": list(a)})
        print("version", host.call("get_version"))
        big = '{"name":"K\u00e4rtchen \u732b","x":"' + "a" * 3_000_000 + '"}'
        for status, body in ((200, big), (200, ""), (200, '{"a":'), (403, "null"), (429, "null")):
            host.reply = {"success": True, "status": status, "body": body, "headers": {}}
            result = raw(ID, "english", "")
            assert result["success"] and result["value"] == f"{status}\n{body}", str(result)[:200]
        host.reply = {"success": False, "error": "no network"}
        assert raw(ID, "english", "")["value"] == "0\n"
        print("all replies passed through; first request:", asked[0])
    finally: host.close()
