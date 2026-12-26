"""Exercise the real device module with two independent PulseAudio sinks."""
import json, queue, subprocess, threading, time
from pathlib import Path
binary = Path("target/debug/progress-media")
events = queue.Queue()
children = []
def read(index, pipe):
    for header in pipe:
        msg = json.loads(header)
        if "frame" in msg:
            size = msg["width"] * msg["height"] * 4
            if len(pipe.read(size)) != size:
                break
        else:
            events.put((index, msg))

def send(index, **data):
    children[index].stdin.write((json.dumps(data)+"\n").encode())
    children[index].stdin.flush()

try:
    for i in range(2):
        p = subprocess.Popen([binary] + (["--tone"] if i else []),
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        children.append(p)
        threading.Thread(target=read,args=(i,p.stdout),daemon=True).start()
    for i in range(2):
        send(i,op="add",peer=str(1-i),polite=bool(i))
    deadline = time.monotonic()+35
    while True:
        i,msg = events.get(timeout=max(0,deadline-time.monotonic()))
        if "inputs" in msg:
            print("Available inputs / outputs", len(msg["inputs"]), len(msg["outputs"]),flush=True)
        if "error" in msg:
            raise RuntimeError("Native audio initialization or exchange failed")
        if "signal" in msg:
            send(1-i,op="receive",peer=str(i),signal=msg["signal"])
        if i == 1 and "audible" in msg:
            print("Remote receiver decoded the virtual microphone through the platform audio module")
            break
finally:
    for p in children:
        p.kill()
        p.wait()
