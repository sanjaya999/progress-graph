"""Export the license inventory of dependencies selected for this runner."""
import json
import pathlib
import subprocess

host = next(
    line.split()[1]
    for line in subprocess.check_output(["rustc", "-vV"], text=True).splitlines()
    if line.startswith("host:")
)
metadata = json.loads(subprocess.check_output([
    "cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", host,
]))
with pathlib.Path("licenses.tsv").open("w", encoding="utf-8") as report:
    for package in metadata["packages"]:
        license_info = package["license"] or package["license_file"] or "UNKNOWN"
        report.write(f"{package['name']}\t{package['version']}\t{license_info}\n")
