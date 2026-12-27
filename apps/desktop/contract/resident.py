"""Observe a hidden start and process handoff with an isolated synthetic session."""
import os
import json
from urllib.request import urlopen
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
    server = subprocess.Popen(["node","contract/resident.mjs"], stdout=subprocess.PIPE, text=True)
    port = int(server.stdout.readline())
    env["PG_RESIDENT_PORT"] = str(port)
    def request(path):
        with urlopen(f"http://127.0.0.1:{port}/"+path, timeout=5) as res:
            return json.load(res)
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
        assert request("state") == {"generation":1, "away":True}
        before = process.memory_info().rss
        cpu = process.cpu_percent(interval=15)
        after = process.memory_info().rss
        print(f"Hidden fixture CPU {cpu:.2f}% RSS {after/1048576:.1f} MiB change {(after-before)/1048576:.2f} MiB")
        samples = []
        for i in range(50):
            assert request("burst")["generation"] == i+1
            deadline = time.monotonic()+10
            while request("state")["generation"] == i+1:
                if time.monotonic()>deadline:
                    sys.exit("Failed to reconnect")
                time.sleep(.1)
            assert request("state")["away"]
            samples.append(process.memory_info().rss)
        change = (max(samples[-10:])-max(samples[10:20]))/1048576
        print(f"20,000 events, 50 reconnects, late RSS change {change:.2f} MiB")
        assert change < 12
        subprocess.run([binary, "--background"], env=env, timeout=10, check=True)
        assert not (base / "visible").exists()
        subprocess.run([binary, "progressgraph://chat/dm"], env=env, timeout=10, check=True)
        wait_for("visible")
        subprocess.run([binary], env=env, timeout=10, check=True)
        wait_for("activated")
        assert owner.poll() is None
        request("down")
        time.sleep(60)
        assert request("state")["generation"] == 51
        request("up")
        start = time.monotonic()
        while request("state")["generation"] == 51:
            assert time.monotonic()-start < 42 and owner.poll() is None
            time.sleep(.25)
        wait_for("draft-preserved")
        (base/"draft-preserved").unlink()
        print(f"One minute offline, online again after {time.monotonic()-start:.1f}s")
        # Freeze the client but leave its socket open, like a sleeping laptop.
        process.suspend()
        try:
            time.sleep(12)
        finally:
            process.resume()
        deadline = time.monotonic()+8
        while request("state")["generation"] == 52:
            assert time.monotonic()<deadline and owner.poll() is None
            time.sleep(.25)
        wait_for("draft-preserved")
        print("Reconnected with the draft intact after suspended process resumed")
    finally:
        server.kill()
        server.wait()
        owner.kill()
        owner.wait()

# Losing the pipe without Quit reproduces an unexpected process exit.
with tempfile.TemporaryDirectory() as home:
    base = Path(home)
    env = {**os.environ, "PG_RESIDENT_FIXTURE": home}
    def monitor(data):
        subprocess.run([binary, "--monitor"], input=data, env=env,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=10)

    monitor(b"HQ")
    assert not (base / "restarted").exists()
    monitor(b"H")
    deadline = time.monotonic() + 45
    while not (base / "hidden").is_file() or not (base / "hidden").read_text():
        if time.monotonic() > deadline:
            sys.exit("Crash recovery did not start")
        time.sleep(.1)
    restarted = psutil.Process(int((base / "hidden").read_text()))
    try:
        monitor(b"H")
        assert "restart suppressed" in (base / "events.log").read_text()
        assert restarted.is_running() and not (base / "visible").exists()
    finally:
        restarted.kill()
        restarted.wait(timeout=10)
