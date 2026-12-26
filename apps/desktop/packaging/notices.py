"""Collects the licence texts of everything built into the app for this system in one file."""
import json
import pathlib
import subprocess
import sys

host = next(line.split()[1] for line in subprocess.check_output(["rustc", "-vV"], text=True).splitlines() if line.startswith("host:"))
metadata = json.loads(subprocess.check_output(["cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", host]))
rtc = json.loads(subprocess.check_output(["cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", host], cwd="media"))
metadata["packages"] = list({p["id"]:p for p in metadata["packages"] + rtc["packages"]}.values())
texts, bare = {}, []
for package in sorted(metadata["packages"], key=lambda p: p["name"]):
    if package["source"] is None:
        continue
    name = f"{package['name']} {package['version']}"
    folder = pathlib.Path(package["manifest_path"]).parent
    files = [f for f in folder.iterdir() if f.is_file() and f.name.upper().startswith(("LICEN", "COPYING", "NOTICE", "UNLICENSE"))]
    for file in files:
        texts.setdefault(file.read_text("utf-8", "replace").strip(), []).append(name)
    if not files:
        bare.append(f"{name}: {package['license'] or 'see its repository'} {package['repository'] or ''}")
with open(sys.argv[1], "w", encoding="utf-8") as out:
    out.write("Progress Graph includes this software.\n")
    for text, names in texts.items():
        out.write(f"\n{'=' * 80}\n{', '.join(names)}\n\n{text}\n")
    out.write(f"\n{'=' * 80}\nWithout a licence file of their own:\n\n" + "\n".join(bare) + "\n")
print(f"{len(texts)} texts, {len(bare)} without one")
