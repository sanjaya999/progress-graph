"""Capture only the synthetic app window. Never capture the whole runner desktop."""
import ctypes
import os
from pathlib import Path
import subprocess
import sys
import time

from PIL import ImageGrab

windows = sys.platform == "win32"
binary = Path("target/debug/progress-graph" + (".exe" if windows else ""))
output = Path("shots")
output.mkdir(exist_ok=True)
if windows:
    from ctypes import wintypes
    user = ctypes.WinDLL("user32")
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def window_id(pid):
        found = []
        @callback
        def visit(handle, _):
            owner = wintypes.DWORD()
            user.GetWindowThreadProcessId(wintypes.HWND(handle), ctypes.byref(owner))
            if owner.value == pid and user.IsWindowVisible(wintypes.HWND(handle)):
                title = ctypes.create_unicode_buffer(128)
                user.GetWindowTextW(wintypes.HWND(handle), title, 128)
                if title.value == "Progress Graph":
                    found.append(handle)
            return True
        user.EnumWindows(visit, 0)
        return found[0] if found else None
else:
    finder = Path(os.environ["RUNNER_TEMP"]) / "find-window"
    subprocess.run(["swiftc", "contract/window.swift", "-o", finder], check=True)
    def window_id(pid):
        result = subprocess.check_output([finder, str(pid)], text=True).strip()
        return int(result) if result else None

def capture(screen):
    app = subprocess.Popen([binary], env={**os.environ, "PG_SCREENSHOT": screen})
    try:
        deadline = time.monotonic() + 25
        while not (handle := window_id(app.pid)):
            if app.poll() is not None or time.monotonic() > deadline:
                sys.exit("No application window for " + screen)
            time.sleep(0.3)
        time.sleep(1.3)
        if app.poll() is not None:
            sys.exit("Application stopped during capture")
        try:
            image = ImageGrab.grab(window=handle)
        except (OSError, ValueError, subprocess.CalledProcessError):
            return False
        if min(image.size) < 300:
            return False
        view = image.crop((10, 50, image.width-10, image.height-10)).convert("L")
        if sum(n > 0 for n in view.histogram()) < 12:
            return False
        image.save(output / (screen + ".png"))
        return True
    finally:
        app.kill()
        app.wait()

for name in "login register overview settings ringing ringing-video voice video devices-call period friends more report list dm group newgroup recovery unlock setup details devices empty offline".split():
    for width in ["wide", "narrow"]:
        for mode in ["light", "dark"]:
            if not capture(f"{name}-{width}-{mode}"):
                print("::notice::Window opened but this host does not provide a readable window image.")
                sys.exit(0)
