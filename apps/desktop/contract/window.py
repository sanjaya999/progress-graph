"""Real mouse input into Weston on Xvfb. No tray, login or external service."""
import os
from pathlib import Path
import subprocess as sp
import tempfile
import time
from PIL import Image

app = 'target/debug/progress-graph'
shots = Path('shots')
shots.mkdir(exist_ok=True)

def command(*args):
    return sp.check_output(list(map(str,args)),timeout=20).decode().strip()

def wait_until(test):
    for _ in range(100):
        if test():
            return
        time.sleep(.2)
    raise TimeoutError('Window did not change')

def shot(name):
    time.sleep(2)
    file = shots / (name+'.png')
    command('import','-window','root',file)
    return Image.open(file).convert('RGB')

def click(x,y):
    command('xdotool','mousemove',x,y,'click',1)
    time.sleep(.5)

def stop(process):
    if process.poll() is None:
        process.terminate()
        process.wait(10)

with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    env=dict(os.environ,XDG_RUNTIME_DIR=folder,LIBGL_ALWAYS_SOFTWARE='1',PG_RESIDENT_FIXTURE=folder,PG_KEYS='light')
    wm=sp.Popen(['openbox','--sm-disable'],env=env)
    try:
        time.sleep(1)
        client=sp.Popen([app],env=env)
        try:
            win=command('xdotool','search','--onlyvisible','--sync','--name','^Progress Graph$').splitlines()[0]
            shot('x11-system')
            command('xdotool','mousemove','--window',win,1154,32,'click',1)
            shot('x11-menu')
            # Quit sits immediately before Sign out at the right of the profile row.
            command('xdotool','mousemove','--window',win,1065,104,'click',1)
            assert client.wait(timeout=8)==0
        finally:
            stop(client)
    finally:
        stop(wm)

    wm=sp.Popen(["openbox","--sm-disable"],env=env)
    time.sleep(1)
    weston=sp.Popen(['weston','--backend=x11-backend.so','--use-pixman','--socket=wayland-pg','--width=1400','--height=1000','--idle-time=0','--no-config'],env=env)
    try:
        wait_until(lambda:(root/'wayland-pg').exists())
        time.sleep(1)
        env.update(WAYLAND_DISPLAY='wayland-pg',XDG_SESSION_TYPE='wayland',PG_SIGNED_OUT='1')
        env.pop('DISPLAY',None)
        client=sp.Popen([app],env=env)
        try:
            frame=shot('wayland-signed-out')
            # The first broad white stripe is the title bar. Find it regardless of Weston's placement.
            for y in range(frame.height-40):
                if sum(frame.getpixel((x,y))==(255,255,255) for x in range(0,frame.width,10))>80:
                    break
            right=max(x for x in range(frame.width) if frame.getpixel((x,y+14))==(255,255,255))
            click(right-22,y+16)
            shot('wayland-closed')
            wait_until(lambda:(root/'concealed').exists())
            assert client.poll() is None
            sp.run([app],env=env,check=True,timeout=10)
            wait_until(lambda:(root/'visible').exists())
            assert (root/'visible').read_text()==str(client.pid)
            shot('wayland-reopened')
            click(630,380)
            command('xdotool','key','ctrl+q')
            assert client.wait(timeout=8)==0
        finally:
            stop(client)
    finally:
        stop(weston)
        stop(wm)
