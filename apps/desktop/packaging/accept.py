"""Installs the real packages on a clean system, opens the app and removes it again.

accept.py <folder with the downloads> <screenshot.png>
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

downloads, shot = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()


def run(*command, **more):
    print("+", *command, flush=True)
    return subprocess.run([str(c) for c in command], check=more.pop("check", True), timeout=more.pop("timeout", 180), **more)


def until(what, test, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        if value := test():
            print("ok  ", what, flush=True)
            return value
        time.sleep(0.5)
    raise SystemExit(f"FAIL {what}")


def alive(pattern):
    return subprocess.run(["pgrep", "-f", pattern], capture_output=True).returncode == 0


if sys.platform == "linux":
    home = pathlib.Path(tempfile.mkdtemp())
    os.environ |= {"HOME": str(home), "XDG_DATA_HOME": str(home / "data"), "XDG_CONFIG_HOME": str(home / "config"), "XDG_RUNTIME_DIR": str(home), "LIBGL_ALWAYS_SOFTWARE": "1"}
    os.environ.pop("WAYLAND_DISPLAY", None)
    run("sudo", "apt-get", "install", "-y", downloads / "Progress-Graph-Linux.deb", timeout=400)
    run("desktop-file-validate", "/usr/share/applications/progress-graph.desktop")
    installed = home / "data/progress-graph/progress-graph.AppImage"
    subprocess.Popen(["/opt/progress-graph/progress-graph.AppImage"])
    until("installs into the home folder", installed.exists)
    window = until("window opens", lambda: subprocess.run(["xdotool", "search", "--onlyvisible", "--name", "^Progress Graph$"], capture_output=True, text=True).stdout.split())
    time.sleep(8)
    run("import", "-window", window[0], shot)
    colours = int(subprocess.check_output(["identify", "-format", "%k", str(shot)], text=True))
    assert colours > 50, "The window is blank"
    run("desktop-file-validate", home / "data/applications/progress-graph.desktop")
    environ = pathlib.Path(f"/proc/{subprocess.check_output(['pgrep', '-nx', 'progress-graph'], text=True).strip()}/environ").read_text()
    assert f"APPIMAGE={installed}" in environ, "Runs from the installed copy"
    appdir = next(x[7:] for x in environ.split("\0") if x.startswith("APPDIR="))
    run(next(pathlib.Path(appdir).rglob("progress-media")), "--probe")
    # A second start hands over to the first one.
    second = subprocess.run([str(installed)], timeout=30)
    assert second.returncode == 0
    run("pkill", "-x", "progress-graph")
    time.sleep(3)
    run(installed, "--remove")
    assert not installed.exists() and not (home / "data/applications/progress-graph.desktop").exists()
    print("ok   removes itself")
    run("sudo", "apt-get", "remove", "-y", "progress-graph")
elif sys.platform == "win32":
    import winreg

    run(downloads / "Progress-Graph-Windows.exe", "--silent")
    base = pathlib.Path(os.environ["LOCALAPPDATA"]) / "ProgressGraph"
    exe = base / "current/progress-graph.exe"
    until("installs", exe.exists)
    menu = pathlib.Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs"
    until("start menu entry", lambda: list(menu.rglob("Progress Graph.lnk")))
    window = "(Get-Process progress-graph -ErrorAction SilentlyContinue | Where-Object MainWindowTitle -eq 'Progress Graph').Count"
    if subprocess.run(["powershell", "-c", window], capture_output=True, text=True).stdout.strip() in ("", "0"):
        subprocess.Popen([str(exe)])
    until("window opens", lambda: subprocess.run(["powershell", "-c", window], capture_output=True, text=True).stdout.strip() not in ("", "0"))
    time.sleep(8)
    from PIL import ImageGrab

    ImageGrab.grab().save(shot)
    clean = {"SystemRoot": os.environ["SystemRoot"], "PATH": os.environ["SystemRoot"] + r"\System32"}
    run(exe.with_name("pg-voice.exe"), "-version", env=clean, stdout=subprocess.DEVNULL)
    run(exe.with_name("progress-media.exe"), "--probe", env=clean)
    print("ok   voice helper runs without developer tools")
    def known(key):
        try:
            winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Software\\Classes\\" + key).Close()
            return True
        except FileNotFoundError:
            return False

    # A click on a notification is such a link.
    until("opens its links and names its notifications", lambda: known("progressgraph") and known("AppUserModelId\\ProgressGraph.Desktop"))
    before = subprocess.run(["powershell", "-c", "(Get-Process progress-graph).Count"], capture_output=True, text=True).stdout
    os.startfile("progressgraph://chat/none")
    time.sleep(5)
    assert subprocess.run(["powershell", "-c", "(Get-Process progress-graph).Count"], capture_output=True, text=True).stdout == before
    print("ok   a link goes to the running app")
    run(base / "Update.exe", "--silent", "uninstall", check=False)
    until("uninstalls", lambda: not exe.exists())
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            winreg.QueryValueEx(key, "Progress Graph")
        raise SystemExit("FAIL still starts at sign-in")
    except FileNotFoundError:
        print("ok   no longer starts at sign-in")
    assert not known("progressgraph") and not known("AppUserModelId\\ProgressGraph.Desktop"), "Links are left behind"
else:
    image = next(downloads.glob("*.dmg"))
    volume = pathlib.Path(tempfile.mkdtemp())
    run("hdiutil", "attach", image, "-mountpoint", volume, "-nobrowse")
    app = pathlib.Path("/Applications/Progress Graph.app")
    run("ditto", volume / app.name, app)
    run("hdiutil", "detach", volume)
    run("codesign", "--verify", "--deep", "--strict", "--verbose=2", app)
    run("codesign", "-d", "-r-", "--entitlements", "-", app)
    run("open", app)
    until("starts", lambda: alive("Progress Graph.app/Contents/MacOS/progress-graph"))
    time.sleep(10)
    assert alive("Progress Graph.app/Contents/MacOS/progress-graph"), "Still runs"
    script = """
import CoreGraphics
let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String:Any]]
for w in all where (w["kCGWindowOwnerName"] as? String) == "Progress Graph" && (w["kCGWindowLayer"] as? Int) == 0 { print(w["kCGWindowNumber"]!) }
"""
    number = until("window opens", lambda: subprocess.run(["swift", "-"], input=script, capture_output=True, text=True).stdout.split())
    run("screencapture", "-x", "-l", number[0], shot, check=False)
    run(app / "Contents/MacOS/progress-media", "--probe")
    run(app / "Contents/MacOS/pg-voice", "-version", stdout=subprocess.DEVNULL)
    run("pkill", "-f", "Progress Graph.app/Contents/MacOS/progress-graph")
    shutil.rmtree(app)
print("All passed")
