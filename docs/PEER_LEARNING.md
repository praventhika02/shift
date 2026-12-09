# Reciprocal peer learning

SHIFT connects two students around academic projects. Students select what to share,
give feedback, turn a specific peer comment into an evidence-linked practical task,
submit their own work, and practise explaining it. Reports label the provenance of
student work, human feedback and AI guidance.

## Architecture

- Next.js forwards allowlisted peer requests with the signed-in Supabase session.
  FastAPI verifies the token and passes the server-derived identity to scoped RPCs.
- The two additive migrations add participant-owned peer records and a separate
  private artefact bucket. Authenticated clients cannot query the peer tables
  directly. The RPCs verify project ownership, mutual acceptance, and per-file access.
- Invitation codes are single-use, expire in seven days, and are stored as digests.
  The link carries its token in a fragment. Anonymous proposals require a skill
  overlap in both directions. Matching uses normalised exact skill terms and pace.
- Practical tasks keep the project and peer-feedback IDs and require exact excerpts
  from both. The task lease prevents duplicate expensive requests for the same feedback.
  The student confirms the task before saving a draft or submitting a revision.
- Recording rehearsal stays local until explicit submission. Partner access uses a
  90-second signed URL. Optional Gemini transcription requires separate consent.
  Duration is measured from WAV frames, and pace is estimated from transcript word count.
  Speech feedback remains AI-generated and separate from peer messages.
- Growth PDFs are assembled from the authenticated participant’s saved practice.
  They are private downloads. Earlier AI-colleague attempts remain in the archive.

## Configure and run on Windows

Apply the existing baseline migrations first on a new project. Apply
20261209000100_peer_exchange.sql followed by 20261209000200_peer_artifacts.sql on the
approved development project. Do not rerun historical migrations on an existing project.

In the ignored API environment set the existing Supabase URL, publishable key, and
server secret. Select Gemini and set the existing API key. The optional
SHIFT_GEMINI_FALLBACK_MODEL should name a model supported by the Free Tier project.
SHIFT_GEMINI_TRANSCRIPTION_MODEL can override the audio model. Audio defaults to the
configured generation model. No OpenAI fallback is needed.

From the root in the API terminal:

```powershell
Set-Location apps/api
$env:SHIFT_AI_PROVIDER = "gemini"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --port 8000 --reload --no-access-log
```

In a separate terminal from the repository root:

```powershell
npm.cmd run dev
# To set the port explicitly: npm.cmd run dev -- --port 3000
```

Open http://localhost:3000. Create your learning profile and project, select the
fields you have permission to share, and invite a second signed-in student.
From each account leave one concrete question in the exchange. Turn received
feedback into a task, confirm it, submit a work sample, and share a pitch. Have the
partner respond in the exchange. Open Growth Reports and export the PDF.

## Verification

npm.cmd test exercises both migrations using PGlite, including reciprocal ownership,
mutual acceptance, file-sharing changes, and denial of direct authenticated reads.
The browser suite checks navigation and authentication gates. For read-only managed
preflight, run node e2e/live-peer.mjs from apps/web while both servers are running.
The same runner uses synthetic users only when SHIFT_PEER_LIVE=yes and authorization
has been granted. It captures the two independent contexts and verifies scoped cleanup.

The task content smoke in apps/api/tests/evaluate_peer_task.py calls the configured
live Gemini provider with explicitly synthetic inputs and makes no managed writes.
It does not prove a real peer exchange occurred.

## Portfolio links and interview practice

Apply the additive peer portfolio migration after the peer exchange and artefacts
migrations. Growth Reports can create and revoke seven-day links to snapshots of
the student's own submitted work. The student chooses whether to include their
written pitch or AI written coaching. Peer identities, discussion and audio stay
private. Anyone with the link can open the snapshot until it expires or is revoked.

Pitch Studio keeps written follow-up answers and the AI coaching for each attempt.
Identical answers reuse the persisted result. Failed requests can be retried.
Interview history is visible only to the student who wrote the response.

## Current limits

Institutional administration, an audio waveform and reliable pause analysis are
outside this release. Browser microphone rehearsal and Gemini transcription
require a supported device, browser and configured Gemini model. The portfolio
reflects unproctored practice.

## Managed acceptance checkpoint

