"""Exercise the rendered GPUI history with generated media, never a hosted API."""
from pathlib import Path
import os
import subprocess
import tempfile
import time
import psutil

binary=Path('target/debug/progress-graph').resolve()
shots=Path("shots")
shots.mkdir(exist_ok=True)
def cmd(*args):
    return subprocess.check_output(list(map(str,args)),timeout=30).strip()

with tempfile.TemporaryDirectory() as home:
    env=dict(os.environ,PG_RESIDENT_FIXTURE=home,PG_STRESS="1",LIBGL_ALWAYS_SOFTWARE="1")
    wm=subprocess.Popen(["openbox","--sm-disable"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    time.sleep(1)
    started=time.monotonic()
    app=subprocess.Popen([binary],env=env)
    try:
        proc=psutil.Process(app.pid)
        window=cmd("xdotool","search","--sync","--onlyvisible","--name","^Progress Graph$").decode().splitlines()[0]
        def capture(label):
            path=shots/f"long-chat-{label}.png"
            cmd("import","-window",window,path)
            return path
        deadline=time.monotonic()+25
        while True:
            opened=capture("open")
            if int(cmd("identify","-format","%k",opened))>80:
                break
            assert app.poll() is None and time.monotonic()<deadline
        print(f"Cold open through first painted capture {(time.monotonic()-started)*1000:.0f} ms, RSS {proc.memory_info().rss/2**20:.1f} MiB",flush=True)
        time.sleep(1)
        cmd("xdotool","windowactivate","--sync",window,"mousemove","--window",window,770,420)
        before=capture("bottom")
        proc.cpu_percent()
        cmd("xdotool","click","--repeat",120,"--delay",45,4)
        print(f"Scrolling CPU {proc.cpu_percent():.1f}%, RSS {proc.memory_info().rss/2**20:.1f} MiB")
        time.sleep(1)
        after=capture("scrolled")
        def body(file):
            return cmd("convert",file,"-crop","620x460+465+200","rgb:-")
        assert body(before)!=body(after), "history did not move"
        cmd("xdotool","key","alt+F4")
        time.sleep(3)
        assert app.poll() is None
        assert subprocess.run(["xdotool","search","--onlyvisible","--name","^Progress Graph$"]).returncode==1
        print(f"Long chat hidden CPU {proc.cpu_percent(interval=12):.2f}%, RSS {proc.memory_info().rss/2**20:.1f} MiB")
    finally:
        app.kill()
        app.wait()
        wm.terminate()
        wm.wait()
