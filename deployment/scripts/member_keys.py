"""Tạo mã cá nhân ngoài repo. stdout chỉ trả quyền và SHA-256 để truyền cho plan."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import secrets


def main():
    members = [f"m{i}" for i in range(1, 6)]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--read-only", nargs="*", choices=members, default=[])
    parser.add_argument("--disable", nargs="*", choices=members, default=[])
    parser.add_argument("--rotate", choices=members)
    args = parser.parse_args()
    os.umask(0o077)
    folder = Path.home() / ".tts-members"
    folder.mkdir(mode=0o700, exist_ok=True)
    entries = []
    for member in members:
        if member in args.disable:
            continue
        path = folder / member
        if member == args.rotate or not path.exists():
            tmp = folder / (member + ".new")
            with tmp.open("x") as file:
                file.write(secrets.token_hex(24) + "\n")
            tmp.replace(path)
        token = path.read_text().strip()
        if not re.fullmatch("[a-f0-9]{48}", token):
            parser.error(f"Mã {member} không hợp lệ")
        role = "read" if member in args.read_only else "full"
        entries.append(f"{member}:{role}:" + hashlib.sha256(token.encode()).hexdigest())
    print(";".join(entries) or "off")


if __name__ == "__main__":
    main()
