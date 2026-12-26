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
