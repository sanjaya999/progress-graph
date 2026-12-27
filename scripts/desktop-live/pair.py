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
a.click(*wait(lambda:a.find("Message")))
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
assert a.find("Afternoon")
