# A hosted Kindred Paths

**Pilot status.** The [Harbor deployment](../infra/README.md) runs the dynamic app behind an access gateway. Guests see one server-scoped set. Invited editors use the full synthetic collection. The current versioned S3 snapshot is temporary. No private collection data has been migrated.

**Production proposal.** Keep the local app available. Use one authoritative store per collection to avoid
conflicting edits from Git, the web app, the CLI and MCP.

## What to reuse

Tracker and World Building already put a site behind CloudFront, use Cognito
for the web API, and route the API and MCP to separate Lambda functions.
Tracker checks record versions on writes. World Building keeps immutable
content in S3 and indexes revisions in DynamoDB. Reuse those patterns and
the existing CDK conventions for Kindred Paths.

The current Next.js editor uses server routes and server components. Its
static export is a read-only gallery. Move those reads and mutations behind
the authenticated API before serving a static editor bundle, or host the
dynamic web app separately during the transition.

| Data | Proposed home | Write boundary |
| --- | --- | --- |
| Card JSON and design documents | Immutable S3 objects with DynamoDB revision records and current pointers | Save checks the expected version and commits a history entry |
| Art, assets, exports and rendered images | Private S3 objects | Separate originals from reproducible caches |
| Drafts | DynamoDB by collection, user and card | Autosave with revision checks across devices |
| Chats and choices | A thread record, separate ordered turns and action records in DynamoDB | Per-user access, card ID for card threads, explicit selection for collection chats |
| Tabs and temporary multi-selection | Browser state | Device-specific, independent of the shared draft |
| Search | A versioned collection index with the existing shared search logic | Refresh after Save and keep deleted cards out of normal search |

Keep large snapshots and tool results in S3 when needed. A DynamoDB item
[has a 400 KB limit](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html).
Copying today's entire workspace JSON into one item would couple every
keystroke to every conversation.

Upload immutable content first. A conditional transaction then advances
the current pointer, adds the revision and records pending rendering work.
Only acknowledged versions appear in history. Restore creates a fresh
revision. Preserve explicit checkpoints for comparing changes since a release,
which replaces the role of Git HEAD in Recent changes.

Use a durable job ID and lease for long AI calls and renders. Local PID checks
and filesystem locks do not coordinate separate Lambda instances. Requests
must be idempotent and proposals must still match draft revisions and scope.
Keep provider keys server-side, check collection membership for every read
and write, and scope MCP access separately. Back up user data and rehearse
a restore. Keep Git for code and downloadable, reproducible collection snapshots.

## Rendering

Keep interactive previews in the user's browser. A save queues an immutable
revision for the pinned Playwright Chromium renderer. Serve cached PNGs and
thumbnails from private storage via authorized URLs. A cache miss can show
a pending preview. An older job must never replace a newer revision.

Include card contents, art hashes, face index, set symbols, fonts, renderer
build and Chromium version in the cache key. Render one image for Adventure
and two for Transform or Modal. Keep the existing request allowlist and
isolated page per render. Stage the specific permitted art and assets locally
in the worker. Do not let a card select arbitrary network destinations.

**First experiment.** Package a Linux Chromium worker with the required assets.
The local Card Conjurer checkout occupies about 13 GB including 8.4 GB of Git
history. The image directory alone is about 4.3 GB. Measure the final image.
Lambda allows [10 GB uncompressed including all layers](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html).
If startup, size or batch throughput is poor, use the same queue and renderer
in ECS on Fargate. [Fargate storage](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-storage.html)
can accommodate a larger worker. Keep the browser warm within each batch.

Record cold and warm timings, memory, cost per batch and failure recovery.
Compare the Linux output with the existing goldens and the independent V1
text-weight samples before accepting a rendering environment. Investigate
any difference in fonts, rasterization or wrapping before changing baselines.

## Migration order

1. Deploy an isolated Harbor pilot. Exercise sign-in, two-device conflicts,
   chat recovery, backup restore and the render comparison above.
2. Build a read-only importer and exporter. Verify card IDs, both faces,
   artwork references and hashes, historical revisions, drafts and chat
   links on a copy. Report unsaved and uncommitted changes separately.
3. After approval, freeze writes briefly, import the final delta and compare
   counts and hashes. Switch web, CLI and MCP together. Retain the original
   checkout as a read-only recovery point. Roll back only after exporting
   any newer hosted changes.

