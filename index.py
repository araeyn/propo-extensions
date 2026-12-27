#!/usr/bin/env python3
"""Writes index.json, the list Propo reads, and the table in README.md. Run it before each commit.

With --check it writes nothing, and fails if either is out of date."""

import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
# What Propo refuses: larger files, more of them, and other characters in a name.
LARGEST, MOST = 2 << 20, 64
# Not for the app: what its own tests type into a note.
LEFT_OUT = {"cases.json"}


def entry(folder):
    manifest = json.loads((folder / "manifest.json").read_text("utf-8"))
    if manifest["id"] != folder.name or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", folder.name):
        sys.exit(f"{folder.name}: the id has to be the folder's name, in small letters, digits and dashes")
    files = {}
    for path in sorted(folder.iterdir()):
        if path.name in LEFT_OUT or path.name.startswith("."):
            continue
        data = path.read_bytes()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", path.name) or len(data) > LARGEST:
            sys.exit(f"{folder.name}/{path.name}: the name has other characters than letters, digits, . _ and -, or it is over 2 MB")
        files[path.name] = hashlib.sha256(data).hexdigest()
    if len(files) > MOST:
        sys.exit(f"{folder.name}: more than {MOST} files")
    about = {key: manifest.get(key, "") for key in ("id", "name", "version", "author", "description")}
    # The version of what Propo gives a plugin that this one needs.
    return {**about, "api": manifest.get("api", 1), "files": files}


entries = sorted((entry(path.parent) for path in HERE.glob("*/manifest.json")), key=lambda entry: entry["name"].lower())
readme = (HERE / "README.md").read_text("utf-8")
table = "".join(f"| [{entry['name']}]({entry['id']}) | {entry['description']} |\n" for entry in entries)
wanted = {
    "index.json": json.dumps({"plugins": entries}, ensure_ascii=False, indent="\t") + "\n",
    "README.md": re.sub(r"(\| --- \| --- \|\n)(?:\|.*\n)*", lambda found: found[1] + table, readme, count=1),
}
for name, text in wanted.items():
    path = HERE / name
    if "--check" not in sys.argv:
        path.write_text(text, "utf-8")
    elif not path.exists() or path.read_text("utf-8") != text:
        sys.exit(f"{name} is out of date: run python3 index.py")
