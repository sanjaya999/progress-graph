"""Feed the actual helper's private pipes. Never print SDP or candidates."""
import json, subprocess, threading, queue, sys, time
from pathlib import Path
binary=Path("target/debug/progress-media"+(".exe" if sys.platform=="win32" else ""))
for n in [2,3]:
    peers=[]
    events=queue.Queue()
    def read(i,process,events):
        for line in process.stdout:
            events.put((i,json.loads(line)))
    def write(i,**data):
        peers[i].stdin.write(json.dumps(data)+"\n")
        peers[i].stdin.flush()
    try:
        for i in range(n):
            p=subprocess.Popen([binary,"--tone"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
            peers.append(p)
            threading.Thread(target=read,args=(i,p,events),daemon=True).start()
        expected={(i,j) for i in range(n) for j in range(n) if i!=j}
        video=expected.copy()
        for i,j in expected:
            write(i,op="add",peer=str(j),polite=i>j)
        deadline=time.monotonic()+45
        while expected or video:
            i,event=events.get(timeout=max(0,deadline-time.monotonic()))
            if 'moving' in event:
                video.discard((i,int(event['moving'])))
            if 'audible' in event:
                expected.discard((i,int(event['audible'])))
            if 'signal' in event:
                write(int(event['peer']),op='receive',peer=str(i),signal=event['signal'])
        print(n,"helpers decoded audio and moving video in every direction")
    finally:
        for p in peers:
            p.kill()
            p.wait()

# A phone that answers from its lock screen misses the first signals, and an app may start over mid-call.
peers, events = [], queue.Queue()
def start(i, generation):
    p = subprocess.Popen([binary, "--tone"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    def pump():
        for line in p.stdout:
            events.put((i, generation, json.loads(line)))
    threading.Thread(target=pump, daemon=True).start()
    return p
def send(i, **data):
    peers[i].stdin.write(json.dumps(data) + "\n")
    peers[i].stdin.flush()
def heard(generation, deaf=0.0):
    """Waits until both hear and see each other. Signals to the second one get lost at first."""
    begin, wanted = time.monotonic(), {(i, k) for i in range(2) for k in ("audible", "moving")}
    while wanted:
        i, age, event = events.get(timeout=max(0, begin + 40 - time.monotonic()))
        if age != generation[i]:
            continue
        wanted -= {(i, k) for k in ("audible", "moving") if k in event}
        if "signal" in event and not (i == 0 and time.monotonic() < begin + deaf):
            send(1 - i, op="receive", peer=str(i), signal=event["signal"])
try:
    peers += [start(0, 0), start(1, 0)]
    send(0, op="add", peer="1", polite=False)
    send(1, op="add", peer="0", polite=True)
    heard([0, 0], deaf=4)
    print("a call connects although the first offer was lost")
    for who in (1, 0):
        peers[who].kill()
        peers[who].wait()
        generation = [int(who == 0), 1]
        peers[who] = start(who, 1)
        send(who, op="add", peer=str(1 - who), polite=who == 1)
        if who == 1:
            send(0, op="restart")
        heard(generation)
        print("a call goes on after", ("the first", "the second")[who], "app started over")
finally:
    for p in peers:
        p.kill()
        p.wait()
