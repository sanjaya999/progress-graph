"""Test signed discovery on loopback, then let the released app install on next launch.

Only the test process can select a loopback source. The installed executable,
its update state and the real installers are never edited by this script.
"""
import base64
import functools
import http.server
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import psutil
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
import feed

channel = sys.argv[1]
folder = Path(tempfile.mkdtemp())
windows = sys.platform == "win32"
mac = sys.platform == "darwin"
home = Path.home()
old = {"linux-x64":"Linux.AppImage", "win-x64":"Windows.exe",
       "osx-arm64":"Mac-Apple-Silicon.dmg","osx-x64":"Mac-Intel.dmg"}[channel]
installer = folder / ("Progress-Graph-"+old)
site = Path("updates").resolve()
assets = json.loads((site/f"releases.{channel}.json").read_bytes())["Assets"]
packages = [a for a in assets if a["Version"]=="0.1.2" and a["Type"]=="Full"]
assert len(packages)==1
key = Ed25519PrivateKey.generate()
(site/f"desktop-{channel}.feed").write_bytes(feed.signed(packages,channel,key))
server = http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(site)))
threading.Thread(target=server.serve_forever,daemon=True).start()

def run(*args, **kw):
    subprocess.run(args,check=True,timeout=180,**kw)

def wait(label,check):
    until = time.monotonic()+100
    while time.monotonic()<until:
        if check():
            print("Passed",label,flush=True)
            return
        time.sleep(.5)
    raise TimeoutError(label)

def clients():
    for p in psutil.process_iter(["name","cmdline","status"]):
        if p.info["status"] != psutil.STATUS_ZOMBIE and p.info["name"] in ("progress-graph","progress-graph.exe"):
            yield p

def running():
    return any("--monitor" not in (p.info["cmdline"] or []) for p in clients())

run("curl","-fsSL","--retry","4","-o",installer,
    "https://github.com/sanjaya999/progress-graph/releases/download/desktop-v0.1.1/"+installer.name)
if windows:
    state = Path(os.environ["APPDATA"])/"progress-graph"
    program = Path(os.environ["LOCALAPPDATA"])/"ProgressGraph/current/progress-graph.exe"
    run(installer,"--silent")
    wait("Windows installation",program.exists)
elif mac:
    state = home/"Library/Application Support/progress-graph"
    app = Path("/Applications/Progress Graph.app")
    program = app/"Contents/MacOS/progress-graph"
    volume = folder/"volume"
    volume.mkdir()
    run("hdiutil","attach",installer,"-mountpoint",volume,"-nobrowse")
    run("ditto",volume/app.name,app)
    run("hdiutil","detach",volume)
    run("codesign","--verify","--deep","--strict",app)
else:
    state = folder/"config/progress-graph"
    os.environ.update(XDG_CONFIG_HOME=str(state.parent),XDG_DATA_HOME=str(folder/"data"),LIBGL_ALWAYS_SOFTWARE="1")
    program = folder/"data/progress-graph/progress-graph.AppImage"
    installer.chmod(0o755)
    subprocess.Popen([installer])
    wait("AppImage installation",program.exists)

def launch():
    if mac:
        run("open",app)
    else:
        subprocess.Popen([program])

def read():
    try:
        return json.loads((state/"updates.json").read_bytes())
    except (FileNotFoundError,json.JSONDecodeError):
        return {}

if windows or mac:
    time.sleep(3)
    if not running():
        launch()
wait("Released version started",lambda: read().get("running")=="0.1.1" and running())
time.sleep(5)
assert running()
# Stop the watchdog first to avoid simulating a crash on a deliberate stop.
for monitor in (True,False):
    for proc in clients():
        if ("--monitor" in (proc.info["cmdline"] or [])) == monitor:
            proc.kill()
            proc.wait(15)
wait("Stopped released app",lambda:not running())

env = os.environ | {
    "PG_TEST_PORT":str(server.server_port),
    "PG_TEST_VERIFY":base64.b64encode(key.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)).decode(),
    "PG_TEST_STATE":str(state),
}
if mac or windows:
    env["PG_TEST_BINARY"]=str(program)
else:
    run(program,"--appimage-extract",cwd=folder,stdout=subprocess.DEVNULL)
    env["PG_TEST_BINARY"]=str(next((folder/"squashfs-root").rglob("usr/bin/progress-graph")))
    env["APPIMAGE"]=str(program)
run("cargo","test","--locked","--manifest-path","updater/Cargo.toml","released_install","--","--ignored",env=env)
assert read()["ready"]["Version"]=="0.1.2"
server.shutdown()
print("Starting unchanged 0.1.1 with its downloaded update",flush=True)
launch()
wait("New version restarted",lambda:read().get("running")=="0.1.2" and running())
wait("New version reported healthy",lambda:read().get("good")=="0.1.2" and running())
assert read().get("ready") is None
if mac:
    run("codesign","--verify","--deep","--strict",app)