Three independent localhost browser sessions signed into the configured development
project. Synthetic students created complementary profiles and projects, accepted
an anonymous match separately, opened a friend exchange and exchanged feedback.
The outsider was denied exchange and private file access and direct reads of
protected peer tables. A participant retrieved a file with a signed link.

Live Gemini generated an inventory ordering decision grounded in peer feedback.
A student saved and submitted their work. Chromium recorded and played a rehearsal,
then uploaded a WAV. A separate synthetic speech file was transcribed by Gemini.

The last managed run stopped at written pitch coaching because Gemini returned
a field over the local schema limit. The corrected prompt and bounded retry
passed separate live Gemini pitch and interview smoke calls without managed
writes. The complete reciprocal path through revisions, presentation feedback,
PDF export, share/revoke and session restoration still needs managed acceptance.
Local SQL tests exercise interview ownership, reuse and report revocation.
Temporary accounts, owned objects and associated test rows were removed and
cleanup was checked.

## Release acceptance follow-up

The final authorised three-account run verified both connection modes and direct
table isolation again. The first student generated a grounded inventory task,
saved and submitted work, recorded and played rehearsal audio, transcribed
synthetic speech and reopened the transcript. Written coaching and interview
practice succeeded in the signed-in workflow. Repeating an answer reused its
saved feedback. The outsider was denied access to the interview history and audio.
The student received peer presentation feedback, submitted a second work version,
and exported a readable two-page PDF containing the stored work and feedback.

The runner paused at sharing after two immediate navigations on the same browser
document failed to deliver the fragment to the hydrated viewer. Managed SQL
confirmed that the link was active and resolved to the intended snapshot. The
runner now opens sharing and revocation checks in a fresh document, and the viewer
also listens for fragment changes after hydration. Direct navigation with a
synthetic invalid token reached the actual API. The paused run expired and all
three authorised temporary accounts and their objects and rows were cleaned up.

The second student's task through report, browser revocation, and restoration
after sign-out remain release gates. Local Gemini preflight generated an
engineering trade-off matrix grounded in a synthetic project and peer question.
See the [public pilot deployment guide](RELEASE_DEPLOYMENT.md) for configuration.

## Final acceptance closure

The managed run completed both student journeys and the outsider checks.
The analytics student compared inventory order quantities and the business
student justified a target segment using acquisition cost, spending and segment
size. Both tasks were generated by live Gemini from reciprocal peer feedback.
Both students submitted work, recorded and played rehearsal audio, uploaded
audio, reopened a live Gemini transcript, saved written coaching and interview
history, received peer presentation feedback, revised their work and reopened
their individual reports after signing out and in.

Both PDFs were downloaded and parsed. Each contained its owner's work, revision
and pitch, with no work sample from the other student. Public portfolio links
opened in fresh unauthenticated browser contexts and returned only the selected
snapshot. Both owner revocations denied subsequent access. The outsider was
denied protected exchange, recording, interview and report revocation access.
All three temporary accounts, associated rows and owned files were cleaned up.

The browser used synthetic microphone input and Gemini transcribed separate
synthetic speech. Manual testing with a physical microphone on the hosted
site, production email confirmation and the host's request ceiling remain
deployment smoke checks. The complete managed local journey passed before
deployment. No external deployment or billing change was made.

## Explore & connect

Apply 20261209000400_peer_discovery.sql once after the portfolio migration.
Identifiable discovery starts off. A student needs a display-name profile and
explicit opt-in to search the directory. A project needs its own approved
preview before it can be listed or selected in a request. The preview publishes
the approved title and dedicated summary alongside the opted-in profile's
display name, discipline and skill offers and goals. Files, coursework details,
messages, recordings, interviews and reports are outside the directory.

Sending names both projects and records the sender's consent. Acceptance
revalidates both parties before creating the exchange. Decline, cancellation,
opt-out, changing to a pseudonym, withdrawing a preview and changing a listed
title can invalidate pending requests. Existing consented exchanges remain.
Requests are capped at eight sent per day, with at most one pending request
between a pair. Block prevents future discovery contact. Request reports are
stored for a pilot operator. The application has no moderation console.

The managed runner uses the discovery workflow with SHIFT_PEER_DISCOVERY=yes.
Preflight verifies real schema columns before creating synthetic accounts.
The local SQL regression covers discovery, eligibility, request transitions,
blocking, reporting and direct-client permission denial.
