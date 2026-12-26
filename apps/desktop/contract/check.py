"""Reject sensitive test output before forwarding a summary to Actions."""
import os
from pathlib import Path
import shutil
import imageio_ffmpeg
import re
import subprocess
import sys

# Only for runner fixtures. The application uses the installed FFmpeg.
tools = Path(os.environ["RUNNER_TEMP"]) / "voice-tools"
tools.mkdir(exist_ok=True)
shutil.copy(imageio_ffmpeg.get_ffmpeg_exe(), tools / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg"))
os.environ["PATH"] = str(tools) + os.pathsep + os.environ["PATH"]
result = subprocess.run(
    ["cargo", "test", "--locked", "--", "--show-output"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    encoding="utf-8", errors="replace"
)
sensitive = re.compile(
    r"private-fixture-|Bearer |(?<![\w-])[A-Za-z0-9_-]{43,}(?![\w-])|"
    r"[?&]ticket=|ciphertext|publicKey|privateKey|(?:[A-Z2-7]{4}-){5}"
)
for line in result.stdout.splitlines():
    if line.lstrip().startswith(("Running ", "Compiling ", "Finished ")):
        continue
    if sensitive.search(line):
        sys.exit("Sensitive output pattern in test process")
    if re.fullmatch(r"test [\w:]+ \.\.\. (ok|FAILED)", line) or line.startswith("test result:"):
        print(line)
    if match := re.search(r"src[/\\]\w+\.rs:\d+:\d+", line):
        print(match[0])
sys.exit(result.returncode)
