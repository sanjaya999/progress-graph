"""Writes the signed release list `desktop-{channel}.feed` that installed apps read.

Keeps the releases of the previous list, so an app can go back to one of them. The private key comes
from DESKTOP_UPDATE_KEY: 32 bytes, base64. `feed.py --public` prints the public half.
"""
import argparse
import base64
import json
import os
import pathlib

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

KEEP = 6


def message(channel, body):
    return f"progress-graph desktop feed 1 {channel}\n".encode() + body


def merge(new, old):
    versions = {}
    for asset in [*old, *new]:
        if asset["Type"] == "Full":
            versions[asset["Version"]] = asset
    order = sorted(versions, key=lambda v: tuple(int(n) for n in v.split("-")[0].split(".")), reverse=True)
    return [versions[v] for v in order[:KEEP]]


def opened(path, channel, key):
    signature, body = path.read_bytes().split(b"\n", 1)
    key.public_key().verify(base64.b64decode(signature), message(channel, body))
    return json.loads(body)["Assets"]


def signed(assets, channel, key):
    # Release notes are not shown and would make the list grow.
    fields = ("PackageId", "Version", "Type", "FileName", "SHA1", "SHA256", "Size")
    body = json.dumps({"Assets": [{f: a[f] for f in fields} for a in assets]}, separators=(",", ":")).encode()
    return base64.b64encode(key.sign(message(channel, body))) + b"\n" + body


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--public", action="store_true")
    parser.add_argument("--channel")
    parser.add_argument("--packed", type=pathlib.Path, help="Folder written by pack.py")
    parser.add_argument("--previous", type=pathlib.Path, help="The list that is published now, if any")
    parser.add_argument("--out", type=pathlib.Path)
    a = parser.parse_args()
    key = Ed25519PrivateKey.from_private_bytes(base64.b64decode(os.environ["DESKTOP_UPDATE_KEY"]))
    if a.public:
        print(base64.b64encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode())
    else:
        new = json.loads((a.packed / f"releases.{a.channel}.json").read_text("utf-8-sig"))["Assets"]
        old = opened(a.previous, a.channel, key) if a.previous and a.previous.exists() else []
        a.out.mkdir(parents=True, exist_ok=True)
        (a.out / f"desktop-{a.channel}.feed").write_bytes(signed(merge(new, old), a.channel, key))
