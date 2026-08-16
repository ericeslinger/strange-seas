#!/usr/bin/env python3
"""Batch-render narration scripts to the audio assets the app bundles.

NOTE: the app no longer needs this. Narration is synthesised on the device at runtime so the voice,
accent and pace can be changed on the fly (see docs/gcp-tts.md). This script remains useful for
auditioning voices in bulk on a laptop, and for a future production build that ships fixed audio
instead of calling the API.

Reads ``content/scripts/*.md`` and writes one audio file per script:

    <id>__<mode>__<kind>__<variant>.mp3

Rendering is a one-time cost per script, so by default existing output is left alone; pass
``--force`` to re-render.

Engines
-------
google      Google Cloud Text-to-Speech. Needs ``pip install google-cloud-texttospeech`` and
            application-default credentials (``gcloud auth application-default login``).
elevenlabs  ElevenLabs REST API. Needs ``ELEVENLABS_API_KEY`` in the environment. No dependencies.

Examples
--------
    python tools/render_tts.py --list-voices --engine google
    python tools/render_tts.py --engine google --voice en-US-Chirp3-HD-Charon
    python tools/render_tts.py --engine elevenlabs --voice <voice_id> --only vega
    python tools/render_tts.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "content" / "scripts"
# Output goes to a scratch directory, not into the APK: the app synthesises its own audio
# now, so anything rendered here is for listening to on a laptop.
OUTPUT_DIR = REPO_ROOT / "build" / "rendered-narration"
CATALOG = REPO_ROOT / "sky" / "src" / "main" / "kotlin" / "com" / "eslinger" / "nightsky" / "sky" / "SkyCatalog.kt"

VALID_KINDS = {"rising", "culminating", "descending", "any"}
VALID_MODES = {"sleep", "stargazing", "any"}


class Script:
    def __init__(self, path: Path, meta: dict[str, str], body: str):
        self.path = path
        self.meta = meta
        self.body = body

    @property
    def object_id(self) -> str:
        return self.meta["id"]

    @property
    def kind(self) -> str:
        return self.meta.get("kind", "any")

    @property
    def mode(self) -> str:
        return self.meta.get("mode", "any")

    @property
    def variant(self) -> str:
        return str(self.meta.get("variant", "01"))

    def output_name(self, extension: str) -> str:
        return f"{self.object_id}__{self.mode}__{self.kind}__{self.variant}.{extension}"

    @property
    def word_count(self) -> int:
        return len(self.body.split())


def parse_script(path: Path) -> Script:
    """Parses the simple ``key: value`` front matter used by content/scripts/*.md."""
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        raise ValueError(f"{path.name}: missing front matter")
    _, front, body = text.split("---", 2)

    meta: dict[str, str] = {}
    for line in front.strip().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, _, value = line.partition(":")
        meta[key.strip()] = value.strip().strip('"')

    if "id" not in meta:
        raise ValueError(f"{path.name}: front matter needs an 'id'")
    kind = meta.get("kind", "any")
    if kind not in VALID_KINDS:
        raise ValueError(f"{path.name}: kind '{kind}' is not one of {sorted(VALID_KINDS)}")
    mode = meta.get("mode", "any")
    if mode not in VALID_MODES:
        raise ValueError(f"{path.name}: mode '{mode}' is not one of {sorted(VALID_MODES)}")

    return Script(path, meta, body.strip())


def catalog_ids() -> set[str]:
    """Scrapes the object ids out of SkyCatalog.kt.

    A clip only ever plays if its id matches a catalog entry, and nothing else in the build checks
    that — a renamed catalog id would orphan its audio in total silence. Cheap insurance.
    """
    if not CATALOG.exists():
        return set()
    ids = set()
    for line in CATALOG.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        # Matches both `SkyObject("moon", ...` and the star(...)/deepSky(...) helpers.
        for prefix in ('SkyObject("', 'star("', 'deepSky("'):
            if prefix in stripped:
                ids.add(stripped.split(prefix, 1)[1].split('"', 1)[0])
    return ids


def render_google(text: str, voice: str, out_path: Path) -> None:
    from google.cloud import texttospeech

    client = texttospeech.TextToSpeechClient()
    language_code = "-".join(voice.split("-")[:2])
    response = client.synthesize_speech(
        input=texttospeech.SynthesisInput(text=text),
        voice=texttospeech.VoiceSelectionParams(language_code=language_code, name=voice),
        audio_config=texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3,
            # Planetarium pacing: noticeably slower than the default newsreader clip.
            speaking_rate=0.88,
            pitch=-1.0,
        ),
    )
    out_path.write_bytes(response.audio_content)


def render_elevenlabs(text: str, voice: str, out_path: Path, model: str) -> None:
    api_key = os.environ.get("ELEVENLABS_API_KEY")
    if not api_key:
        sys.exit("ELEVENLABS_API_KEY is not set")

    request = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}",
        data=json.dumps(
            {
                "text": text,
                "model_id": model,
                "voice_settings": {"stability": 0.55, "similarity_boost": 0.75, "speed": 0.9},
            }
        ).encode("utf-8"),
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request) as response:
        out_path.write_bytes(response.read())


def list_google_voices() -> None:
    from google.cloud import texttospeech

    client = texttospeech.TextToSpeechClient()
    for voice in client.list_voices(language_code="en-US").voices:
        print(f"{voice.name:40s} {texttospeech.SsmlVoiceGender(voice.ssml_gender).name}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--engine", choices=["google", "elevenlabs"], default="google")
    parser.add_argument("--voice", default="en-US-Chirp3-HD-Charon", help="voice name (google) or voice id (elevenlabs)")
    parser.add_argument("--model", default="eleven_multilingual_v2", help="elevenlabs model id")
    parser.add_argument("--only", action="append", help="render just these object ids (repeatable)")
    parser.add_argument("--force", action="store_true", help="re-render even if the output exists")
    parser.add_argument("--dry-run", action="store_true", help="parse and report, render nothing")
    parser.add_argument("--list-voices", action="store_true", help="list available voices and exit")
    args = parser.parse_args()

    if args.list_voices:
        if args.engine != "google":
            sys.exit("--list-voices is only implemented for the google engine")
        list_google_voices()
        return

    scripts = sorted(SCRIPTS_DIR.glob("*.md"))
    if not scripts:
        sys.exit(f"No scripts found in {SCRIPTS_DIR}")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    known_ids = catalog_ids()
    total_chars = 0
    rendered = 0
    orphans = []

    for path in scripts:
        script = parse_script(path)
        if known_ids and script.object_id not in known_ids:
            orphans.append(f"{path.name} -> id '{script.object_id}'")
        if args.only and script.object_id not in args.only:
            continue

        out_path = OUTPUT_DIR / script.output_name("mp3")
        total_chars += len(script.body)

        if out_path.exists() and not args.force:
            print(f"skip   {out_path.name} (exists)")
            continue
        if args.dry_run:
            print(f"would  {out_path.name}  {script.word_count} words, {len(script.body)} chars")
            continue

        print(f"render {out_path.name}  {script.word_count} words")
        if args.engine == "google":
            render_google(script.body, args.voice, out_path)
        else:
            render_elevenlabs(script.body, args.voice, out_path, args.model)
        rendered += 1

    print(f"\n{rendered} rendered, {total_chars} characters across {len(scripts)} scripts")

    if orphans:
        print("\nWARNING: no SkyCatalog entry matches these scripts, so they will never play:")
        for orphan in orphans:
            print(f"  {orphan}")
        sys.exit(1)


if __name__ == "__main__":
    main()
