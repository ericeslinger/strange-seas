#!/usr/bin/env python3
"""Push the narration corpus in content/scripts/ into Firestore.

The scripts used to be compiled into the APK as assets. They move to Firestore so they can be
edited and extended without shipping a new build — and, since the proxy reads them server-side,
so that the phone never has to hold the text at all.

The document id is the script id: the filename without its extension, which already encodes
object, mode and variant (`albireo__sleep__any__01`). Front matter supplies the rest.

    python3 tools/seed_scripts.py --dry-run          # show what would change
    python3 tools/seed_scripts.py                    # write to Firestore
    python3 tools/seed_scripts.py --emulator         # write to a local emulator instead

Uses the Firestore REST API with an access token from `gcloud`, rather than the Python client
library, so there is nothing to install.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "content" / "scripts"
PROJECT = "narrated-night-sky"
COLLECTION = "scripts"
DEFAULT_LANG = "en-US"


def parse_script(path: Path) -> dict:
    """Front matter is the source of truth, exactly as NarrationScriptLibrary treats it."""
    raw = path.read_text(encoding="utf-8")
    if not raw.startswith("---"):
        raise ValueError(f"{path.name}: no front matter")
    parts = raw.split("---", 2)
    if len(parts) < 3:
        raise ValueError(f"{path.name}: unterminated front matter")

    meta = {}
    for line in parts[1].splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        key, _, value = line.partition(":")
        meta[key.strip()] = value.strip().strip('"')

    body = parts[2].strip()
    if not body:
        raise ValueError(f"{path.name}: no body")

    # Paragraphs become one flowing passage; a hard line break reads as a pause to Chirp, which
    # makes a wrapped sentence stutter. Mirrors normalisedForSpeech() on the Kotlin side.
    paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", body)]
    text = "\n\n".join(p for p in paragraphs if p)

    object_id = meta.get("id")
    if not object_id:
        raise ValueError(f"{path.name}: no id in front matter")

    return {
        "id": path.stem,
        "objectId": object_id,
        "mode": meta.get("mode", "any"),
        "kind": meta.get("kind", "any"),
        "variant": meta.get("variant", "01"),
        "title": meta.get("title", ""),
        "lang": meta.get("lang", DEFAULT_LANG),
        "text": text,
        "enabled": True,
        "revision": 1,
    }


def to_firestore_fields(doc: dict) -> dict:
    """Firestore's REST API wants every value tagged with its type."""
    fields = {}
    for key, value in doc.items():
        if key == "id":
            continue  # the document id, not a field
        if isinstance(value, bool):
            fields[key] = {"booleanValue": value}
        elif isinstance(value, int):
            fields[key] = {"integerValue": str(value)}
        else:
            fields[key] = {"stringValue": value}
    return {"fields": fields}


def access_token() -> str:
    try:
        return subprocess.run(
            ["gcloud", "auth", "print-access-token"],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
    except (subprocess.CalledProcessError, FileNotFoundError) as error:
        sys.exit(f"Could not get a gcloud access token ({error}). Run: gcloud auth login")


def write(base: str, token: str | None, doc: dict) -> None:
    url = f"{base}/projects/{PROJECT}/databases/(default)/documents/{COLLECTION}/{doc['id']}"
    body = json.dumps(to_firestore_fields(doc)).encode("utf-8")
    request = urllib.request.Request(url, data=body, method="PATCH")
    request.add_header("Content-Type", "application/json")
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        urllib.request.urlopen(request, timeout=30).read()
    except urllib.error.HTTPError as error:
        sys.exit(f"{doc['id']}: HTTP {error.code} — {error.read().decode()[:300]}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="parse and report, write nothing")
    parser.add_argument(
        "--emulator",
        action="store_true",
        help="write to the local Firestore emulator instead of the real project",
    )
    args = parser.parse_args()

    paths = sorted(SCRIPTS_DIR.glob("*.md"))
    if not paths:
        sys.exit(f"No scripts found in {SCRIPTS_DIR}")

    docs = [parse_script(path) for path in paths]
    total_chars = sum(len(d["text"]) for d in docs)
    print(f"{len(docs)} scripts, {total_chars} characters of narration")

    if args.dry_run:
        for doc in docs:
            print(f"  {doc['id']:<44} {doc['mode']:<11} {doc['kind']:<12} {len(doc['text']):>5} chars")
        return

    if args.emulator:
        host = os.environ.get("FIRESTORE_EMULATOR_HOST", "localhost:8080")
        # The emulator applies firestore.rules to REST clients, and those rules deny everything.
        # `owner` is its documented admin bypass — the equivalent of the Admin SDK, which is what
        # writes here in production. Without it seeding fails with a puzzling PERMISSION_DENIED
        # against a database that has no users.
        base, token = f"http://{host}/v1", "owner"
        print(f"writing to emulator at {host}")
    else:
        base, token = "https://firestore.googleapis.com/v1", access_token()
        print(f"writing to {PROJECT}")

    for doc in docs:
        write(base, token, doc)
        print(f"  wrote {doc['id']}")
    print(f"done — {len(docs)} scripts")


if __name__ == "__main__":
    main()
