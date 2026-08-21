# Gemini for scriptwriting

Setting up Gemini so the scriptwriting agents (`frontend/PLAN.md` §7.5) can call it, without
adding a credential to a project whose whole architecture is built on not having one.

Budget about ten minutes.

Written 2026-08-17 against the current Vertex AI docs. **The code side is wired as of M13**
(`packages/admin-functions/src/llm.ts` calls Vertex with ADC; `init.ts` — first import of
`index.ts` since the N1 ordering fix — names `nightsky-admin@` as the runtime identity).
**The GCP side — §3 — was run end to end 2026-08-19 and works**: all five grants landed and
`tools/check_gemini_credentials.py` minted a token as the SA and got a sentence back from
Gemini through Vertex. Two things §3's block doesn't say about re-running it: the `create` is
not idempotent (an "already exists" conflict just means skip that line — the grants after it
are what matter, and they *are* idempotent), and a fresh `serviceAccountTokenCreator` grant can
take a minute or two of IAM propagation before impersonation stops returning
`PERMISSION_DENIED` — retry before diagnosing.

---

## 1. Which service account? Probably not the one you're thinking of

Three identities are easy to confuse in this project, and only one of them is doing what you might
assume.

| Identity | What it actually is |
|---|---|
| `nightsky-tts@narrated-night-sky.iam.gserviceaccount.com` | **Dead.** From when the app shipped an embedded key. `PROGRESS.md` §5 has its key flagged for deletion and nothing references it. |
| `PROJECT_NUMBER-compute@developer.gserviceaccount.com` | **What calls Cloud TTS today.** `packages/app-backend/src/providers.ts` authenticates with ADC (`new GoogleAuth({ scopes: [cloud-platform] })`), and `packages/app-backend/src/index.ts` sets no `serviceAccount` in `setGlobalOptions`, so the functions run as the Cloud Functions gen2 default — the Compute Engine default account. |
| `nightsky-admin@narrated-night-sky.iam.gserviceaccount.com` | **Created and granted (2026-08-19).** The runtime identity for the admin functions and the scriptwriting agents. |

Confirm the middle row rather than trusting it:

```sh
gcloud functions describe synthesize --gen2 --region=us-central1 \
  --format='value(serviceConfig.serviceAccountEmail)'
```

### Why a new account rather than reusing that one

1. **The default compute account is shared by everything in the project** and commonly carries
   Editor. Granting it Vertex access widens what a bug anywhere — including in `synthesize` —
   can reach.
2. **`frontend/PLAN.md` §3 already argues for a separate admin functions codebase** on exactly this
   ground: the scriptwriting identity should not share privileges with the endpoint that sleeping
   people depend on. This is that argument's IAM half.
3. **Per-account attribution.** The spend dashboard (`frontend/PLAN.md` §7.6) is easier to trust
   when agent spend and narration spend are not billed through one identity.

### Do not create a key for it

No JSON key file, for this account or any other. Cloud Functions get their identity from the
runtime; locally you impersonate. A downloaded key is the thing `PROGRESS.md` §5 spent effort
removing from this project, and there is no reason to reintroduce one here.

---

## 2. Vertex AI, not an AI Studio key

There are two Gemini APIs and they take different credentials. **Vertex will not accept an AI
Studio key** — it wants a Google Cloud identity, not a string pasted from a web page. Choosing one
is choosing an auth model, so it is worth doing deliberately.

| | Gemini Developer API (AI Studio) | Vertex AI |
|---|---|---|
| Credential | API key | IAM identity, no key |
| Setup | about five minutes | about ten |
| Prompt data | free tier may be used to improve Google's products | never used for training |
| Fits this project | another secret to manage | matches how TTS already authenticates |

**Use Vertex.** Three reasons, in order:

- **`aiplatform.googleapis.com` is already enabled.** You turned it on for Gemini-TTS — see the note
  in `PROGRESS.md` §4 about the 403 that names "Agent Platform API", which the Cloud TTS docs never
  mention. So there is no new API to enable and no new bill to start.
- **No credential.** Nothing new in Secret Manager, nothing to rotate, nothing to leak.
- **Prompts are not training data.** The corpus is the product; the free Developer tier's terms are
  not where it should be written.

The cost is asymmetry with Claude, which is set up as an API key. If that becomes annoying,
Anthropic models are also served through Vertex Model Garden, which would put both providers on one
auth path
— unverified here, but the escape hatch if you want it.

---

## 3. Create the account and grant it

