"""Two isolated, short-lived GNOME sessions. No raw server responses in logs."""
import os, subprocess as sp, json, time, secrets, tempfile, re
from pathlib import Path
from urllib.request import Request, urlopen

run = os.environ["GITHUB_RUN_ID"]
assert run.isdigit()
base = "https://progress-graph.vercel.app/api/"
def api(path, method="GET", body=None, token=None):
    headers = {"Content-Type":"application/json","User-Agent":"Desktop/1.0"}
    if token:
        headers["Authorization"] = "Bearer "+token
    req = Request(base+path, data=json.dumps(body).encode() if body is not None else None,
                  method=method,headers=headers)
    with urlopen(req,timeout=20) as res:
        return json.load(res)

def wait(check,seconds=30):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        value=check()
        if value:
            return value
        time.sleep(1)
    raise RuntimeError("Expected state did not arrive")

class Session:
    def run(self,*args,data=None,soft=False):
        p=sp.run(list(map(str,args)),input=data,env=self.env,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=30)
        if not soft and p.returncode:
            raise RuntimeError("Failed "+args[0])
        return p.stdout

    def start(self,*args):
        return sp.Popen(args,env=self.env,stdout=sp.DEVNULL,stderr=sp.DEVNULL)

    def window(self,title="Progress Graph"):
        ids=self.run("xdotool","search","--onlyvisible","--name","^"+title+"$",soft=True).splitlines()
        return ids[0].decode() if ids else None

    def click(self,x,y,w=None):
        self.run("xdotool","mousemove","--window",w or self.w,x,y)
        time.sleep(.25)
        self.run("xdotool","click",1)
        time.sleep(.5)

    def type(self,value):
        self.run("xdotool","type","--delay",25,"--file","-",data=value.encode())

    def key(self,key):
        self.run("xdotool","key",key)
        time.sleep(.5)

    def pixels(self,w=None):
        return self.run("import","-window",w or self.w,"png:-")

    def words(self,w=None):
        img=self.run("convert","-","-resize","200%","-colorspace","Gray","png:-",data=self.pixels(w))
        return self.run("tesseract","stdin","stdout","--psm","11","tsv",data=img).decode().splitlines()

    def find(self,word,w=None):
        for row in self.words(w):
            cols=row.split("\t")
            if len(cols)==12 and cols[-1].lower().strip(".,:")==word.lower():
                x,y,a,b=map(int,cols[6:10])
                return ((2*x+a)//4,(2*y+b)//4)

    def shot(self,name,w=None):
        assert self.ready
        Path("shots",self.side+"-"+name+".png").write_bytes(self.pixels(w))

    def __init__(self,side,display):
        self.side=side
        self.ready=False
        home=Path(tempfile.mkdtemp())
        (home/".asoundrc").write_text("pcm.!default { type pulse }\nctl.!default { type pulse }\n")
        self.env=dict(os.environ,HOME=str(home),DISPLAY=display,XDG_RUNTIME_DIR=str(home),
                      XDG_DATA_HOME=str(home/"data"),XDG_CONFIG_HOME=str(home/"config"),XDG_CACHE_HOME=str(home/"cache"),
                      XDG_CURRENT_DESKTOP="GNOME")
        self.start("Xvfb",display,"-screen","0","1366x980x24","-nolisten","tcp")
        time.sleep(1)
        addr=self.run("dbus-launch").decode().splitlines()
        self.env.update(dict(line.split("=",1) for line in addr if line.startswith("DBUS_SESSION_BUS_ADDRESS=")))
        self.run("dbus-update-activation-environment","DISPLAY","HOME","XDG_RUNTIME_DIR","XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_CURRENT_DESKTOP")
        self.run("gnome-keyring-daemon","--unlock","--components=secrets",data=secrets.token_bytes(12).hex().encode())
        self.start("openbox")
        self.start("dunst")
        self.run("pulseaudio","--start","--exit-idle-time=-1")
        for name in ["mic","speaker"]:
            self.run("pactl","load-module","module-null-sink","sink_name="+name)
        self.run("pactl","set-default-source","mic.monitor")
        self.run("pactl","set-default-sink","speaker")
        print(side,"registering")
        email="e2e-desktop"+run+"-"+side+"@example.com"
        password=secrets.token_hex(18)+"Aa1"
        print("::add-mask::"+password)
        self.token=api("auth/register","POST",dict(email=email,name="Test "+side.upper(),password=password))["token"]
        print("::add-mask::"+self.token)
        self.start("/opt/progress-graph/progress-graph.AppImage")
        self.w=wait(self.window,90)
        self.run("xdotool","windowactivate","--sync",self.w)
        time.sleep(6)
        self.click(640,298)
        self.type(email)
        self.click(640,346)
        self.type(password)
        self.click(640,394)
        time.sleep(12)
        self.click(646,32)
        time.sleep(6)
        print(side,"setting up messaging")
        self.click(640,345)
        self.username="dt"+run+side
        self.type(self.username)
        self.click(640,393)
        time.sleep(7)
        profile=wait(lambda:self.get("me").get("profile"))
        assert profile["username"]==self.username and profile.get("publicKey")
        self.uid=profile["id"]
        # Never save the recovery code or any part of its screen.
        saved=self.find("saved")
        if saved:
            self.click(*saved)
        else:
            for y in range(380,493,12):
                self.click(640,y)
                if self.find("group"):
                    break
        time.sleep(4)
        self.click(712,32)
        time.sleep(4)
        assert self.find("friends") or self.find("friend") or self.find("username")
        self.ready=True
        self.shot("people")

    def get(self,route):
        return api("social/"+route,token=self.token)

    def send(self,message):
        self.click(780,828)
        self.type(message)
        self.click(1130,828)
        time.sleep(5)

a=Session("a",":91")
b=Session("b",":92")
assert a.uid!=b.uid
print("Pairing the two registered IDs")
api("social/friends","POST",{"userId":b.uid},a.token)
api("social/friends/"+a.uid,"PUT",{},b.token)
time.sleep(6)
a.key("ctrl+r")
time.sleep(5)
a.shot("friends")
assert [p["id"] for p in a.get("friends")["friends"]]==[b.uid]
a.click(975,372)
time.sleep(8)
a.shot("chat")
a.send("Morning")
a.shot("sent")
b.click(646,32)
time.sleep(5)
b.shot("list")
b.click(247,183)
time.sleep(5)
b.shot("received")
assert b.find("Morning")
b.send("Afternoon")
a.shot("both")
assert a.find("Afternoon") or b.find("Afternoon")

def room():
    rows=a.get("conversations")["conversations"]
    assert len(rows)==1 and {m["person"]["id"] for m in rows[0]["members"]}=={a.uid,b.uid}
    return rows[0]
def seen():
    r=room()
    return all(m["seenSeq"]>=r["lastSeq"] for m in r["members"])
wait(seen)
print("Both clients decrypted text and advanced seen positions")

def tone(s,hz):
    p=sp.Popen(["sox","-n","-r","48000","-c","1","-b","16","-e","signed","-t","raw","-","synth","80","sine",str(hz),"vol","0.32"],env=s.env,stdout=sp.PIPE,stderr=sp.DEVNULL)
    player=sp.Popen(["pacat","--device=mic","--rate=48000","--channels=1"],env=s.env,stdin=p.stdout,stderr=sp.DEVNULL)
    p.stdout.close()
    return player

def hear(s,hz):
    from array import array
    import math
    samples=array("h",s.run("timeout","4","parec","--device=speaker.monitor","--channels=1","--rate=8000","--format=s16le",soft=True))
    def energy(offset):
        window=samples[offset:offset+800]
        return sum(sum(x*f(i*math.tau*hz/8000) for i,x in enumerate(window))**2 for f in [math.sin,math.cos])**.5/800
    return sum(energy(j)>50 for j in range(0,len(samples)-800,800))>=3

missing=[]
def attempt(name,check):
    try:
        check()
        print("Passed",name)
    except Exception as err:
        print("Failed",name,type(err).__name__)
        missing.append(name)
        for s in (a,b):
            if s.window(): s.shot(name+"-failed")

def exchange_call():
    caller=callee=None
    feeds=[tone(a,590),tone(b,940)]
    try:
        a.click(985,133)
        caller=wait(lambda:a.window("Progress Graph call"),10)
        callee=wait(lambda:b.window("Progress Graph call"),20)
        b.shot("ring",callee)
        b.click(178,401,callee)
        wait(lambda:(room()["call"] or {}).get("status")=="active",15)
        time.sleep(8)
        a.shot("talk",caller)
        b.shot("talk",callee)
        assert hear(a,940) and hear(b,590)
    finally:
        for p in feeds:p.terminate()
        if caller:a.click(315,401,caller)
    wait(lambda:not room()["call"] and not b.window("Progress Graph call"))

def reaction():
    b.click(497,201)
    b.shot("menu")
    b.click(472,266)
    wait(lambda:any(m["reactions"] for m in b.get("conversations/"+room()["id"]+"/messages")["messages"]),10)
    a.shot("reaction")

def reply():
    if not b.find("Reply"):
        b.click(497,201)
    b.shot("before-reply")
    b.click(750,266)
    b.shot("replying")
    b.click(780,872)
    b.type("Sunrise")
    b.click(1130,872)
    time.sleep(7)
    b.shot("replied")
    a.shot("reply")
    assert a.find("Sunrise") and room()["lastSeq"] >= 3

def picture():
    a.click(526,827)
    time.sleep(4)
    print("File chooser active", a.run("xdotool","getactivewindow").strip()!=a.w.encode())
    a.key("ctrl+l")
    a.type(os.environ["RUNNER_TEMP"]+"/sky.png")
    a.key("Return")
    time.sleep(1)
    a.key("Return")
    time.sleep(10)
    b.shot("picture")
    coords=b.find("picture") or b.find("view")
    assert coords
    b.click(*coords)
    time.sleep(6)
    b.shot("opened")
    assert not b.find("picture")

def voice():
    feed=tone(a,700)
    try:
        a.click(574,828)
        a.shot("recording")
        time.sleep(4)
        a.click(580,828)
        time.sleep(7)
        b.shot("note")
        coords=b.find("Play") or b.find("voice")
        assert coords
        b.click(*coords)
        assert hear(b,700)
    finally:
        feed.terminate()

def notice():
    b.key("alt+F4")
    wait(lambda:not b.window())
    time.sleep(3)
    a.send("Clouds")
    time.sleep(5)
    b.run("dunstctl","close-all")
    time.sleep(1)
    archive=b.run("dunstctl","history")
    assert b"Clouds" in archive
    b.start("/opt/progress-graph/progress-graph.AppImage")
    b.w=wait(b.window)
    time.sleep(5)
    b.shot("reopened")

for check in [reaction,reply,voice,picture,exchange_call,notice]:
    attempt(check.__name__,check)
assert not missing
