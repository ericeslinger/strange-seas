#!/usr/bin/env python3
"""Check that Gemini on Vertex AI works for the admin service account, before building anything.

Mirrors how the admin functions will authenticate: no key file, no secret — Application Default
Credentials resolving to a runtime service account. Locally the equivalent is impersonation, so
this mints a token *as* the service account rather than as you. That distinction is the point:
your own account almost certainly has more permission than the function will, so a check that
passes as you proves nothing.

    python tools/check_gemini_credentials.py
    python tools/check_gemini_credentials.py --model gemini-2.5-pro
    python tools/check_gemini_credentials.py --no-impersonate     # test as yourself instead

Failures are translated into what to actually do about them, because Google's IAM errors are not
self-explanatory. See docs/gcp-gemini.md.

No third-party packages. Token minting shells out to ``gcloud``.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.error
import urllib.request

PROJECT = "narrated-night-sky"
# The global endpoint, matching llm.ts. Regional endpoints stopped receiving new models after
# the Gemini 2.5 family — every 3.x id 404s in us-central1 (probed 2026-08-21).
LOCATION = "global"
SERVICE_ACCOUNT = f"nightsky-admin@{PROJECT}.iam.gserviceaccount.com"
# Current as of 2026-08-17. Model ids are retired on Google's schedule — if this 404s, that is
# probably why, and docs/gcp-gemini.md argues the pipeline should resolve models server-side.
DEFAULT_MODEL = "gemini-2.5-flash"


def access_token(service_account: str | None) -> str:
    """A token for the service account, or for you if impersonation is off."""
    command = ["gcloud", "auth", "print-access-token"]
    if service_account:
        command.append(f"--impersonate-service-account={service_account}")
    try:
        done = subprocess.run(command, capture_output=True, text=True, check=True)
    except FileNotFoundError:
        sys.exit("gcloud is not installed, and this script uses it to mint a token.")
    except subprocess.CalledProcessError as error:
        detail = error.stderr.strip()
        sys.exit(f"Could not mint a token.\n{detail}\n\n{diagnose(0, detail)}")
    return done.stdout.strip()


def diagnose(status: int, body: str) -> str:
    """Google's IAM errors don't say what to do. These are the ones you actually hit."""
    lowered = body.lower()

    if "iam.serviceaccounts.getaccesstoken" in lowered or "unable to impersonate" in lowered:
        return (
            "You aren't allowed to mint tokens as that service account. Grant yourself:\n"
            f"  gcloud iam service-accounts add-iam-policy-binding {SERVICE_ACCOUNT} \\\n"
            "    --member='user:YOUR_EMAIL' --role='roles/iam.serviceAccountTokenCreator'"
        )
    if "was not found" in lowered and "service account" in lowered:
        return (
            "That service account doesn't exist yet. Create it — docs/gcp-gemini.md §3:\n"
            "  gcloud iam service-accounts create nightsky-admin \\\n"
            "    --display-name='Narrated Night Sky admin functions'"
        )
    if status == 0 and ("reauth" in lowered or "credentials" in lowered):
        return "You aren't signed in to gcloud. Run:\n  gcloud auth login"
    if "has not been used in project" in lowered or "service_disabled" in lowered:
        return (
            "The API isn't enabled on this project. Run:\n"
            "  gcloud services enable aiplatform.googleapis.com\n"
            "PROGRESS.md §4 records that Gemini-TTS needed this too, and that the 403 confusingly\n"
            "names 'Agent Platform API'."
        )
    if "billing" in lowered:
        return "Billing isn't enabled on the project. Vertex will not serve a project without it."
    if status == 403 and ("permission" in lowered or "caller does not have" in lowered):
        return (
            "The service account can authenticate but isn't allowed to call Vertex. Grant it:\n"
            f"  gcloud projects add-iam-policy-binding {PROJECT} \\\n"
            f"    --member='serviceAccount:{SERVICE_ACCOUNT}' \\\n"
            "    --role='roles/aiplatform.user'\n"
            "In the console that role is now called 'Agent Platform User' (formerly 'Vertex AI\n"
            "User'), so searching the picker for the old name finds nothing."
        )
    if status == 404:
        return (
            "Either the model id has been retired or the endpoint is wrong — both present as a\n"
            "404. This script uses the global endpoint (bare hostname, locations/global in the\n"
            "path); a regional endpoint only serves up to the Gemini 2.5 family.\n"
            "Try another:  python tools/check_gemini_credentials.py --model gemini-2.5-pro"
        )
    if status == 429:
        return (
            "Quota exceeded. It is per-project, per-region, per-model. A multi-stage scriptwriting\n"
            "run is a burst — if this happens mid-pipeline it's quota, not credentials."
        )
    if status == 401:
        return "The token was rejected. It may have expired — re-run, or `gcloud auth login`."
    return "See docs/gcp-gemini.md."


def generate(token: str, model: str, prompt: str) -> dict:
    # The global endpoint has no location prefix on the hostname; the path still names it.
    url = (
        f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}"
        f"/locations/{LOCATION}/publishers/google/models/{model}:generateContent"
    )
    request = urllib.request.Request(
        url,
        data=json.dumps({"contents": [{"role": "user", "parts": [{"text": prompt}]}]}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")
        print(f"\nFAILED — HTTP {error.code}\n{detail}\n")
        print(diagnose(error.code, detail))
        sys.exit(1)
    except urllib.error.URLError as error:
        sys.exit(f"Could not reach Vertex AI: {error.reason}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"default {DEFAULT_MODEL}")
    parser.add_argument(
        "--no-impersonate",
        action="store_true",
        help="authenticate as yourself instead of the service account (proves less)",
    )
    args = parser.parse_args()

    if args.no_impersonate:
        print("Authenticating as you, NOT as the service account — this proves less.")
        token = access_token(None)
    else:
        print(f"Minting a token as {SERVICE_ACCOUNT}")
        token = access_token(SERVICE_ACCOUNT)

    print(f"\nAsking {args.model} for a sentence…")
    result = generate(
        token,
        args.model,
        "In one sentence, say something true about Saturn that would sound good read aloud "
        "to someone falling asleep.",
    )

    try:
        text = result["candidates"][0]["content"]["parts"][0]["text"].strip()
    except (KeyError, IndexError):
        print(f"Unexpected response shape:\n{json.dumps(result, indent=2)[:800]}")
        sys.exit(1)

    usage = result.get("usageMetadata", {})
    print(f"  {text}")
    print(
        f"\n  tokens: {usage.get('promptTokenCount', '?')} in, "
        f"{usage.get('candidatesTokenCount', '?')} out"
    )
    who = "you" if args.no_impersonate else "the service account"
    print(f"\nGemini works for {who}. docs/gcp-gemini.md §5 wires it into the functions.")


if __name__ == "__main__":
    main()
