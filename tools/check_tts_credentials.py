#!/usr/bin/env python3
"""Check that Google Cloud TTS credentials actually work, before building the app.

Resolves credentials the same way the app does — a service-account JSON at
``app/src/main/assets/gcp-tts-service-account.json``, otherwise ``gcp.tts.apiKey`` from
``local.properties`` — then does the full round trip: mint a token, list voices, synthesise a word.

Failures are translated into what to actually do about them, because Google's IAM errors are not
self-explanatory.

    python tools/check_tts_credentials.py

No third-party packages. JWT signing shells out to ``openssl``.
"""

from __future__ import annotations

import base64
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SERVICE_ACCOUNT = REPO_ROOT / "app" / "src" / "main" / "assets" / "gcp-tts-service-account.json"
LOCAL_PROPERTIES = REPO_ROOT / "local.properties"

TTS_BASE = "https://texttospeech.googleapis.com/v1"
SCOPE = "https://www.googleapis.com/auth/cloud-platform"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def access_token_from_service_account(account: dict) -> str:
    """Self-signed JWT exchanged for an access token — the same flow ServiceAccountAuth.kt runs."""
    token_uri = account.get("token_uri", "https://oauth2.googleapis.com/token")
    now = int(time.time())
    header = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = b64url(
        json.dumps(
            {
                "iss": account["client_email"],
                "scope": SCOPE,
                "aud": token_uri,
                "iat": now,
                "exp": now + 3600,
            }
        ).encode()
    )
    signing_input = f"{header}.{claims}"

    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as key_file:
        key_file.write(account["private_key"])
        key_path = key_file.name
    try:
        signature = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", key_path],
            input=signing_input.encode(),
            capture_output=True,
            check=True,
        ).stdout
    except FileNotFoundError:
        sys.exit("openssl is not installed, and this script uses it to sign the JWT.")
    except subprocess.CalledProcessError as error:
        sys.exit(f"Could not sign the JWT: {error.stderr.decode(errors='replace')}")
    finally:
        Path(key_path).unlink(missing_ok=True)

    jwt = f"{signing_input}.{b64url(signature)}"
    body = f"grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion={jwt}".encode()
    request = urllib.request.Request(
        token_uri,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)["access_token"]
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")
        sys.exit(f"Token exchange failed ({error.code}).\n{detail}\n\n{diagnose(error.code, detail)}")


def load_credentials() -> tuple[str, dict[str, str]]:
    """Returns a human label and the headers to authenticate with."""
    if SERVICE_ACCOUNT.exists():
        account = json.loads(SERVICE_ACCOUNT.read_text())
        print(f"Using service account {account['client_email']}")
        return "service account", {"Authorization": f"Bearer {access_token_from_service_account(account)}"}

    if LOCAL_PROPERTIES.exists():
        for line in LOCAL_PROPERTIES.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "gcp.tts.apiKey" and value.strip():
                print("Using the API key from local.properties")
                return "API key", {"X-Goog-Api-Key": value.strip()}

    sys.exit(
        f"No credentials found.\n"
        f"  Expected either {SERVICE_ACCOUNT.relative_to(REPO_ROOT)}\n"
        f"  or gcp.tts.apiKey in local.properties.\n"
        f"See docs/gcp-tts.md."
    )


def diagnose(status: int, body: str) -> str:
    """Google's IAM errors don't say what to do. These are the ones you actually hit."""
    lowered = body.lower()
    if "has not been used in project" in lowered or "service_disabled" in lowered:
        return (
            "The API isn't enabled on this project. Run:\n"
            "  gcloud services enable texttospeech.googleapis.com"
        )
    if "billing" in lowered:
        return (
            "Billing isn't enabled on the project. Chirp 3 needs a billing account attached even\n"
            "though you'll stay inside the free tier."
        )
    if status == 403 and ("permission" in lowered or "caller does not have" in lowered):
        return (
            "The service account can authenticate but isn't allowed to call the API. Grant it the\n"
            "ability to consume services in the project:\n"
            "  gcloud projects add-iam-policy-binding PROJECT_ID \\\n"
            "    --member='serviceAccount:SA_EMAIL' \\\n"
            "    --role='roles/serviceusage.serviceUsageConsumer'\n"
            "If that still isn't enough, roles/editor is a fine blunt instrument for a prototype."
        )
    if status in (401, 403):
        return (
            "Credentials were rejected. For an API key, check its API restriction allows\n"
            "Cloud Text-to-Speech and that any Android app restriction matches\n"
            "com.eslinger.nightsky.debug plus your signing SHA-1."
        )
    if status == 429:
        return "Quota exceeded. Wait, or raise the quota in the Cloud console."
    return "See docs/gcp-tts.md."


def call(url: str, headers: dict[str, str], payload: dict | None = None) -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(url, data=data, headers=dict(headers), method="POST" if data else "GET")
    if data:
        request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")
        print(f"\nFAILED — HTTP {error.code}\n{detail}\n")
        print(diagnose(error.code, detail))
        sys.exit(1)


def main() -> None:
    label, headers = load_credentials()

    print("\nListing voices…")
    voices = call(f"{TTS_BASE}/voices?languageCode=en-US", headers).get("voices", [])
    chirp = [v["name"] for v in voices if "Chirp3" in v["name"]]
    print(f"  {len(voices)} en-US voices, {len(chirp)} of them Chirp 3")
    if not chirp:
        print("  WARNING: no Chirp 3 voices offered for en-US. Everything else still works.")
    else:
        print(f"  e.g. {', '.join(sorted(chirp)[:4])}")

    print("\nSynthesising a test phrase…")
    result = call(
        f"{TTS_BASE}/text:synthesize",
        headers,
        {
            "input": {"text": "The sky is very old."},
            "voice": {
                "languageCode": "en-US",
                "name": sorted(chirp)[0] if chirp else voices[0]["name"],
            },
            "audioConfig": {"audioEncoding": "MP3", "speakingRate": 0.9},
        },
    )
    audio = base64.b64decode(result["audioContent"])
    output = REPO_ROOT / "build" / "tts-check.mp3"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(audio)

    print(f"  {len(audio)} bytes written to {output.relative_to(REPO_ROOT)}")
    print(f"\nCredentials work ({label}). Play that file to hear the default voice.")


if __name__ == "__main__":
    main()
