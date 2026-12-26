"""Packs a folder with the app into an installer and an update package. Runs on the system it packs for.

Linux:   one AppImage. Windows: Setup.exe. macOS: a disk image with a signed app.
"""
import argparse
import pathlib
import plistlib
import shutil
import subprocess
import sys

parser = argparse.ArgumentParser()
for name in ("id", "title", "version", "exe", "dir", "channel", "out", "icon"):
    parser.add_argument(f"--{name}", required=True)
parser.add_argument("--bundle", default="")
parser.add_argument("--scheme", default="")
parser.add_argument("--sign", default="", help="macOS signing identity")
parser.add_argument("--keychain", default="")
a = parser.parse_args()
here = pathlib.Path(__file__).parent
out = pathlib.Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
source = pathlib.Path(a.dir).resolve()
exe = a.exe + (".exe" if sys.platform == "win32" else "")


def run(*command):
    subprocess.run([str(part) for part in command], check=True)


extra = []
if sys.platform == "darwin":
    app = out / f"{a.title}.app"
    shutil.rmtree(app, ignore_errors=True)
    shutil.copytree(source, app / "Contents/MacOS")
    (app / "Contents/Resources").mkdir()
    # Text beside the programs would each need a signature of its own.
    for file in (app / "Contents/MacOS").iterdir():
        if file.suffix in (".txt", ".sh", ".tsv", ".md"):
            shutil.move(file, app / "Contents/Resources" / file.name)
    iconset = out / "icon.iconset"
    iconset.mkdir(exist_ok=True)
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            suffix = "@2x" if scale == 2 else ""
            run("sips", "-z", size * scale, size * scale, a.icon, "--out", iconset / f"icon_{size}x{size}{suffix}.png")
    run("iconutil", "-c", "icns", iconset, "-o", app / "Contents/Resources/icon.icns")
    shutil.rmtree(iconset)
    info = {
        "CFBundleName": a.title,
        "CFBundleDisplayName": a.title,
        "CFBundleIdentifier": a.bundle,
        "CFBundleExecutable": a.exe,
        "CFBundleIconFile": "icon",
        "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": a.version,
        "CFBundleVersion": a.version,
        "LSMinimumSystemVersion": "13.0",
        "NSHighResolutionCapable": True,
        "NSMicrophoneUsageDescription": "For voice notes and calls.",
        "NSCameraUsageDescription": "For video calls.",
        "NSLocalNetworkUsageDescription": "For calls with people on the same network.",
    }
    if a.scheme:
        info["CFBundleURLTypes"] = [{"CFBundleURLName": a.bundle, "CFBundleURLSchemes": [a.scheme]}]
    with (app / "Contents/Info.plist").open("wb") as file:
        plistlib.dump(info, file)
    source = app
    # "-" signs without an identity: it runs, but every update asks for the keychain again.
    extra = ["--noInst", "--signAppIdentity", a.sign or "-", "--signEntitlements", here / "macos.entitlements"]
    if a.keychain:
        extra += ["--keychain", a.keychain]
elif sys.platform == "win32":
    from PIL import Image

    icon = out / "icon.ico"
    Image.open(a.icon).save(icon, sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    a.icon = icon
    extra = ["--icon", icon, "--aumid", "ProgressGraph.Desktop", "--noPortable", "--skipVeloAppCheck"]
else:
    extra = ["--icon", a.icon, "--categories", "Network;InstantMessaging"]

run("vpk", "pack", "--packId", a.id, "--packTitle", a.title, "--packAuthors", "Progress Graph", "--packVersion", a.version,
    "--packDir", source, "--mainExe", exe, "--channel", a.channel, "--delta", "None", "--outputDir", out, *extra)

if sys.platform == "darwin":
    shutil.rmtree(source)
    stage = out / "stage"
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir()
    run("ditto", "-x", "-k", out / f"{a.id}-{a.channel}-Portable.zip", stage)
    packed = next(stage.glob("*.app"))
    run("codesign", "--verify", "--deep", "--strict", "--verbose=2", packed)
    (stage / "Applications").symlink_to("/Applications")
    run("hdiutil", "create", "-volname", a.title, "-srcfolder", stage, "-ov", "-format", "UDZO", out / f"{a.id}-{a.channel}.dmg")
    shutil.rmtree(stage)
