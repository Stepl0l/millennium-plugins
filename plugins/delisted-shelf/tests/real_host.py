"""Runs the packed plugin in Millennium's own Lua host and asks Steam's public store service about public app ids.

Usage: python tests/real_host.py <Steam folder> <plugin.star>
Nothing is installed; the host gets a temporary home folder. Reuses game-toolkit/tests/real_host.py for the protocol.
"""
import sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "game-toolkit/tests"))
import real_host

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    host = real_host.Host(Path(sys.argv[1]), Path(sys.argv[2]).resolve(), Path(tmp).resolve())
    try:
        print("version", host.call("get_version"))
        for args in (("50300,620,480", "US"), ("612880", "RU")):
            reply = host.call("get_store_items", *args)
            print(args, [(i["id"], i["success"], i.get("name")) for i in reply["response"]["store_items"]])
        for args in (("", "US"), ("1;2", "US"), ("1", "us"), (",".join(["1"] * 101), "US"), ("12345678901", "US")):
            print(args[0][:12], args[1], host.call("get_store_items", *args))
        print("still answering", host.call("get_version"))
    finally:
        host.close()
    print("logs", [x for x in host.logs if x])
