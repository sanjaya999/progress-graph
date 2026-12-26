"""Observe a hidden start and process handoff with an isolated synthetic session."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import psutil

binary = Path("target/debug/progress-graph" + (".exe" if os.name == "nt" else "")).resolve()

with tempfile.TemporaryDirectory() as home:
    base = Path(home)
    env = {**os.environ, "PG_RESIDENT_FIXTURE": home}
    owner = subprocess.Popen([binary, "--background"], env=env)
    def wait_for(label):
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            if owner.poll() is not None:
                sys.exit("Resident process stopped")
            marker = base / label
            if marker.exists() and marker.read_text() == str(owner.pid):
                return
            time.sleep(.2)
        sys.exit("Resident state missing: " + label)

    try:
        wait_for("hidden")
        assert not (base / "visible").exists()
        process = psutil.Process(owner.pid)
        time.sleep(2)
        before = process.memory_info().rss
        cpu = process.cpu_percent(interval=15)
        after = process.memory_info().rss
        print(f"Hidden fixture CPU {cpu:.2f}% RSS {after/1048576:.1f} MiB change {(after-before)/1048576:.2f} MiB")
        subprocess.run([binary, "--background"], env=env, timeout=10, check=True)
        assert not (base / "visible").exists()
        subprocess.run([binary, "progressgraph://chat/dm"], env=env, timeout=10, check=True)
        wait_for("visible")
        subprocess.run([binary], env=env, timeout=10, check=True)
        wait_for("activated")
        assert owner.poll() is None
    finally:
        owner.kill()
        owner.wait()