```sh
PROJECT_ID=narrated-night-sky
gcloud config set project "$PROJECT_ID"

gcloud iam service-accounts create nightsky-admin \
  --display-name="Narrated Night Sky admin functions"

SA="nightsky-admin@$PROJECT_ID.iam.gserviceaccount.com"

# The only role Gemini needs.
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$SA" --role="roles/aiplatform.user"

# The rest of what the admin plane does: Firestore, and Storage for audition mp3s.
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$SA" --role="roles/datastore.user"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$SA" --role="roles/storage.objectAdmin"

# agentRunWorker is a Firestore-triggered (Eventarc) function; the identity its
# trigger runs as must be allowed to receive events, or the deploy of exactly
# that one function 403s with "eventarc.events.receiveEvent denied".
# (Learned 2026-08-19: the first §3 pass omitted this and 16/17 deployed.)
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$SA" --role="roles/eventarc.eventReceiver"
```

Then two grants **to you**, which are the ones people forget:

```sh
# Deploy functions that run as it. Without this the deploy fails, and the error
# talks about the service account rather than about your function.
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --member="user:eric.eslinger@gmail.com" --role="roles/iam.serviceAccountUser"

# Mint tokens as it, so you can test its permissions rather than your own.
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --member="user:eric.eslinger@gmail.com" --role="roles/iam.serviceAccountTokenCreator"
```

---

## 4. Check it before writing any code

```sh
python tools/check_gemini_credentials.py
```

It mints a token **as the service account** — not as you — calls `generateContent`, and translates
the failure if there is one. Impersonation is the point: your own account almost certainly has more
permission than the function will, so a check that passes as you proves nothing.

The equivalent by hand:

```sh
TOKEN=$(gcloud auth print-access-token \
  --impersonate-service-account="nightsky-admin@narrated-night-sky.iam.gserviceaccount.com")

curl -sX POST \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  "https://aiplatform.googleapis.com/v1/projects/narrated-night-sky/locations/global/publishers/google/models/gemini-2.5-flash:generateContent" \
  -d '{"contents":[{"role":"user","parts":[{"text":"Say hello."}]}]}'
```

---

## 5. Wire it into the functions

**Done as of M13** — kept for the shape of the thing. In the admin codebase, not the app's:

```ts
setGlobalOptions({
  region: "us-central1",
  serviceAccount: "nightsky-admin@narrated-night-sky.iam.gserviceaccount.com",
});
```

Authentication is then the same shape as `packages/app-backend/src/providers.ts` already uses for Cloud TTS —
`GoogleAuth` with the `cloud-platform` scope, resolving to the runtime identity. No key, no secret,
no branch for local versus deployed.

---

## Things that will bite

**`actAs` is the classic failure.** Without `roles/iam.serviceAccountUser` on the new account, the
deploy dies with a permission error naming the service account, and it reads like the account is
broken rather than like your own grant is missing.

**The role's display name has changed twice.** `roles/aiplatform.user` appears in the console as
**"Agent Platform User"**, and was "Vertex AI User" before that — Google is rebranding the Vertex
generative surface as "Gemini Enterprise Agent Platform" in the docs. Searching the role picker for
the old label finds nothing. Use the CLI and the role string.

**Use the global endpoint, not a region.** Regional endpoints stopped receiving new models after
the Gemini 2.5 family: every 3.x id 404s in `us-central1` while answering on global (probed
2026-08-21, when `gemini-3.5-flash-lite` 404ed a Venus pipeline run). The global endpoint has *no*
location prefix on the hostname but still names the location in the path
(`aiplatform.googleapis.com/v1/projects/…/locations/global/…`); getting host and path out of step
yields a 404 that looks like a missing model. Only Vertex goes global — `setGlobalOptions` and
Firestore stay in `us-central1`.

**The catalog lists ghosts.** The publisher-models list is one flat catalog of everything Google
publishes, including retired previews: `gemini-3-pro-preview` is listed yet 404s on every endpoint,
and its metadata (`launchStage` included) is indistinguishable from a live preview's. `listLlmModels`
therefore probes each candidate with `countTokens` — free of charge — and only lists the ones that
answer.

**Model ids churn, quickly.** `gemini-2.5-flash` is current as of writing and will not be forever;
model generations are retired on Google's schedule, not ours. This is the same argument already
settled for voices in `PROGRESS.md` §2 — *the app names a register; the server owns the voice* — and
it applies unchanged to the agents. **The pipeline should name a role (`researcher`, `tone-shifter`)
and resolve it to a model server-side**, so a retirement is a config edit rather than a release.

**Quota is per-project, per-region, per-model.** A six-stage pipeline (`frontend/PLAN.md` §7.5) run
across a few dozen objects is a burst, not a trickle. If runs start failing with 429 partway
through, that is quota rather than credentials — the checker will say so.
