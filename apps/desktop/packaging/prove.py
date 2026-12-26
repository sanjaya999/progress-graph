"""Installs, updates, breaks and repairs a small stand-in app for real, on the system this runs on.

It is packed the same way as the app and uses the same updater, but builds in a minute.
"""
import base64
import http.server
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

import feed

here = pathlib.Path(__file__).resolve().parent
channel = sys.argv[1]
root = pathlib.Path(tempfile.mkdtemp()).resolve()
site, home, log = root / "site", root / "home", root / "log"
site.mkdir()
home.mkdir()
key = Ed25519PrivateKey.generate()
windows, mac = sys.platform == "win32", sys.platform == "darwin"
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), lambda *a: http.server.SimpleHTTPRequestHandler(*a, directory=str(site)))
threading.Thread(target=server.serve_forever, daemon=True).start()
env = os.environ | {
    "PROBE_LOG": str(log),
    "PROBE_DIR": str(root / "state"),
    "PROBE_FEED": f"http://127.0.0.1:{server.server_port}",
    "PROBE_KEY": base64.b64encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode(),
}
if not windows and not mac:
    env |= {"XDG_DATA_HOME": str(home / "data"), "XDG_CONFIG_HOME": str(home / "config")}


def pack(version, broken=False):
    build = os.environ | {"PROBE_VERSION": version} | ({"PROBE_BROKEN": "1"} if broken else {})
    subprocess.run(["cargo", "build", "--release", "--example", "probe"], cwd=here.parent / "updater", env=build, check=True)
    folder, out = root / f"app-{version}", root / f"out-{version}"
    folder.mkdir()
    name = "probe.exe" if windows else "probe"
    shutil.copy(here.parent / "updater/target/release/examples" / name, folder / name)
    subprocess.run([sys.executable, here / "pack.py", "--id", "ProgressProbe", "--title", "Progress Probe", "--version", version,
                    "--exe", "probe", "--dir", folder, "--channel", channel, "--out", out, "--bundle", "app.progress-graph.probe",
                    "--icon", here.parent / "assets" / ("icon.ico" if windows else "icon.png")], check=True)
    (site / version).mkdir()
    for file in out.glob("*-full.nupkg"):
        shutil.copy(file, site / version)
    return out, json.loads((out / f"releases.{channel}.json").read_text("utf-8-sig"))["Assets"]


def publish(*releases, signer=key):
    (site / f"desktop-{channel}.feed").write_bytes(feed.signed(feed.merge(sum(releases, []), []), channel, signer))


def lines():
    return log.read_text().splitlines() if log.exists() else []


def wait(what, since, seconds=60):
    """Waits for a line after position `since`."""
    end = time.time() + seconds
    while time.time() < end:
        if any(line.startswith(what) for line in lines()[since:]):
            print(f"ok   {what}", flush=True)
            time.sleep(1)
            return
        time.sleep(0.2)
    raise SystemExit(f"FAIL expected {what!r}, saw {lines()[since:]}")


def launch(program, *args):
    since = len(lines())
    subprocess.run([str(program), *args], env=env, timeout=120, check=False)
    return since


def step(text):
    print(f"\n== {text}", flush=True)


one, feed1 = pack("1.0.0")
_, feed2 = pack("1.1.0")
_, feed3 = pack("1.2.0", broken=True)

step("Install")
publish(feed1)
if windows:
    subprocess.run([str(next(one.glob("*Setup.exe"))), "--silent", "--installto", str(home / "probe")], env=env, check=True, timeout=120)
    program = home / "probe/current/probe.exe"
elif mac:
    volume = root / "volume"
    subprocess.run(["hdiutil", "attach", str(next(one.glob("*.dmg"))), "-mountpoint", str(volume), "-nobrowse"], check=True)
    subprocess.run(["ditto", str(volume / "Progress Probe.app"), str(home / "Progress Probe.app")], check=True)
    subprocess.run(["hdiutil", "detach", str(volume)], check=True)
    program = home / "Progress Probe.app/Contents/MacOS/probe"
else:
    download = root / "Downloads" / "Probe (1).AppImage"
    download.parent.mkdir()
    shutil.copy(next(one.glob("*.AppImage")), download)
    download.chmod(0o755)
    program = home / "data/progress-probe/progress-probe.AppImage"
    since = launch(download)
    wait("1.0.0", since)
    assert program.exists() and (home / "data/applications/progress-probe.desktop").exists()
time.sleep(3)
since = launch(program)
wait("1.0.0", since)
wait("current", since)

step("A list signed by someone else changes nothing")
publish(feed1, feed2, signer=Ed25519PrivateKey.generate())
since = launch(program, "--now")
wait("1.0.0", since)
wait("refused", since)

step("A changed package is not applied")
publish(feed1, feed2)
package = next((site / "1.1.0").glob("*.nupkg"))
good = package.read_bytes()
package.write_bytes(good[:-1] + bytes([good[-1] ^ 1]))
since = launch(program, "--now")
wait("refused", since)
package.write_bytes(good)

step("Update downloads, waits, and is applied on the next start")
since = launch(program)
wait("ready 1.1.0", since)
since = launch(program, "--background")
wait("1.1.0 --background", since)

step("A version that crashes gives way to the last good one")
publish(feed1, feed2, feed3)
since = launch(program, "--now")
wait("1.2.0", since)
wait("crashed", since)
time.sleep(3)
for _ in range(2):
    since = launch(program)
    wait("crashed", since)
since = launch(program, "--background")
wait("1.1.0 --background", since, 120)
wait("current", since)

step("Remove")
if windows:
    subprocess.run([str(home / "probe/Update.exe"), "--silent", "uninstall"], env=env, check=False, timeout=120)
    wait("uninstalled", 0)
    time.sleep(3)
    assert not program.exists()
elif not mac:
    launch(program, "--remove")
    assert not program.exists() and not (home / "data/applications/progress-probe.desktop").exists()
print("\nAll passed")
