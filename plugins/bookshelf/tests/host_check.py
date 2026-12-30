"""Loads the packed plugin in Millennium's real host, with temporary user folders."""
import sys,tempfile,time
from pathlib import Path
here=Path(__file__).resolve().parent;sys.path.insert(0,str(here.parent.parent/'game-toolkit/tests'))
from real_host import Host
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
    h=Host(Path(r'C:\Program Files (x86)\Steam'),here.parent/'build/local.bookshelf.star',Path(t));time.sleep(1)
    print('running' if h.process.poll() is None else 'STOPPED',h.logs[-3:]);h.process.kill()
