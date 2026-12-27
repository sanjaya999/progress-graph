"""Use real key events in a debug-only chat. Its send operation has no network engine."""
import os
from pathlib import Path
import subprocess
import tempfile
import time

def drive(*args):
    return subprocess.check_output(list(map(str,args)),timeout=20).strip()

shots=Path("shots")
shots.mkdir(exist_ok=True)
for mode in ["light","dark"]:
    with tempfile.TemporaryDirectory() as folder:
        env=dict(os.environ,PG_RESIDENT_FIXTURE=folder,PG_KEYS=mode,LIBGL_ALWAYS_SOFTWARE="1")
        app=subprocess.Popen(["target/debug/progress-graph"],env=env)
        try:
            win=drive("xdotool","search","--sync","--onlyvisible","--name","^Progress Graph$").decode().splitlines()[0]
            drive("xdotool","windowfocus",win)
            time.sleep(1)
            def click(x,y):
                drive("xdotool","mousemove","--window",win,x,y,"click",1)
                time.sleep(.4)
            def key(k):
                drive("xdotool","key",k)
                time.sleep(.3)
            def shot(name):
                drive("import","-window",win,shots/f"keys-{name}-{mode}.png")
            click(1154,32)
            key("Escape")
            shot("escape")
            assert Path(folder,"dismissed").exists()
            click(780,828)
            key("ctrl+a")
            drive("xdotool","type","first")
            key("shift+Return")
            drive("xdotool","type","second")
            time.sleep(.4)
            shot("multiline")
            key("Tab")
            shot("focus")
            key("shift+Tab")
            key("Return")
            assert Path(folder,"multiline").exists() and not Path(folder,"unexpected-send").exists()
            print("Escape, Shift+Enter, Tab, reverse Tab, Enter passed", mode)
        finally:
            app.kill()
            app.wait()
