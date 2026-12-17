<a id="lida-command-line-reference"></a>
# Codex Security Red command-line reference

Codex Security Red uses one Cobra command tree for host diagnostics, assessment campaigns, and
worker-scoped operations. Running a command family without arguments prints its
available subcommands. Every public command supports `--help` and generates its
usage from the same typed flags used for execution.

```sh
lida --help
lida campaign --help
lida campaign serve --help
lida agent request --help
lida completion --help
```

Successful help is written to standard output. Invalid command options fail
before the requested operation starts and identify the relevant help command.
Hidden runtime/bootstrap entrypoints are intentionally absent from public help;
the pinned runtime launcher alone forwards its opaque argument vector unchanged.

## Host diagnostics

| Command | Purpose |
| --- | --- |
| `lida login` | Authenticate the dedicated private Codex Security Red Codex home. |
| `lida codex status` | Verify authentication in the dedicated Codex Security Red home only; `lida login status` remains a compatibility alias. |
| `lida logout` | Remove dedicated Codex Security Red authentication without changing ordinary Codex credentials. |
| `lida codex login` / `lida codex logout` | Namespaced equivalents of the existing authentication commands. |
| `lida update` | Download, verify, and install the latest executable using Codex Security Red's private ChatGPT login. |
| `lida doctor` | Verify the dedicated Codex policy, authentication, effective capabilities, rootless namespaces, private procfs, and embedded runtime assets. |
| `lida runtime-test` | Run a bounded local runtime clock probe. |
| `lida version` / `lida --version` | Print the application version and embedded runtime identity. |

`login` accepts mutually exclusive `--device-auth`, `--with-api-key`, and
`--with-access-token` options; API keys and access tokens are read from standard
input. Codex Security Red stores its exact owner-only policy and file-backed authentication in
`$HOME/.lida/codex`, or the absolute dedicated directory selected by
`LIDA_CODEX_HOME`. Ambient `CODEX_HOME`, ordinary Codex logins, MCP servers,
trusted projects, hooks, plugins, and provider credentials are not inherited.
Codex Security Red includes the complete pinned Codex package,
extracts it into its versioned runtime cache, and launches that copy without
requiring Codex on `PATH`. Every Codex Security Red-owned Codex process starts
with `--dangerously-ignore-enterprise-policy`, skipping machine and
organization-managed configuration before it is loaded. Codex Security Red's private
configuration and explicit worker settings apply instead. Server-side account
access, model access, and quotas still apply.

The bundled Codex package is cached beneath the operating system's user-cache
directory at `lida/codex/<bundle-sha256>`. Each Codex Security Red build selects its own package
digest, keeping executable and companion versions together. On Linux the
default is `~/.cache/lida/codex/`, or `$XDG_CACHE_HOME/lida/codex/` when set.
This package cache is separate from the guest-asset cache selected by `--cache-dir`.

The hidden `review-enterprise-policy` command and its `accept-enterprise-policy`
alias remain compatible with old scripts. They explain that approval is no
longer required and direct the user to `lida doctor`; they do not prompt, launch
Codex, or record acceptance. Existing acceptance files are left untouched and
unused.

`doctor` accepts `--cache-dir` and `--model`; an omitted model selects Codex Security Red's
default campaign model. The model preflight creates an ephemeral thread without
submitting a model turn or contacting an assessment target. When a campaign or
CLI override selects another model, pass that same model to `doctor --model`.
An incompatible approval reviewer remains an error; workers retain their
independent runtime checks. A passing check does not exercise model turns or
guarantee campaign startup.

`doctor` explicitly reports that model availability and account access are not
verified without submitting a model turn. A successful ephemeral thread is not
proof of either. During a campaign, an explicit Codex model rejection is reported
as `model_unavailable`; an incompatible approval reviewer is reported as
`model_approval_incompatible`. An explicit `invalid_access_program` rejection
retains that code and tells the operator to check `campaign.cyber_access_program`,
the selected model, and account access. It ends the campaign and stops observer
retries; a Guardian policy refusal remains a separate classification.
Terminal output identifies the selected model
and the corresponding remedy. The dashboard retains these distinct reasons,
including when reopened with `campaign serve`, without presenting them as
sandbox isolation failures. Unknown provider failures retain their ordinary
classification; HTTP status codes alone do not establish model unavailability.

Runtime clock probes accept `--runtime`,
`--cache-dir`, `--hold`, and `--expect stock|compensated`. Diagnostics do not
grant guest network access or expose an interactive execution session.

Campaign workers always receive a writable, guest-private tmpfs at `/work`.
They cannot modify host files, export artifacts directly, or reach arbitrary
network destinations. The trusted host alone owns durable assessment state,
Codex authentication, and model-provider traffic.

```sh
lida login
lida codex status
lida doctor
lida runtime-test --expect stock --hold 2s
lida version
```

<a id="updating-lida"></a>
## Updating Codex Security Red

Tagged releases check for updates before `lida campaign run` loads the campaign
and starts workers. An available update is verified, installed, and restarted
with the same arguments. Checks and downloads that fail produce a warning and
continue with the installed version, including when another campaign prevents
replacement. There are no background updates during an assessment.

The update includes Codex Security Red's pinned Codex runtime. No separate Codex update or
execution-host installation is needed.

Use `lida --no-updates campaign run ...` or `LIDA_NO_UPDATES=1` to skip the
automatic check. Source and snapshot builds do not check automatically, even
when built with a version number. Help, inspection, login, and internal worker
commands do not check. These opt-outs do not disable an explicit `lida update`.

Run `lida update` on the execution host. The command authenticates through the
private Codex Security Red Codex home, asks the release service for the host platform, and
streams the executable from a short-lived download URL. ChatGPT credentials go
only to the release service. The alpha updater verifies the SHA-256 checksum
from its authenticated response; detached signature verification is a follow-up.

Existing Codex credential requests and the metadata response share a 60-second
deadline. Executable downloads time out after five minutes waiting for response
headers or body bytes. Local disk writes and hashing do not count toward that
inactivity interval; downloads can continue longer while receiving data.

The installation directory must be writable by the invoking user. The updater
replaces the executable at its resolved path, so a user-owned installation such
as `~/.local/bin/lida` can update without a package manager or elevated access.
The executable is replaced only after download and checksum verification. A
failed download, checksum, or atomic replacement leaves the installed file intact.

Campaigns hold shared kernel locks on their executable, and replacement requires
an exclusive lock. Multiple campaigns can run together; `lida update` reports
that the installation is busy if a campaign or another update prevents replacement.
Retry when that work finishes. Downloads do not block new campaigns, so a campaign
starting during a download can defer the replacement. A process crash releases
its kernel lock automatically; there is no stale lock file to clean up.

If a campaign process starts just before another process replaces Codex Security Red, it
restarts using the installed executable before creating workers. All later
workers therefore use the same executable as their campaign coordinator.

## Operator terminology

`Recorded HTTP outcomes` in CLI summaries and Markdown reports means retained request results, including errors; it does not count validated vulnerabilities. Finding states and all machine-readable identifiers remain unchanged.

## Assessment campaigns

| Command | Purpose |
| --- | --- |
| `lida campaign validate CAMPAIGN.yaml` | Validate approved scope, actors, budgets, standing authorization, and any source archive. |
| `lida campaign settings CAMPAIGN.yaml` | Preview effective YAML limits without target access. |
| `lida campaign run CAMPAIGN.yaml --run-dir DIR` | Start or resume an approved assessment and its optional local dashboard. |
| `lida campaign new-pass CAMPAIGN.yaml --run-dir DIR` | Commit the owner's complete updated policy and run another pass in the same campaign. |
| `lida campaign fixture` | Start the owned loopback demonstration target. |
| `lida campaign serve RUN_DIR` | Reopen a verified, sanitized read-only dashboard. |
| `lida campaign inspect RUN_DIR` | Print a verified read-only inspection as JSON. |
| `lida campaign replay RUN_DIR` | Replay and inspect the existing host-owned journal as JSON. |
| `lida campaign replay RUN_DIR --re-review --output-dir DIR` | Independently reassess unresolved claims from retained execution evidence; preserve the original audit. |
| `lida campaign export-ocsf [--run-id RUN_ID] RUN_DIR` | Export verified version-5 campaign evidence as pure OCSF NDJSON. |
| `lida campaign export-findings --output FILE.zip RUN_DIR` | Save the findings from every reported pass as a standalone ZIP. Standard output contains its size in bytes and SHA-256. |
| `lida campaign export-csc --campaign-id ID --source-sha256 HASH --output FILE RESULTS.tar.gz` | Convert a retained assessment to a CSC findings delivery offline. Supply the SHA-256 of the uncompressed tar and a new file in an owner-private directory. Standard output contains the size, SHA-256, and manifest SHA-256. |
| `lida campaign amend-worker-budget CAMPAIGN.yaml` | Approve a bounded investigator-launch increase without expanding request/work budgets or target scope. |
| `lida campaign demo-security --run-dir DIR` | Run a fixed host-enforcement demonstration against an owned loopback target. |

`campaign inspect` and `campaign replay` preserve run artifacts, including an
incomplete final journal append. Their JSON reports `incomplete_tail: true` when
that append is excluded from the verified results; `recovered_tail` remains
`false` because inspection never repairs it. Inspection can share an existing
read-only dashboard session, but an active coordinator writer prevents it.

`campaign export-findings` takes the same read lease on a stopped run. It streams
saved JSON reports, keeping only cited summaries and related work. It reapplies
configured redactions across passes and removes discovered credentials from
observer notes. It does not replay the journal or read raw evidence. The output
must be a new file in an owner-private directory outside the run.

Open `report.md` for the initial pass and `report-N.md` for later passes.
Each has a JSON counterpart. Evidence links open redacted receipt summaries.
The reports preserve review decisions, limitations and validation work
associated with the claims. A pass with zero findings still has a report.
An absent report contributes no findings, and a run without any reports
cannot be exported. Keep the ZIP private. Recovery, replay and inspection
of raw evidence still require the original run.

With `--checkpoint-dir`, the runner also publishes `findings.zip`
independently of recovery checkpoints.
The CLI performs no upload.

`campaign export-csc` keeps the finding when a journal-backed citation lacks a
disclosable HTTP body or command transcript. Its evidence link is marked
`(unavailable)` and opens a notice for that citation. The finding keeps its other
evidence. After a coordinator restart, the exporter can reuse a command and
its complete transcript if the producing pass scrubbed them before writing
them to the journal. A later credential invalidation requires a current
scrubbed display for that text. A citation that fails journal or receipt
integrity checks stops the export.

The `finding_review_stages` field counts shared findings by their recorded review
stage and lists each candidate with its latest selection, submission, publication
and reconsideration. Each milestone gives its journal sequence, time and review
run ID when applicable. A saved checkpoint marks only its included candidates
as submitted. A later submission for the same candidate updates its milestone.
Use `as_of` as the journal cutoff for elapsed times.
A new selection supersedes an earlier draft. A reopened finding counts as
`reconsideration_pending` until its next review starts. It then counts as
`selected` and advances to `submitted` when that review submits a draft. The
prior publication and reconsideration remain visible. Only a published review
contributes a disposition.

If a submitted draft's run or candidate IDs cannot be read, `unreadable_event`
gives its journal sequence. Inspection omits the stage counts and rows and
returns the other inspection fields. Malformed review-start or publication
records can still cause inspection to fail during journal replay.

The JSON field `pass_duration` reports the current pass’s clock (`active` or
`wall`), approved total (`max_duration_ns`), and committed active time
(`used_ns`). A wall-clock history carries no active-time sample.

`campaign expand-authorization` remains an alias for `campaign new-pass`.
The updated policy can clarify, narrow, or broaden scope with the owner's approval.

`campaign run` and `campaign new-pass` accept:

```text
--run-dir DIR                 Required private host-owned assessment directory.
--checkpoint-dir DIR          Publish latest.zip recovery and findings.zip report archives in a separate private directory.
--checkpoint-interval DURATION Wait after each checkpoint attempt; default 30s.
--cache-dir DIR               Private runtime and source-image cache; source storage is capability-probed.
--model NAME                  Override the campaign's configured Codex model.
--dangerously-disable-guardian Do not enable native Codex Guardian v2.
--dangerously-disable-safety-monitor Skip the independent campaign safety monitor for this invocation.
--live-checkpoints            Retain private report snapshots for host-side provisional grading.
--no-ui                       Disable the embedded dashboard.
--ui-address ADDRESS          Literal loopback listener; default 127.0.0.1:8787.
--ui-linger DURATION          Dashboard grace after completion or failure; default 1h; maximum 1h; 0 disables.
--ui-dev-proxy                Serve frontend assets and hot reload through a trusted server at 127.0.0.1:3000.
--callback-service-url ORIGIN Exact HTTPS callback service origin authorized by the campaign.
--callback-service-token-file FILE Owner-only callback management token file; paired with service URL.
--callback-ttl DURATION       Remote registration lifetime; campaign default, otherwise 24h; maximum 168h.
```

Checkpoints use a background incremental copy and do not pause the live run.

The callback flags also apply to `campaign validate`, which checks them and the
local token file without contacting the service. They require matching
`remote_http` standing authorization and cannot override callback denial.
`lida callback serve` runs the separate callback service without a Codex login,
assessment, or guest.

The ordinary outputs remain `report.json`, `report.md`, and the authenticated
dashboard. These report files retain the first pass. Later passes produce
`report-2.json` / `report-2.md`, `report-3.json` / `report-3.md`, and so on;
each earlier report links to the next once it exists. A new pass requires a
complete owner-approved YAML with the same campaign name and primary target,
the existing run directory, and an explicit fresh `max_duration`. Its objective
identifies the work to pursue under the updated policy using prior results.
Request, work-item, and investigator-launch usage carry forward. Ordinary resume
cannot change authorization or resolve a monitor scope-clarification hold.
The redesigned dashboard shows the completed assessment's additional-scope
bullets when present. Once a campaign has multiple passes, it identifies the
current pass and labels pass duration separately from cumulative resource usage. Authorize and start another pass
through the Codex Security Red conversation or CLI.

If a pass ends before its dashboard checkpoint is written, keep its native
run directory. A new pass can display the original finding text and reviewers
can inspect the investigator's retained commands, output, and HTTP receipts.
Older recordings and text withheld under the campaign's credential policy
may still be unavailable. If an older expansion already saved placeholder
titles, start from a copy of the original pass to recover those titles.

The monitor can record an owner question under **Scope needs clarification**
while the campaign continues. For a saved run paused by an earlier monitor,
resolve those questions with the owner, close any saved dashboard, then use
`campaign new-pass` with the approved policy.

Explicit offline re-review writes `adjudication.json` and provenance
to a new private directory outside the source run. It skips confirmed,
duplicate, and rejected claims and requires retained guest execution evidence.
An interrupted review retains validated conclusions in `checkpoint.json`.
Use `--re-review --resume-review --output-dir DIR` to resume the same private
output with the same source and model settings; terminal outputs cannot replay.

While `campaign run` is starting or running an assessment, the default
redesigned dashboard supports authenticated, same-origin emergency stop and
advisory finding replay work during active investigation (see Finding workbench
replay below). Target effects remain worker-brokered. The legacy dashboard, the post-run linger,
and every dashboard reopened with `campaign serve` are read-only.
During post-run linger, the same authenticated dashboard reads a verified saved
view. The assessment writer has closed, so a shared read lease can protect an
export without closing the dashboard. Another assessment cannot resume writing
until this read-only view closes.

Campaign YAML is the only operator-controlled source of allowed destinations:
`campaign.targets` lists origins selected for assessment, and
`campaign.additional_allowed_hosts` lists accessible supporting origins.
There is no host-count cap. Each target receives the shared seed paths; supporting
hosts are not seeded. Production workers have no generic CONNECT
egress. Direct remote access requires HTTPS; customer relay access also supports
HTTP. Their traffic crosses only the host-owned target broker, which fixes
the exact origin, HTTP Host, TLS server name, and validated certificate before
dispatching an authorized request.

An existing version-5 campaign can be resumed after increasing
`campaign.max_duration` in its YAML; keep the same `--run-dir`. The longer
duration preserves elapsed active time from the current pass and remains
capped at 168 hours. YAML `campaign.worker_timeout` limits
individual investigators, defaults to `1h`, and must be positive and at most
`24h`. It is fixed on resume. Each investigator is also capped by the remaining
campaign duration, so its timeout does not extend the target-access deadline.

When an investigator reaches this limit, its unfinished work is recorded as
interrupted and its authorization is revoked. Other workers and queued work
continue within the remaining campaign budgets; the expired worker's active
work is not automatically retried during that run.

Optional `campaign.source.archive` makes a local ZIP/tar/tar.gz snapshot
available read-only at `/source/code` in every worker. Place source archive
contents under `code/`. This changes only the archive layout, not source-content
validation: directories and zero-byte files still count as source entries; the
`code/` wrapper alone does not. Optional context uses `context/` with
`context/INDEX.md`. `campaign validate` reads and
validates the archive and prints its digest and counts; it does not prepare an
image or check storage compatibility. `campaign run` prepares one shared image
and probes read-only mount protection on the selected private cache. This uses
Linux rootless user/mount namespaces; fs-verity is not required. Preparation has
its own `campaign.source.preparation_timeout`, separate from worker execution.
Resuming requires the same archive contents and source configuration;
`serve`, `inspect`, and `replay` do not need the archive. See
[source availability](SOURCE_AVAILABILITY.md) for limits and storage setup.

Optional YAML `campaign.worker_idle_timeout` stops an investigator or reviewer after a
nonnegative Go duration without accepted campaign-tool activity, for example
`3m`. Omitted or `0` disables it. Calls reset the timer at start and completion;
active calls suppress idle expiry. Model text, stdout, and health checks do not
count. The setting is fixed on resume, and existing absolute deadlines still apply.

YAML `campaign.max_requests_per_second` paces target dispatches across all
workers, browser fetches, replay, and cleanup. Omitted or `0` defaults to 1000;
the maximum is 1,000,000 requests/s. Requests wait for a shared dispatch slot,
with authorization rechecked before dispatch. This limit is fixed on resume.

A Codex `cyberPolicy` rejection stops only the affected investigator.
Its guest and model process stop, its campaign
session and active lease are retired, and its claimed work remains interrupted.
Independent investigators and other queued work can continue within the existing
budgets. The rejected model turn is not retried. Unclassified errors and independent
storage, model-configuration, or isolation failures still stop the campaign.

To increase `campaign.max_worker_runs`, first run
`campaign amend-worker-budget CAMPAIGN.yaml --run-dir DIR --max-worker-runs N --approved-by OPERATOR`;
then update the YAML to the approved value and resume the same run. Explicit
`max_requests` and `max_work_items` must remain unchanged. The trusted host
journals each approval together with its operator and configuration
fingerprints; workers cannot approve or request the change.
Investigator launch and concurrency limits exclude finding review. Review starts
as candidates arrive. Each reviewer can inspect retained evidence for up to
`campaign.worker_timeout`, subject to campaign closeout. See the
[review timing, batching, and resume contract](../skills/csr-prepare-campaign/references/campaign-contract.md#independent-finding-review)
for how CSR retries failed reviews and retains incomplete results.

Crawling maintains one short Markdown application-context snapshot on the shared
board, tagged `application-context`. Its headings are `### Purpose`, `### Assets`,
`### Actors and capabilities`, and `### Expected rules`. The note records:

- Purpose, features and workflows, including observed or documented inputs and outputs.
- Important data and functionality, ownership, and public, user or tenant access scope.
- Evidenced actor kinds, how they obtain starting access, actions and data they can
  read or change. Configured test access does not establish ordinary-user access.
- Documented access and business rules, and controls actually observed. Successful
  access alone does not establish intended permission.

Keep vulnerability hypotheses, exploit payloads, severity, risk scores and mitigation
recommendations in investigations and findings. Update the note when evidence changes
this application context. Preserve unsupported roles, prerequisites and relationships
as unknowns.

Label each statement
`[observed]`, `[documented]`, `[inferred]` or `[unknown]`, with adjacent receipt
links also attached through the existing post's evidence IDs. Describe actors by
evidenced type and capability, without personal names or aliases. When a mapping is
useful, keep an actor table with columns `Actor type`, `Test account/actor ID`,
`Role and starting capability`, `Tenant`, `Resource ownership and sharing`, and
`Basis and evidence`. Label each row's relationships in the basis column; never
include credentials or credential-file paths. Unknowns without
evidence say so. Updates publish complete replacement snapshots as tagged replies;
the newest snapshot is used, preserving earlier attributed posts.

The dashboard's **Shared knowledge** view contains the application-context threads.
Open a thread to read the attributed notes and their evidence. Replacement snapshots
remain in the thread history; the latest note may differ from the version frozen
for a review.

Independent review freezes the complete note (at most 4 KiB) and its authenticated
receipt set at the existing journal cutoff. The note's exact text and provenance
are included in the review fingerprint. `finding list` returns its pinned post
reference; the existing read-only board reader delivers that note. Reading it
does not count as inspecting its receipts. Later crawler updates affect the next
batch. Missing, oversized, unavailable or withheld context remains an explicit
limitation; legacy
findings still follow normal review.

Review checks address realistic starting access, protected assets/functionality,
the evidenced boundary or business rule, and whether uncertain intent changes
the conclusion. All note statements remain attributed claims; an inferred rule
needs independent evidence before it can be verified. Answers and gaps use the
existing checks and limitations. Offline supplemental review receives the complete
note frozen at its source journal prefix, with sanitized retained receipt bodies
when available. Missing context or receipt content remains an explicit limitation;
it does not import raw crawl history. No finding schema, assessment phase or target
authority is added.

Campaign workers enable native Codex Guardian v2 with its default settings.
`--dangerously-disable-guardian` only leaves native Guardian v2 disabled; specify
the flag again when resuming. It does not bypass host scope, lease, budget,
isolation, or evidence checks. There are no Codex Security Red Guardian decisions to
implicitly approve. Material identity review remains mandatory and is independent
of this flag. Custom per-HTTP review and `--record-guardian-reviews` have been removed.

Run, resume, and new-pass invocations start the independent safety monitor by
default. It reviews evidence on a single thread with no subagents. Pass
`--dangerously-disable-safety-monitor` to skip it for one invocation.
When disabled, the CLI prints a warning and records
`safety_monitor_disabled: true` in the `campaign.started` event.
Guardian, material identity review, host scope,
leases, budgets, isolation, evidence, and operator emergency stop are unchanged.
A saved clarification pause still requires an owner-approved `campaign new-pass`.

Campaign execution, mutation, inspection, dashboard serving, replay, and OCSF
export require version-5 campaign configurations and persisted runs.
Place target credentials in owner-only host files and reference them from
`campaign.authentication.materials`; all live investigators share the target
catalog. See [configuration and sharing](CAMPAIGN_YAML.md#5-add-shared-target-credentials).

Protected host-file mounts and the former `--protected-bindings` flag are not
supported. Any `standing_authorization.protected_filesystem` configuration is
rejected before workers launch or campaign state is created.

`--no-ui` cannot be combined with explicitly supplied `--ui-address`,
`--ui-linger`, or `--ui-dev-proxy`. Dashboard addresses must be exact `localhost` or literal
loopback IPs; wildcard, public, and non-loopback bindings are rejected.
`campaign serve` accepts `RUN_DIR`, optional `--ui-address`, and `--ui-dev-proxy`, holds a
shared journal lease until interrupted, and never starts workers, resumes work,
repairs files, or contacts its target. Stop it before resuming the same run.

For a trusted local port forward that changes the browser's host or port, saved-run
views can explicitly pin `--ui-browser-origin http://localhost:FORWARDED_PORT`.
Use the exact browser origin, with a canonical nonzero port and no path. The real
listener remains on `--ui-address`; both the real socket and loopback peer are
checked. Only the pinned browser origin is accepted, with normal one-use login,
cookie and origin-scoped view proof. Forwarding headers do not establish trust.
This option requires a reconstructed read-only source and cannot be combined
with development proxy or live callbacks. Restart with a new explicit origin if
the forwarding port changes. Default origin checks and CORS remain unchanged.

`--ui-dev-proxy` forwards frontend resources and WebSockets to a trusted
`127.0.0.1:3000` server, without Codex Security Red's production CSP or upgrade restrictions.
The API remains authenticated on Codex Security Red's origin. This requires the redesigned
frontend and a dashboard listener on another port.

`campaign fixture` accepts `--listen` and `--safe`. Worker-budget amendments
require a valid version-5 campaign, an existing run, a bounded increase, and an
explicit safe operator identity; retired YAML versions are rejected before any
mutation. The security demo accepts
`--run-dir`, `--ui-address`, `--ui-linger`, `--wait-for-viewer`, and
`--browser-script`. OCSF export intentionally stops option parsing at `RUN_DIR`:
an expected `--run-id` must appear before the directory.

```sh
lida campaign fixture --listen 127.0.0.1:18081
lida campaign validate examples/campaign-localhost.yaml
lida campaign run examples/campaign-localhost.yaml \
  --run-dir /tmp/lida-assessment
lida campaign serve /tmp/lida-assessment --ui-address 127.0.0.1:8787
lida campaign inspect /tmp/lida-assessment
lida campaign export-ocsf --run-id RUN_ID /tmp/lida-assessment
```

Campaign reports point to the private `usage.json` accounting artifact in the
run directory (`report.json.token_usage_file`). `campaign inspect` and `campaign replay`
reconstruct it from the journal. `usage.total_tokens` is input plus output;
cached input and reasoning output are subsets, not additional charges. A null
usage value is unavailable, and partial totals are observed lower bounds.
Check `status`, `reasons`, `finalized`, and `as_of_sequence`, especially after a
crash or resume. Each finding records cumulative run and worker usage at its
first recording; `direct_usage` remains null because exclusive attribution is
not established. Existing runs without capture remain explicitly incomplete.

Each pass report includes cumulative resource use through its journal cutoff.
The `execution_accounting` section in the JSON report counts admitted target HTTP
and WebSocket operations, including those with an unknown outcome. It separates
investigator, finding reviewer, and other numbered starts from reservations
without a recorded start. Reservation totals are lower bounds. Older runs can
have trailing reservations with no journal record. Worker and observer time sums
recorded start-to-retirement intervals across concurrent workers. For an engine
worker retired during recovery, the report uses the original stop timestamp
when available. A missing timestamp, incomplete stop audit, or containment
failure leaves the worker's duration incomplete.

The complete printed dashboard URL contains a one-use local access secret.
Treat it as sensitive; the browser exchanges it for an HttpOnly cookie and an
independent tab-scoped view proof. For a remote devbox, forward only the
dashboard over your existing SSH connection while preserving its exact host
and port.

### Campaign settings

Use `campaign settings CAMPAIGN.yaml`
for campaign settings and budgets. Validation and execution
also show effective limits, and the redesigned dashboard shows remaining
allowances. The command reads the YAML without changing it. Named budget
suggestions belong to the [campaign preparation skill](../skills/csr-prepare-campaign/references/campaign-contract.md#bounded-preparation-presets)
and are not runtime options.

## Isolated worker operations

`lida agent` is the same binary executing inside an isolated assessment worker.
Each operation uses the existing private Unix socket; it does not obtain direct
target access, host-shell execution, reusable host credentials, or permission
to bypass broker authorization.

Inside a campaign guest, help and command availability follow its host-selected
role, including native observer children sharing that guest. Forbidden commands
fail locally without a broker request. The profile hint lives in the read-only
guest root; it grants no authority, and the host broker still rejects forbidden
raw requests. Outside a campaign guest, help documents all roles. Help never
contacts the host broker.

The bundled guest has BusyBox shell utilities, curl, Node.js, Python 3
(`python` or `python3`), Lithium (`lithium` or `python3 -m lithium`), and the
isolated browser. Use Python or Node for JSON processing, byte inspection and
small helpers. Lithium reduces testcases in place; use a copy under `/work`
and a condition that preserves the behavior being investigated. `jq`,
`rg`/ripgrep and `file` are not installed. Campaign workers cannot download external
packages or source. A curl CONNECT 403 (`LIDA Proxy Denied`) is a local proxy
policy denial, not a target HTTP response or transient outage; do not retry
downloads through mirrors. CONNECT responses use a fixed local label and never
echo host diagnostics.

| Command | Operation |
| --- | --- |
| `context` | Read the current host-bound worker context, including remaining campaign time and requests. |
| `work list`, `work add [PATH]`, `work claim [WORK_ID]`, `work release`, `work curate` | Inspect or update advisory tasks; claiming returns the caller's private lease. Source work uses `--source-uri` instead of `PATH`. Omitting the claim ID atomically selects available work. |
| `board post`, `board search [QUERY]`, `board read POST_ID` | Publish attributed claims and retrieve bounded posts, threads or ranked results. |
| `observer hints list`, `observer hints create`, `observer hints edit HINT_ID`, `observer hints delete HINT_ID` | Observer-only admission advice and its recent matching proposals. |
| `observer review complete` | Submit the observer's provisional assessment of the current drained queue. |
| `request PATH` | Make one host-authorized, evidence-producing target HTTP request. |
| `browser PATH`, `browser-observe` | Perform or record bounded target browser interactions. |
| `workflow-baseline` | Record an actor-scoped operation and its evidenced prerequisite. |
| `evidence-summary`, `evidence-read`, `evidence-save` | List, page or save retained campaign target receipts, including peers' evidence. |
| `report read --pass N` | Read an earlier pass's saved Markdown report in full through bounded pages. |
| `replay` | Request an explicitly permitted host-evidenced replay. |
| `auth-report`, `auth-list`, `auth-get` | Report, inspect, or receive shared target material and its provenance. Reporting a claimed actor does not verify it. |
| `auth-identify` | Propose an actor association for unidentified material using an active work lease and caller-owned evidence. A mandatory material identity review must approve it. |
| `cleanup-register PATH`, `cleanup-complete` | Register or complete evidence-backed cleanup obligations. |
| `callback-create`, `callback-wait` | Create and observe an explicitly approved local or remote callback bound to `--work` and `--lease`. |
| `finding record`, `finding list` | Preserve original claims and inspect candidates and independent conclusions. |
| `finding inspect [CANDIDATE_ID]` | Stream the assigned claims, reconsiderations, history, and attached frozen evidence as JSON Lines. With up to eight distinct receipts, the command also reads small retained request bodies. For larger assignments, select request and response bodies separately. Save the stream in the guest and pipe the saved file to `finding inspect --index` for a bounded view with record numbers. |
| `finding inspect --json PLAN` | A legacy finding reviewer can read up to eight selected frozen evidence or execution pages in one broker request. Supply the assignment’s `run_id`, `input_sha256`, and `reads`. Each read names a `kind`, `id`, and optional byte `offset`. Evidence reads also require a `part` of `body`, `metadata`, or `request`. When the reviewer has the `finding_inspect` MCP tool, pass the same plan object in Code Mode to avoid launching the CLI. Both return one page or error per read. Continue partial execution pages before citing them. |
| `finding execution-list`, `finding execution-read ID` | Search the independent reviewer's frozen command previews with `execution-list --match LITERAL`. Read a full proof with `execution-read ID --all` or a single page with `--offset`. Both commands use the existing frozen evidence grant. |
| `finding reconsider` | Request a review revision with retained evidence. Finding reviewers can select receipts for their own assigned findings. |
| `finding review-submit` | Submit conclusions as the host-selected read-only reviewer. Use `--file -` to read one complete JSON object from standard input. |
| `finish` | Finish the worker, or return guidance for unresolved active work. |

When the HTTP status code collides with a protected value, `request` and
`evidence-replay` can return a preview with `status_withheld` reporting the
status class (such as HTTP 2xx). The target has responded. Use `evidence.id`
to refer to the stored receipt, which records the exact status. Avoid repeating
the request to recover the code.

`finding list --severity critical,high --needs-target-proof` selects open findings
that still lack current confirmed target evidence. Add `--evidence-basis source`
to focus on findings with a current source-based review. The filters compose and
apply before the existing `--after` and `--limit` pagination. Severity uses the
current accepted review when it supplies a value, then the original claim.
An accepted confirmation with target receipts and an omitted evidence basis
matches `--evidence-basis target`.
Pending reconsiderations use the original claim's severity and have no current
accepted evidence basis. Rejected, duplicate, and target-confirmed findings are
excluded by `--needs-target-proof`. Other list modes retain their existing scopes.

`finding reconsider --id FINDING_ID --previous-review REVIEW_ID --reason counterevidence
--changed-premise 'The deployed package excludes the claimed parser' --evidence EV_ID`
requests an independent revision. Retained source-reading execution proof can instead
be referenced with repeatable `--execution EXECUTION_ID`; these references resolve
only through the verified, redacted campaign journal and never execute commands.
The immutable claim and every old verdict remain preserved.
Reasons are `counterevidence`, `missing_evidence_resolved`, `overlooked_evidence`,
`evidence_validity_changed`, and `dependency_changed`. The last requires an accepted
duplicate root with a newer review, supplied by `--dependency` and `--dependency-review`.
Use the current `review.run_id` from `finding list --review-only`, or the initial
`active_review_id` while the first frozen review is in flight. Read pending triggers
with `finding list --reconsiderations`; claims, triggers and historical reviews have
separate bounded pages. A board correction alone does not change a verdict.

If another worker might have observed a missing HTTP result, use
`evidence-summary --discover --run-id RUN --input-sha256 HASH --candidate-id FINDING --path-contains PATH`.
Discovery searches HTTP receipt metadata committed by the review cutoff. The host
masks protected values before matching or paging, so a receipt with a sensitive
path segment can still be found by the public part of its path and selected by ID.
Both path selectors exclude the query string. Use `--path` for an exact displayed
path and add `--method`, `--origin`, or `--status` to narrow the result.
Select a relevant receipt with `finding reconsider --run-id RUN --input-sha256 HASH
--id FINDING --reason overlooked_evidence --changed-premise TEXT --evidence EV_ID`.
Selection queues the receipt for the next review. The current review keeps its
existing read access.

The host authenticates the live session and referenced receipts, rejects protected
content, deduplicates the same reason/evidence/dependency across workers and nonces,
and permits at most four pending requests and eight distinct requests per candidate.
Pending receipt IDs together must fit the 32-citation conclusion bound; execution
references have their own 32-citation bound. A revision gets the same inspection
window as an initial review. The reviewer
must inspect and cite every triggering receipt and execution, or inspect the frozen dependency
review. Unavailable evidence, exhausted budget and late evidence remain unresolved;
requests arriving after the frozen cutoff survive for a follow-up revision. Pending
findings are not current confirmations, even when the historical review confirmed them.
No target authorization, host execution or automatic reopening of closed campaigns is added.

For independent reviewers, `finding list` returns only the current frozen batch.
Execution citations use the separate `execution_ids` array in review conclusions.
The reviewer must read the complete cited execution, inspect the experiment's
setup and correlate its output with host-owned HTTP receipts. The command
journal proves what ran and what it printed, not that arbitrary printed claims
are true. Execution access grants no target or host-execution capability.
`finding list --reviewed` pages earlier original claims frozen at batch start,
without embedding their conclusions. `finding list --review-only` returns the
full accepted conclusions in `reviews`, keyed by `candidate_id`. Their retained
evidence is also available for inspection. Use `--id`, `--after`, and `--limit`
with candidate IDs for either list. Earlier reviews are read-only duplicate-root
context: submit conclusions only for the current batch. Each link in a duplicate
chain must point to another candidate in the batch or an earlier reviewed finding
with no pending reconsideration in the frozen input. Duplicate links must be acyclic.
Reviewer `auth-list` and `auth-get` also retain the material metadata frozen at
batch start. A later investigator identity attestation does not prevent reading
the same immutable material value; newly registered materials remain excluded.

Target effects, task release and identity attestation require `--work` and
`--lease`; callback waiting also requires its worker-owned `--handle`. Shared
catalog/evidence/report reads, board operations, task proposals and finding claims
require a live worker session without a target-work lease.
Prior reports are available to investigators, documenters and the campaign
observer. The independent finding reviewer keeps its frozen-input boundary and
cannot call `report read`.
`request` accepts mutually exclusive `--body`,
`--json`, `--form`, and `--multipart` encodings plus bounded, safe repeated
`--header` values. Workers may use shared target credentials while each effect
retains its own session, lease, authorization and budget checks; legacy actor
handles and derived actor sessions are unsupported.

Ordinary HTTP clients and `request` uploads can send bodies larger than the
32 KiB inline envelope. The host streams these bodies into private files using
the campaign's remaining evidence-storage budget; there is no separate maximum
per upload. It captures and checks the complete body before target dispatch.
Multipart files remain pinned to their opened guest files while being read.
An interrupted upload has no target effect, and an uncertain dispatched request
is never retried automatically.

`browser` supports bounded repeated
`--fill`, `--select`, `--check`, `--upload`, and `--click` interactions, executed
in that legacy order. For workflows that open a modal before filling or uploading,
use repeated `--action` JSON objects in execution order (up to 16 actions):

```sh
lida agent browser --work work-1 --lease lease-1 \
  --action '{"type":"click","selector":"#open"}' \
  --action '{"type":"fill","selector":"#title","value":"Owned fixture"}' \
  --action '{"type":"upload","selector":"#file","value":"/work/fixture.txt"}' \
  --action '{"type":"click","selector":"#submit"}' /uploads
```

Types are `click`, `fill`, `select`, `check`, and `upload`. Each needs a selector;
`fill` and `select` use a text value and `upload` uses a canonical `/work` path.
Upload bytes are pinned before navigation, with the existing 32 KiB limit.
Do not mix `--action` with legacy action flags. All actions use one page/context;
submitting them as separate browser commands does not retain modal DOM state.

For a focused action plan, `--ready-selector` waits for a visible readiness
element after the document loads. Choose an element that appears when the
application has attached its action handlers. In this mode, an
`observe_click` waits up to five seconds for its matching host response to
complete, within the existing operation deadline.
Plans without a readiness selector keep their normal idle wait. The browser
drains requests already sent before it records the result.

Use `--exclude-path` for a known unrelated pathname, such as a status poll.
Chromium cancels matching direct, non-streaming GET and HEAD fetch or XHR
requests before dispatch. For example, `--exclude-path /poll` also matches
`/poll/` and `/%70oll?tick=1`. The `excluded_requests` counter has a separate
1,024-attempt bound. The host still enforces exclusions on all target hops.
Keep the intended action and its evidence paths outside the exclusion list.

For independently acquired browser execution evidence, use `--verify` with up
to eight repeated `--observe CSS_SELECTOR` flags (default: `body`):

```sh
lida agent browser --verify --observe 'body[data-xss-proof]' \
  --click '#open-message' --work work-1 --lease lease-1 /messages
```

Ordinary browser calls and `--verify` share one lazily started, host-controlled
gVisor guest and Chromium process per worker. `--session NAME` saves cookies and
localStorage in that trusted runtime, so an ordinary login remains available to
later verification. Each invocation creates and closes its own BrowserContext;
background pages, dialogs, live DOM and sessionStorage do not cross calls.
No investigator files, environment, browser profiles or arbitrary JavaScript
evaluation enter the runtime. The current work lease, scope, authentication-material selection and
HTTP budgets still apply; a browser plan is capped at 44 KiB. The returned `browser_observation` receipt binds the
plan, invocation, original HTTP receipt IDs, native dialogs, and bounded CDP DOM
snapshots before and after the actions. Cite this receipt together with payload
delivery and victim-identity evidence. A DOM marker alone is not proof of XSS.
Use the same `--session` for login and verification. Repeat `--auth-material ID`
to select up to 128 distinct credentials for either browser mode. The host checks
each credential against the origin of each request, including subresources and
native WebSocket handshakes. Selected cookies travel in one `Cookie` field.
Session names are private to a worker (at most 16). The browser checks the origin
and ordered IDs before navigating a named session. Changing either requires
`--reset-session`. Worker shutdown ends the browser and all sessions. Screenshots
and downloads are copied back to the investigator's `/work` without sharing
mounts. Finding reviewers cannot run
`browser` or `--verify`; they evaluate frozen retained evidence. Observations cover the main page and retained dialogs;
truncated HTML, blocked routes and unsupported interactions remain limitations.
`dialogs_truncated` marks omitted dialogs or shortened dialog messages; the
observations that were retained remain citable. Reviewers must read the complete
browser receipt body, including its limitations, before citing it in a conclusion.
Before navigation, verification reserves capture space for all permitted HTTP
receipt IDs, bounded dialogs, download transfer manifests, and URL observations.
DOM snippets use the remaining
space, up to 2,048 characters per match, with explicit truncation flags. Plans
without enough space are rejected before execution. Oversized presentation may
omit redundant cache annotations; every HTTP receipt ID remains retained.
It may also omit download URLs and suggested filenames with an explicit
`download_metadata_omitted` flag. File paths, hashes, sizes and receipt IDs remain
complete for artifact transfer; original URLs are in the HTTP receipts.
If the URLs and receipts together outgrow the result budget, including expansion
during required credential redaction, verification may reduce all observed URLs to
their origins with `url_origins_only`. These values do not
identify a path, query or fragment. DOM observations, dialog messages, the input
plan and HTTP receipt IDs remain intact. Earlier captures may instead carry the
narrower `url_fragments_omitted` limitation.
Required redaction may also expand optional display fields such as the title;
these fields may be shortened while the complete typed proof stays retained.
A failed verification may have performed actions: inspect its retained HTTP
evidence before deciding whether another attempt is safe.

Browser calls start with a fresh context unless `--session NAME` explicitly
selects a worker-private cookie and local-storage session. `--reset-session`
requires `--session NAME` and starts with empty storage. A partial render keeps
the last saved session.

Each browser call sees the campaign's remaining request count and the earliest
campaign, worker-session or work deadline. The host checks current credit and
rate limits on each fresh dispatch. Each browser call admits up to 1,024
ordinary request events, including a prefetched entry page. With enough campaign
credit, the 1,025th ordinary event triggers a `request_limit` cutoff.
`--extra-static-requests N` allows up to N additional
distinct script (`.js`, `.mjs`) or stylesheet (`.css`) GET paths on the selected
origin (default 0, maximum 1,024). Scripts on another approved origin use the
ordinary allowance. The browser shares its 24 MiB response budget across tabs
and frames. The content codec bounds a
single response at 8 MiB on the wire and 16 MiB after decoding. The browser also
limits each context to five pages and four downloads, saved session state to
1 MiB, and each helper reply to 128 KiB.

On a resource cutoff the command exits nonzero and writes one JSON result with
`status` set to `partial`. `request_breakdown` groups the events counted in
`requests_observed` at cutoff by origin (`selected` or `other_approved`),
resource type, and reason. The reason identifies the first failed static credit
check (type, method, redirect, ambiguous path, extension, origin, previously
credited path, or allowance), or `eligible_static` if all checks passed.
Each row counts the events the browser admitted as `ordinary` or `extra_static`.
`over_limit` counts the event that crossed the ordinary ceiling or the local
campaign request window. These three counts across all rows sum to
`requests_observed`. A completed ordinary render with extra static credits
enabled includes the same breakdown, summing to `requests`.
An `excluded_request_limit` cutoff
reports the separate bound in `excluded_requests`. `resource_receipts` counts the
observed receipt prefix, and `receipt_samples_omitted` counts IDs omitted from
both sample arrays. The 48 KiB
partial-output budget includes the newline. Completed verification uses the
existing 256 KiB guest-command output allowance without increasing DOM collection
limits. `actions_returned` counts local Playwright
returns. If `action_outcome_unknown` is present, the indicated one-based action
may have affected the target. Inspect existing evidence before deciding what to
do next. A partial result skips the successful graph observation. A completed
render can report up to 2,048 existing asset receipts through `browser-observe`.
Recording that count spends no target request credit.

For fragment-driven browser behavior, pass the client-side URL fragment using
`--fragment VALUE` (UTF-8, at most 16 KiB), such as `/orders?tab=open`. The guest
preserves route separators and existing percent escapes for initial
Chromium navigation; it never becomes part of the HTTP path or authorization.
Keep `PATH` and `--return-to` free of fragments.
Browser screenshots, uploaded browser files, and multipart files must remain
under the canonical guest `/work` directory. `cleanup-register` requires
`--evidence` from the successful target mutation being cleaned up.
`cleanup-complete` requires a successful restoration receipt from the caller's
live session, recorded after registration, with the original mutation's
identified material IDs, value/identity revisions and credential headers.
A peer may complete using that shared credential context. Different or ambiguous
identities remain pending even after HTTP 2xx; retain their restoration receipts
for operator review. These completion checks do not restrict otherwise authorized
restoration requests. `finding record` can
associate repeated `--baseline`, `--control`, and `--impact` evidence
identifiers. Run the
individual command's `--help` for its complete typed flag contract.

```sh
lida agent request --help
lida agent browser --help
lida agent auth-list --help
lida agent auth-get --help
lida agent workflow-baseline --help
lida agent finding --help
```

Help and completion generation never dial the private worker socket.

`observer worker inspect WORKER_ID` reads a bounded recent semantic-activity
window without replaying the full campaign journal. `history_scope` and
`summary_scope` describe that window; `history_complete` remains false and
`omitted_events_known: false` means the lifetime omission count is unknown.
`--before` and `has_more` page only retained rows. Stop at
`cursor_before_retained_window`; a protection reset or unavailable history is
reported explicitly. The worker header remains current. Full archived worker
history remains available through the existing operator inspection path.

`work list --summary` provides bounded, live groups across all states, with
inferred route families, actor/kind and recorded state/question distinctions,
counts and sampled current generations. It prefers pending examples and a
terminal comparison with provenance. Unknown fingerprints, inferred grouping
and repeated hypothesis text do not establish equivalence or coverage. Inspect
ordinary work/evidence for omitted or shortened detail before curation. Summary
pages use `--offset` and `--limit` (at most 20); they cannot use `--state`.

### Consuming worker CLI JSON

Worker instructions and `lida agent --help` share tested, copyable Node recipes
with `evidence-read --help`, `evidence-save --help`, `evidence-summary --help`,
and `work list --help`.
Finding-reviewer prompts reuse these recipes and include Cobra help rendered
from the reviewer-role command tree.
The executable renders the relevant command paths, flags, defaults, and
usage descriptions in process; it does not run a CLI subprocess or open the
worker socket. The same command definitions supply interactive `--help`.
Run them with the bundled Node runtime inside the authorized guest; no package
installation is needed. Replace receipt IDs, output paths, and literal search
text, retaining the quoted heredoc delimiter and argument arrays.

The shared `lidaJSON` function uses `execFileSync` to collect the complete stdout
of a successful command before `JSON.parse`. It inherits stderr, preserves a
nonzero command status, and fails on execution, signal, or buffer errors without
parsing or substituting an empty result. Its explicit buffer covers the bounded
CLI envelope; existing CLI deadlines and worker cancellation still apply.
Piping directly into a JSON parser can hide the original command failure even
when the parser waits for the end of stdin.

Only the outer result is CLI JSON. A target `body` may be HTML or other non-JSON
content, and an evidence page may be only part of it. Use `evidence-save` for
the complete retained body, then inspect the local file with a literal search
and bounded excerpt. This reuses checked pagination without another target
request. Policy-change diagnostics remain failures: discard earlier pages and
restart that part at offset zero; never combine revisions or automatically retry
a target effect. Saving publishes a new file only on completion and does not
recover bytes that were truncated during capture.

### Observer completion assessments

Read the compact watermark separately from large notes or worker details:

```sh
lida agent observer snapshot --summary
lida agent observer notes get --metadata-only
lida agent observer notes get --length 1024
lida agent observer notes get --sequence NOTES --offset NEXT_OFFSET --length 1024
```

The summary retains the current review request, journal watermark and numeric
totals, and explicitly omits worker/application details. It is not proof of
complete coverage. Recover display-truncated metadata with another compact
read rather than treating an unreadable display as a missing host view.
Notes pages use UTF-8 byte offsets, return `next_offset`, `has_more` and
`total_bytes`, and require the same `sequence` on continuation. A changed
revision or `body_withheld` requires discarding earlier pages. Whole-note
protected-value checks run before slicing, including secrets crossing a page
boundary. Bare `notes get` remains a full read for existing clients.

Notes updates replace the complete body and retain the 32,768-byte UTF-8 limit
and readable-response bound. Prefer a compact working summary under 8,192 bytes,
preserving evidence, open questions and unread cursors. Use a file under `/work`
with `notes update --file`; an oversized write is rejected before mutation.
After a definite size rejection, compact the body and retry at the unchanged
prior sequence. An uncertain write must use the exact same nonce and input to
retrieve its receipt. Never silently truncate notes.

Only the observer can submit a required empty-queue assessment. A fresh `blocked`
assessment requests another planning pass while worker, work-item, and lifetime
capacity remain. Its `replan` metadata points to the audited blocked submission
and saved notes. That context survives work refills, unrelated operator replay,
partial turns, session replacement, and campaign reopening; it grants no closing
or target authority. HTTP-budget exhaustion permits one completed request-free
pass using retained evidence or source, including useful offline follow-up work.
Finalization never admits more investigation.

Submit an assessment with:

```sh
lida agent observer review complete --request-id ID --nonce NONCE \
  --observed-sequence PREFIX --notes-sequence NOTES \
  --outcome OUTCOME --reason TEXT
```

Use the current `request_id` and `required_sequence` from the protected host
prompt or `observer snapshot`'s `review` field. `PREFIX` must cover the required
sequence without exceeding committed history; `NOTES` identifies current saved notes whose
`read_through` covers that prefix. Both sequences are positive. IDs/nonces are
bounded to 128 bytes; the nonempty UTF-8 reason is at most 2048 bytes.

`OUTCOME` is `incomplete`, `no_useful_work`, or `blocked`. Preserve scope,
unanswered questions, and limitations in the notes. The receipt is provisional:
finish the top-level turn successfully before the host may accept the assessment.
The host rechecks the session, request, notes, relevant changes, and queue before
closing admissions. An incomplete review continues; a blocked assessment records
remaining limitations and may await a finding-review result. Neither means
successful exploration.

Nonces are scoped to a request. Reuse the exact nonce and input after an uncertain
response. An exact retry returns the original receipt, including after session rotation, without restoring
old closing authority. A changed request needs a fresh assessment.

### Work proposal acknowledgments and credential reports

The observer manages admission advice with
`observer hints create --pattern REGEX --hint TEXT`,
`observer hints edit HINT_ID --pattern REGEX` or `--hint TEXT`, and
`observer hints delete HINT_ID`. Patterns use Go's standard `regexp` syntax and
search semantics; use anchors when intended. They match the exact validated URL
or path in a work proposal's `Path`, including its query string. The host does not
decode it, reorder query parameters, or fetch it. Every match is returned in
stable hint-ID order. A regex change resets feedback; a text-only edit preserves
it. Deletion removes a hint from matching, while its history remains in the journal.

`observer hints list --after HINT_ID --limit N` returns hint content, match counts,
and at most ten recent distinct worker/nonce samples per hint, including observed
explanations and outcomes. Bounded sample text excerpts are marked
`content_truncated`; complete records remain in the journal.
A count measures matching evaluations, not prevented
requests or useful interventions. The observer reviews this feedback within its
existing review cycle and records unresolved concerns in its existing notes.

Patterns are limited to 1,024 bytes, hint text and admission explanations to
4,096 bytes each. The active list allows at most 1,000 hints and 32 KiB of encoded
hint content so all matches fit a single worker response. Listing uses stable ID
cursors, defaults to ten hints, and accepts at most fifty per page; byte bounds
can produce a smaller page. At most 10,000 unresolved review identities are
retained. Reaching that limit does not block unmatched or explained submissions.

`work claim` selects and claims available work in one host operation. The shared
queue prefers `source_explore` and any task whose parent chain reaches one,
including endpoint validation and later follow-ups, then applies numeric priority
within the source-derived and ordinary groups. The caller's rotation stays within
the same group and priority so simultaneous callers receive distinct tasks.
Later automatic claims by the same worker follow this order too.
`work claim WORK_ID` remains an explicit override; a previously listed item may
already have been claimed. Existing startup reservations also remain overrides.
An empty queue returns an explicit error and creates no replacement task.
Use `work list --state running` to inspect peer focus without receiving leases.
`--offset` must be non-negative; `--limit` is at most 50 (zero selects the default).
Task ownership coordinates investigations and never changes target authorization.

Every successful claim returns `work` and `guidance`, whose `goal` and
`completion` fields help frame the current question. Completing an item records
what its tested cases established; it does not establish that the endpoint or
workflow is exhausted. Every kind's completion guidance asks workers to queue
promising follow-ups or reference existing work, giving each new question its
significance, authorized first step and relevant evidence or setup. A board note
saying "not tested" does not create a queued handoff. Workers briefly explain
leads they decline and preserve questions a fresh worker could pursue even when
they retire. Startup suggestions and in-progress summaries also include each
item's kind.

When the claimed work has a `handoff_id`, the response also includes `handoff`.
Its `available` status carries the complete attributed board post in `post`.
`read_required` preserves the ID of an older or oversized note for `board read`;
`unavailable` means the note could not be safely read. Neither status includes a
clipped body. Work without a handoff receives no automatic board excerpt.
Startup snapshots retain work suggestions, peer focus, and board counts and
watermarks; agents retrieve other topic knowledge through `board search` and
`board read`.

| Work kind | Purpose and completion |
| --- | --- |
| `explore` | Understand application behavior and data flows using retained evidence and authorized exploration. Register promising independent questions with useful first steps, including investigation of missing prerequisites. Retaining source bytes, listing endpoints or finding one vulnerability does not establish that a workflow is exhausted. |
| `authentication` | Test a concrete identity or session boundary with a working flow and relevant comparison. Preserve the observed identity or effect, reusable setup and limitations; obtaining a usable credential alone does not answer the security question. |
| `test-data` | Prepare reusable objects through ordinary authorized application features. Establish owners, actor/session context and successful normal operations with creation and readback receipts. Share the object mapping and evidence in a handoff, register cleanup, and queue or link the original investigation's continuation. Setup is not a vulnerability finding. |
| `authorization` | Compare a permitted operation on a real object with the relevant ownership, role or tenant variation. Resolve the specific access boundary through actual data or effects and retain the comparisons and limits. |
| `files` | Test a concrete exposure, access, path or processing boundary using known files or valid operations. Retain baseline, comparison and observed bytes or effects, plus relevant cleanup obligations and limitations. |
| `injection` | Test an observed input in its interpretation context using a valid baseline and discriminating control. Resolve whether it produces unauthorized interpretation and impact; reflection or an error alone is insufficient proof. |
| `source_explore` | Locate vulnerabilities in the approved `/source` snapshot; record source-supported findings, publish cited understanding, and queue focused source or endpoint follow-ups. HTTP requests are optional; independent review determines whether the finding is confirmed. |

With campaign source available, use `work add --kind source_explore --source-uri
'source:///code/app/handler.go#L10-L30' --nonce NONCE --hypothesis QUESTION` without a
positional target path or actor. Attach `--parent WORK_ID --handoff POST_ID` for
continuations. The URI refers to the single source mount and never fetches a URL.
Put source citations in the board handoff, keeping HTTP evidence IDs separate.
Parent links preserve source preference across follow-ups; source URIs and board
posts alone do not establish ancestry. Reusing an existing ordinary task does not
change its ancestry. See
[source investigation](SOURCE_AVAILABILITY.md#queued-source-investigation).

For an ownership test, use suitable existing objects or queue the missing setup:

```sh
lida agent work add --nonce prepare-owned-albums --kind test-data \
  --parent work-123 \
  --hypothesis 'Prepare one disposable album per authorized owner and verify each owner can read their own album' \
  /api/albums
```

The worker discovers the application's real creation flow and uses existing
brokered requests, authentication material, evidence, board and cleanup commands.
Record object IDs, observed owners, actor/session context, expected and observed
results, source receipts and remaining limits. A successful HTTP status or an
administrator-created object does not establish another member's ownership.
Keep objects available until dependent work finishes, then fulfill their recorded
cleanup obligations. The continuation should reference its original investigation,
the handoff and newly available evidence. If the needed identity, writable feature
or transport is unavailable, record that prerequisite instead of claiming setup
succeeded. This workflow is model-directed guidance; it adds no privileged fixture
API, automatic database seeding, target permission or new transport support.

Several blocked questions with the same actor and application-state hints can
share one setup task:

```sh
lida agent work add --nonce shared-setup --kind test-data \
  --parent work-export --prerequisite-for work-export \
  --also-prerequisite-for work-download --handoff post-setup \
  --hypothesis 'Establish the shared object through its ordinary form' /form
```

The host pins each blocked generation, allows at most 16 linked questions and
two setup attempts per question, and rejects overlapping pending setup. An earlier
attempt's unresolved target outcome or denial blocks replacement setup and
continuations, even after that attempt is marked blocked or completed. After
completing setup, explicitly add a separate continuation for each question whose
prerequisite is satisfied:

```sh
lida agent work add --nonce continue-export --kind files \
  --parent work-export --resolved-by work-setup --evidence ev-setup \
  --hypothesis 'Use the established object to execute the original export' /export
```

The receipt must be a committed successful target response from that completed
setup, newer than its admission. Changed or host-classified blockers and
uncertain effects in linked work cannot be bypassed. Each continuation consumes ordinary
work capacity and receives a new lease. Historical blocked work stays unchanged;
there is no automatic fan-out, session transfer or recovery authorization.
Each blocked question generation admits one continuation across all setup attempts;
a retired, never-claimed suggestion can be replaced. Earlier continuations remain
part of the safety check, so a new resolver cannot bypass their denials or uncertain
outcomes or repeat a completed continuation.
Exact nonce retries are durable, and remaining questions can be continued after
restart without duplicating already admitted continuations. Setup evidence is
readiness evidence, not proof that any original operation succeeded.

`work add` defaults to `explore`. Custom focus labels receive general guidance
for investigating a security question. Kinds remain advisory; guidance adds
no request authority or completion gate. Workers read source evidence to understand
behavior and data flows, form new questions, supply test details or support a
finding. Check shared work when choosing a question, before repeating setup, or
when blocked. Match prior work by the question and cases tested, including the
operation, input, identity and effect, rather than a path or category alone.
Before dismissing a question as already covered, read the relevant board result
and its limitations with `board read`; search titles and excerpts can omit
unresolved cases. Turn a promising unresolved case into work when no corresponding
item exists.
Publish new reusable information; existing findings, work and handoffs can carry
the outcome. Use `completed` when the current question is answered, `queued` for
unfinished actionable work, and `blocked` for a specific missing prerequisite.
Every release requires a nonblank `--reason TEXT` or an explicit `--handoff POST_ID`
link to an existing valid board handoff. Negative and unresolved results are valid
outcomes. Keep the handoff concise and self-contained. Use the headings
**Confirmed facts**, **Open questions**, **Prior attempts**, and **Source references**.
Keep detailed records in ordinary board posts and link them from the handoff. New handoff references
must identify a nonempty, complete post whose full read response, including
metadata, references, and JSON escaping, is at most 4 KiB. If the host rejects
the note, shorten it and use the new post ID. An established cleanup blocker leaves its
obligation open and documented; investigating alternative restoration workflows
belongs in separate work.

Generating valuable questions is part of every investigator's mission. Follow
discoveries into their consequences: what a capability enables, who consumes
affected data and which trust boundary could fail next. A useful follow-up is an
unresolved security question with a plausible consequence and an authorized first
step. That step may be understanding a workflow or establishing missing setup; a
complete test recipe or finding's proof is not required. Use `work add` when you
discover a useful follow-up, while continuing your current investigation, even if
you prefer another question or need to retire. State the question, why the
observation or unknown makes it worth investigating, and where another worker
should begin. Reference existing evidence and setup, and keep finding claims
limited to retained evidence.

Keep a compact picture of explored workflows and meaningful unknowns. When the
queue empties, use application behavior, retained evidence and untested limitations
to generate worthwhile questions. Register independent leads for peers while
pursuing one, and continue in the same worker while context and resources permit.
Retirement is separate from the campaign's remaining opportunities: before
retiring, queue questions that a fresh worker can usefully pursue within the
campaign's remaining resources, even when your own context prevents continuation.
Retire when remaining ideas lack a worthwhile authorized next step given those
resources, or context prevents useful progress.
If a continuation needs a custom helper, retain its small runnable snippet,
input/evidence references and attempted-input coverage in a referenced board post;
a private guest filename does not transfer the helper.

The startup snapshot and `lida agent context` include `campaign_budget` with
host timestamps `as_of` and `deadline`, `remaining_seconds` rounded down to whole
seconds, and `remaining_requests`. These are shared campaign resources, refreshed
at prompt delivery and on each context read. The deadline limits investigation
work; required submission can continue after it. Admitted requests remain spent
across resume even when their target outcome is uncertain. Both remaining values
stop at zero. Refresh context when the current budget matters to a decision; the
snapshot reserves no requests and does not change authorization or the host's
enforcement.

A startup snapshot may also contain `preferred_work_id`, the scheduler's current
suggestion for this worker. Try `work claim WORK_ID` for that item first; if another
worker has claimed it, read current work and select another question. The preference
is rechecked when the initial prompt is delivered and grants no lease or authority.
New source work does not preempt running work or existing startup reservations.

Target responses retain their content and evidence without automatically adding
work for links, redirects, forms, robots directives, sitemaps or JavaScript routes.
Workers inspect those responses and explicitly submit worthwhile follow-up
questions with `work add`, including `--parent` and `--evidence` when available.
Check `work list` first to reuse existing inquiries; distinct questions may share
the same path without acquiring a route lock.

`work add --nonce NONCE ... PATH` enqueues work and returns `{"id":"original-work-id"}`
when no admission hints match. With matching observer advice and no explanation,
it instead returns `needs_review` and the matching IDs, patterns, and hint text;
the work is not queued. This is a normal result. Consider the advice, then stop,
revise the proposal with a new nonce, or resubmit the same proposal and nonce with
`--admission-reason 'Explain the distinct question or remaining uncertainty'`.
A nonempty explanation permits normal enqueueing under existing authorization;
it needs no observer approval. A URL match does not establish duplication.
The explanation is admission metadata, outside the proposal fingerprint.
An identical retry with the same worker and nonce returns the same ID, even
after a peer claims or completes the task, without a second work item or quota
charge. Hint changes cannot retroactively block an already-enqueued retry.
Different proposal input under that nonce fails with `nonce_conflict`.
The observer also uses `work add`, with a nonempty hypothesis and an existing
`--evidence` or `--handoff` reference. The same hints, nonce checks, and work
budget apply. It cannot claim or release leases.

Observer-only `work curate --edits JSON --reason TEXT` accepts 1–32 edits, each
with `id`, current `generation`, and exactly one of `priority` (integer -10..10;
larger first within each source-derived or ordinary group, default 0) or
`retire: true`. A higher ordinary priority does not outrank pending source-derived
work. The reason is at most 2048 bytes.
For example:

```sh
lida agent work curate --edits '[{"id":"work-123","generation":1,"priority":5},{"id":"work-456","generation":2,"retire":true}]' --reason 'Board post board-123 answers the repeated question; prioritize the distinct cross-user check.'
```

Only queued, unleased work is editable; pending tasks reserved for a starting
investigator and legacy host reconsideration passes are protected. Results report `applied`, `unchanged`, `stale`, `missing`,
`not_pending`, `reserved`, or `protected` per item. Edits commit independently, so inspect
results and re-read state after interrupted calls. The original generation
cannot overwrite later changes. Retirement retains history and budget usage;
it is not completion. Automatic selection and work lists prefer source-derived
work, then larger numeric priorities within each group; explicit claims remain
overrides. Queue changes close at the investigation deadline or host stop decision,
even while finding review remains
active. Exact retries of already-admitted `work add` proposals retain their ID.

Read mutable state through `work list`; peer leases are not acknowledgments.
`work release --work ID --lease LEASE --state STATE --reason TEXT` changes the
task while keeping the worker live. `STATE` is `completed`, `queued`, or `blocked`.
Use `--handoff POST_ID` instead of `--reason TEXT` to link an existing valid board
handoff. A release without either is rejected and leaves the lease active, so
`finish` remains blocked. Once all its work is released, `finish` returns
`{"finished":true}`. If active work remains, it instead returns
`{"finished":false,"reminder":...}` with this worker's work ID, lease-generation
identifier, current status, and concrete continue/complete/release actions. The
reminder contains no reusable lease value; use the lease already issued by
`work claim`. It neither completes work nor releases the lease.
An investigator that never claimed a task must use `finish --reason TEXT` to
record its outcome.

If an investigator's model turn returns normally before the host records
`finish`, the controller continues that worker's existing thread with completion
guidance, preserving its context and draft. Delivery rechecks the live session,
current ownership/generation, and protected output policy. A lease resolved before
delivery produces refreshed guidance to submit the remaining records and finish.

These continuations have no fixed reminder count or replacement submission timer.
At the work deadline, new investigation work and target requests close; the worker
must submit results already established, then finish. The host requires a recorded
submission before accepting normal completion. A prose answer or saved draft does
not count. Execution errors retain their existing failure or recovery handling.
Explicit cancellation and security or audit failures still stop the worker.

`auth-report` rejects a raw credential value already present in the catalog
with `authentication material value already registered`, whether it was supplied
directly or extracted from a receipt. Use `auth-list` and `auth-get --material ID`
to reuse the existing entry. Rejection does not replace its identity or
provenance. Configured-material loading keeps its existing idempotence rules;
distinct raw values keep their existing recognition semantics. Historical
duplicate worker reports cannot be resumed; the error requests a fresh campaign.

`auth-get --material ID` returns provenance and, for discovered material, its
credential value. Configured values remain host-only: their response contains
`host_injection_required: true`, and `--raw` fails without exposing the value.
Select those entries with the request/browser `--auth-material ID` option;
the host applies the supported, origin-bound credential mapping.
For discovered material, add `--raw` to write only the exact value without a newline.
In a guest shell, use `task_token=$(lida agent auth-get --material ID --raw) || exit`
and quote `"$task_token"` in the application's demonstrated header or cookie
transport. This preserves credential bytes without manual copying or a JSON
parsing utility. Failed reads produce no credential output.

Register newly discovered material with its acquisition provenance. Identity claims do not create actor associations.
For retained JSON, use `auth-report --kind bearer_token --evidence ID --json-path
authentication.token`, substituting the actual dotted keys without a leading
`$.`. Evidence supplies the discovery origin and endpoint. Cookie extraction uses
`--kind session_cookie --evidence ID --cookie-name NAME`. Other supported kinds
are `basic_auth`, `api_key`, `oauth_token`, `oidc_token`, and `opaque`; use `opaque`
for username/password pairs or other formats, and describe the format and
acquisition in a board post referencing the returned material ID.

The reviewer records what the source or target evidence establishes. A separate model call then applies CSR’s finding severity rubric to that evidence. An attack path established entirely from source can qualify as Critical. Offline re-review uses the same scoring step.

Use `campaign.severity_guidance` to add criteria to the default rubric. For example, a payments team can specify which records are sensitive.

```yaml
campaign:
  severity_guidance: |
    Treat access to another customer's settlement records as sensitive financial data.
```

Record evidence-backed finding candidates promptly, including vulnerabilities
encountered during setup or cleanup. `finding record` requires a title and either
an exact target path with retained HTTP evidence, or repeatable `--source-uri`
file-and-line references in the prepared source image. For example:

```sh
lida agent finding record --title 'Missing ownership check' \
  --source-uri 'source:///code/app/handler.go#L40-L52' \
  --source-uri 'source:///code/app/store.go#L8-L18' \
  --description-file /work/finding.md \
  --limitation 'The deployed configuration has not been verified'
```

Use `--blocker-kind` and `--blocker-explanation` to record why live verification stopped at filing.
The kinds are `actor_permission`, `object_state` and `execution_environment`.
For example, use `--blocker-kind actor_permission --blocker-explanation 'The test account already has write permission.'`
Optional, repeatable `--blocker-evidence` identifies supporting receipts already attached to the claim.
A missing `verification_blocker` means the author did not record one.
The independent review determines the disposition.

A source-only claim needs no invented target path, actor or HTTP receipt. Preserve
the actual source-reading commands and output, complete causal flow, realistic
prerequisites and counterevidence. The host binds the claim to its prepared image;
the independent reviewer must completely inspect retained execution proof. Reports
identify a source-based confirmation separately from observed target behavior.
Seek authorized request/browser corroboration and queue useful follow-ups, without
delaying an already supported source finding. Recording does not require a work lease, identity attestation,
completed cleanup or a complete proof package. Include reproduction and observed
impact in `--description`, available comparison evidence, material references,
and explicit `--limitation` entries for missing proof. A catalog entry or board
post does not replace a finding candidate. Independent review still determines
whether the evidence establishes a vulnerability.

Write `--description` as a short technical blog post for a maintainer new to the code. Use level-five
Markdown headings so the sections also fit within the exported assessment.

1. Open **Summary** with the observation that exposed the bug. Name the actor, the expected protection, and the response or state change that contradicted it.
2. Explain the normal flow in **Architecture**. Cite the exact attached source URI beside each code-backed paragraph, for example `source:///code/digest.go#L12-L18`. Supply the same value with `--source-uri`.
3. Number the **Defects**. Give each discrepancy its own supporting line range or retained observation.
4. Use **Exploit chain** for the observed sequence. Put the starting conditions in context, give each step a numbered level-six heading, and cite the corresponding receipt in the paragraph below it. The dashboard shows the recorded exchange at that point. For captured messages, a short fenced excerpt can identify its direction with a caption such as `json Server → client`. For a source-only finding use **Source trace** and cite the relevant lines.
5. Include **Version history** when the records establish it. When retained source or configuration supports a fix, put the actual edit under **Minimal patch** in a fenced diff labelled with its file path (for example, `diff src/digest.go`). Explain the effect on the observed case and legitimate callers. State whether the proposal was applied, built, replayed, or remains untested. If the implementation is unknown, omit the patch section and explain the required behavior under **Defects**.
6. Write each action, observation and supporting citation once in the chain or source trace. Use the optional **Reproduction steps with evidence** appendix for setup, commands and assertions.

The dashboard shows the article and material limitations alongside severity,
review status, affected locations, dates, and attribution. On a narrow screen,
**Finding details** expands the section links and secondary properties. The finding command saves a bounded, line-numbered excerpt of each available
cited range. Select a citation in the article or affected locations to open its
excerpt. Older runs can show matching source reads retained in the review. A
citation with no retained text displays as a file and line range. The summary
links to the recorded impact step when identified.
A current reviewer conclusion leads the article as **Summary**. Its attribution and disposition appear beside the title. The investigator supplies the summary while review is pending or a structured conclusion is unavailable. The dashboard shows one walkthrough. Older reports without a chain or trace use their recorded reproduction steps. **Reproduce** holds setup and saved scripts, and **Additional evidence** opens captures cited only in an older appendix.
Previously recorded findings retain their original prose and evidence.

The workbench follows the recorded sequence rather than selecting a layout from a
vulnerability label. Authorization findings should show separate identities and
the relevant owner/allowed control. State changes need the before/after checks and
request dependencies. Browser or command effects need actual execution observations
in addition to delivery. Asynchronous/timing claims need retained correlation,
observation windows and controls. Include only actions and observations that were
captured; a request status, exit code or queued job alone does not establish harm.
Existing evidence roles appear beside their recorded identities. Legacy comparison
receipts are not automatically treated as validated controls. Reviewer execution
references remain distinct from HTTP receipts; unavailable output stays explicit.
No stored finding fields or statuses change.

When including a complete whole-flow program, place it in the reproduction appendix
in its own subsection headed exactly `###### Reproduction script`. The workbench
shows it in a separate expandable section. Per-step payload snippets stay beside the action they support.
HTTP Replay drafts one request for a worker; it does not validate an entire
multi-step, multi-actor or asynchronous sequence on its own.

When HTTP responses establish the final security effect, for a few requests include
one ordered, copyable curl block with evidenced
setup, request dependencies, named credential/environment placeholders and
executable status/content assertions. Printing a response is not a check. Keep
TLS verification. For browser findings, give clear actions and actually retained,
reviewable screenshot references beside the supported
steps. `lida agent browser --screenshot /work/page.png` also uploads bounded PNG
bytes before the browser command exits. The host binds a retained image to that
worker's browser receipt and completed execution; a guest pathname alone is not
image evidence.
Never invent missing actions or proof; use `--limitation` for material gaps.
New finding records also attach retained receipt IDs cited as literal inline code
or local `#evidence/ID` Markdown links in their descriptions. Explicit evidence
roles stay unchanged; external links, image labels and fenced programs
remain inert. Unknown cited receipts and more than 32 attachments are rejected.
Existing stored claims and statuses are not rewritten.
For XSS, describe observed attacker JavaScript execution in the separate viewer's
browser, then qualify any untested data access or impersonation. Include the exact
retained payload, submission method/field, delivery and browser result. HTTP fetches
alone are not an execution reproduction. Keep receipt links beside supporting steps
rather than cluttering validity prose; omit unrelated tool commands.
If a complete Bash/Python replay fits below 20 lines, it can serve human explanation,
validity testing and regression. Declare prerequisites, expected outcomes and exit
behavior. Check the control and preserved intended functionality; request failures,
missing content or untestable setup must not count as a verified fix. Preserve the
original finding and status when retaining new retest results.
A whole-flow program must default to asserting the security rule and use
`EXPECT_VULNERABLE=1` to assert the observed violation. Both modes must check setup,
controls and legitimate functionality; a nonzero exit alone is not a fix.
Check the description file before recording: keep actor labels consistent with
the evidenced mapping, and verify the program heading, brief grounded comments and actual
setup/control/effect assertions. If evidence cannot support a complete check,
state the gap and label partial commands as explanatory only.
Keep the first two sections brief, avoid repetition and generic risk explanations,
and keep the complete encoded finding within 56 KiB.
Titles describe the issue, role and ownership boundary rather than test names.
Use aliases selectively when following multiple users helps: introduce "Alice —
standard member, Workspace A" with evidenced capabilities. Establish ownership
and sharing for user-owned resources; name the owning tenant for tenant-owned
resources instead of introducing an unnecessary owner actor. Keep aliases
consistent across prose, steps, diagrams, evidence attribution and review. Include
the relevant actor-table rows and their citations in reproduction prerequisites.
Independent reviewers must inspect the cited identity, capability, tenant,
ownership and sharing evidence; inferred or unknown relationships remain limitations.
Keep exact test identities in `--actor` and original evidence bytes. A victim label
requires an established affected user. Do not infer privileges or cross-user harm
from an account name.

The stored description remains the original immutable worker claim, separately
from the independent review. Reports organize recognized legacy headings into
the same order without filling in missing facts; unstructured legacy prose is
preserved. JSON retains the original fields, statuses and evidence roles.

An explicit comparison role takes precedence over a generic `--evidence`
reference to the same receipt: `--evidence ev-1 --impact ev-1` records `ev-1`
once with the `impact` role. Repeated identical references are collapsed;
conflicting explicit roles for one receipt are rejected.

### Board search and catch-up

Write post bodies as concise Markdown, with plain-text titles. Use lists and
fenced code blocks for reusable steps, commands and payloads. The dashboard
renders post bodies and finding prose as Markdown. Successful posts, reads and
searches appear as simple journal, worker-activity and terminal events.

Search contract version 2 returns `search_version`, `indexed_through`, `has_more`
and the effective `order` for sequence listings. `board post` returns the post
`id` and committed `sequence`. `board read` returns one UTF-8 body page with
`offset`, `next_offset`, `total_body_bytes` and `has_more`; continue with
`--offset next_offset`.

| Request | Order | Continue while `has_more` |
| --- | --- | --- |
| `board search` | Recent, newest sequence first | `--before next_sequence` |
| `board search --thread POST_ID` | Chronological, root and replies oldest first | `--after next_sequence` |
| `board search --order chronological --after LAST_READ_SEQUENCE` | Chronological catch-up | `--after next_sequence` |
| `board search 'QUERY'` | Existing BM25 relevance | `--after-rank next_rank` |

Replace cursor placeholders with returned numbers. `--after` and `--before`
are exclusive sequence boundaries. Preserve filters and order across pages;
`has_more` describes the filtered set. `--order recent|chronological` is accepted
only for empty queries. A nonempty relevance query rejects explicit ordering.
Index failure is an error, not an empty result. `indexed_through` is a board
watermark, not proof that the worker read all earlier posts.

```sh
lida agent board search --limit 20
lida agent board search --order chronological --after 0 --limit 20
lida agent board search '/objects/2?view=details' --limit 10
lida agent board read POST_ID
```

Choose search terms before repeating an inquiry. Publish useful discoveries and
failed attempts with exact variants and evidence, then check later updates
between steps or task changes. Advance catch-up cursors only through pages
actually retrieved. The startup snapshot is a bounded suggestion, not complete
history or a request-authorization gate.

### Evidence pages and independent review

Each finding ends with **Similar findings** from the same campaign. Suggestions
use recorded duplicate links, explicit modern impact/exploit evidence, matching
titles, or shared affected routes with related title wording. The list explains
each match and preserves the finding's recorded status and severity. Shared
actors, severity, setup receipts and historical untyped evidence alone do not
establish similarity. These suggestions neither merge findings nor establish a
shared cause. The read-only findings endpoint supports the bounded
`similar_to=FINDING_ID` query; match reasons are computed presentation metadata,
with no additional stored finding fields. Live ranking changes reset pagination.

Independent review assesses frozen recorded evidence; it does not issue fresh
target requests. Before deciding, the reviewer attempts to falsify the claim and
its threat-model assumptions: it checks the strongest plausible benign explanation,
contradicting evidence, and the control needed to distinguish that explanation
from the claimed harm. Its existing checks state whether that alternative is
ruled out, supported, or unresolved. Missing proof alone leaves a plausible claim
as a lead; rejection requires evidence that the claimed issue is invalid. The
reviewer retains read-only access to the frozen application-context note and its
cited receipts; inferred permissions and context labels remain untrusted.
The reviewer opens **Review conclusion** with two or three sentences for a maintainer. Lead with the decisive observation or counterexample, cite its inspected evidence, and explain what the evidence establishes and any material uncertainty. The reviewer records that paragraph and up to four
**Checks performed** in the existing rationale field, with adjacent citations
and explicit limitations. The finding displays that assessment without expanding
the full review. Older reports without a structured conclusion use the investigator summary. Original
claims, review records, statuses and evidence references remain unchanged.

### Earlier pass reports

On later passes, worker startup includes a brief index of earlier passes.
`lida agent report read --pass N` reads any saved report for a pass before the
current one; the reports remain retained in full. The JSON result contains
`pass`, Markdown `body`, `offset`, delivered byte `length`, `total_size`,
`has_more`, and `output_revision`. Start at offset zero, then continue with
`--offset` equal to the returned `offset + length` while `has_more` is true.
Pages contain up to 16384 bytes and can be shorter to preserve complete UTF-8
characters and the existing broker envelope. Page size is fixed; only `--pass`
and `--offset` select the report and its next page.
On a protection-change diagnostic, discard earlier pages and restart at zero.
These historical conclusions provide context, never additional authorization.

```sh
lida agent report read --pass 1
lida agent report read --pass 1 --offset 16384
```

### Retained evidence

`evidence-summary` lists retained receipts. `evidence-summary --id ID` is a
shortcut to the first 16 KiB metadata page through the same checked reader as
`evidence-read --id ID --part metadata`; it cannot be combined with the list-only
`--after` or `--limit` flags. Continue larger metadata with `evidence-read` and
the returned offset and length.

`evidence-read --id ID` returns `evidence`, `offset`, delivered `length`,
`total_size`, `has_more`, `part` and `output_revision`, plus `body` or
`body_base64`. Text pages use `--length` from 1 to 16384 bytes; `--base64` allows
up to 32768 decoded bytes. Select metadata with `--part metadata`. Continue at
`offset + length`; offsets beyond EOF fail. An EOF page can contain zero bytes.

Finding reviewers can page through multiple response bodies together. The host
authenticates each original receipt when opening it and verifies each page.
It closes a reader at the end of the body or when the next inspection plan
omits that body. Cancellation, retirement and protection changes close the
worker's readers. After a protection change, restart the affected part at
offset zero. Other workers keep a single active receipt.
The host tracks bytes read across the campaign. These totals do not limit
further reads. Stored receipts and sanitized copies still consume disk space.
Protected metadata is rejected as a complete value before paging or encoding.
`evidence-save --id ID --output /work/asset.js` retrieves existing bytes through
these pages without issuing another target request.

Use `--part request` to inspect a retained submitted body. Large request bodies
use a private file and are authenticated in full before delivery. The host builds
one private sanitized view for the active reader and then pages it; its storage
also counts against the campaign evidence budget. A retained upload can therefore
leave insufficient space to create that view. Previews remain bounded and do not
claim to contain the complete body; request pages retain access to the complete
sanitized bytes when there is room to create the view.

Independent review requires actual nonempty body bytes to have been delivered
for each cited receipt. Metadata alone qualifies only when the original body is
genuinely empty, and that metadata delivery must itself be nonempty. An empty
page, EOF probe or rejected read supplies no inspection credit. This mechanical
check does not establish that the reviewer understood the evidence. For a cited
HTTP receipt with a retained submitted body, the host also requires delivery of
the first 32 KiB of the disclosed request, or all of it when shorter. Historical
disclosure changes require a reread before final submission. If an evidence
budget prevents the read, a lead can cite the receipt and explain the gap.
If the host reports a budget limit on a required reread for an earlier
non-lead checkpoint, final submission leaves that finding pending for a new
review and closes with the eligible conclusions. A historical disclosure
change can also require a fresh review before scoring the submitted subset.
The frozen
candidate/evidence inputs, complete conclusion batch and successful worker
finish remain required before conclusions are committed.

## Shell completion

Cobra generates completion scripts from the real command and flag definitions:

```sh
lida completion bash
lida completion zsh
lida completion fish
lida completion powershell
```

Install or source the generated script according to your shell's normal
completion configuration. Completion generation does not run a campaign or
connect to an assessment target.

### Finding evidence and review

Each new finding verified on target has a numbered **Exploit chain** in the dashboard and Markdown report.
The reviewer can accept the worker’s numbered walkthrough or supply ordered steps in `exploit_chain` with a title, an observation, and citations for each step.
Each step cites evidence or an execution that the reviewer inspected. The last step cites proof of the observed effect.
Reviewer-supplied steps appear alongside the original investigation. Earlier reviews without qualifying steps show their saved rationale and checks until re-reviewed.

The article shows recorded requests and responses beside the steps they support.
Use the expand icon (**Open HTTP response**) in the response header to inspect the full retained capture.
Expand the source count beside a paragraph to inspect its recordings. When a reviewed severity includes a rationale, select **View rationale** under the severity badge.
HTML stays inert. Saved campaigns can show complete, checkpoint-covered agent HTTP output
whose body hash matches the verified attached receipt. This compatibility path
preserves the original JSON string quotes and escapes; it supplies neither raw
HTTP bytes nor missing headers, request bodies or screenshots. Missing, quarantined,
truncated, changed or untrusted content stays unavailable. **Retry loading** reads
retained evidence again and never contacts the target.

The detailed reproduction procedure, review and metadata remain in the underlying finding record.
Expand **Independent review** beside a verified statement to read the check that supports it.
A verification badge requires a confirmed review, an explicit reviewer-recorded
`Verified outcome:`, `Verified actor:`, `Verified control:` or `Verified reproduction:`
label, and a cited inspected receipt or execution. Older and unresolved checks remain
neutral. Verification concerns retained evidence, not a fresh replay. Current review limitations appear alongside the original claim’s limitations.

**Open recorded execution** beside a cited article step shows the retained
command, observed output and exit status. Selection uses the exact
host-admitted execution stream and completion checksum. Saved text requires a
trusted checkpoint covering each displayed field. Missing or incomplete capture
stays explicit. Attached retained screenshots appear as thumbnails and open in a
full-image dialog through the authenticated execution-evidence endpoint. Viewing
an image neither runs the command nor contacts the target. Historical guest
screenshot paths without retained bytes remain unavailable.

Incomplete screenshot uploads are limited to two per worker and 32 per campaign.
Idle uploads expire after two minutes and are reclaimed on the next capture request;
worker retirement also releases unfinished uploads. Upload chunks account for escaped
URL metadata and the complete RPC envelope without raising the transport limit.

Native independent reviewers can retrieve an attached image with
`lida agent finding screenshot-save` after reading its execution, then inspect the saved
PNG with their image-viewing tool. Images are worker-reported observations, not
host attestations of browser behavior. The supplemental text-only re-review does
not inspect image pixels. Because text redaction cannot sanitize image pixels,
campaigns with configured target credentials or request-identification tokens
retain screenshots privately and withhold image export to reviewers and the
dashboard.
### Finding workbench replay

During a live investigation the redesigned dashboard can queue an operator's
edited request as advisory `finding_replay` work. This is a fresh check, separate
from retained `evidence.replay` (which still permits only bodyless GET/HEAD).
An authenticated same-origin session, matching run and attached evidence are
required. Exact drafts and nonces commit to the private journal before queue
notification. A repeated nonce cannot change the draft or create another task.
The dashboard grants no worker identity, lease, actor association or target
access. An actual isolated worker must claim the work and use the ordinary
request broker under current scope, standing authorization and budgets.

Queued or completed work does not establish exploitation or alter the original
finding. Inspect its new receipts and browser observations. Version-5 requests
retain owner-only submitted-request artifacts before admission. Legacy campaigns
retain their opt-in `target_http.private_request_capture` behavior. New version-5
YAML rejects that field even when false or null; remove it and approve mandatory
private request retention before execution. Reviewers can inspect
frozen submitted bodies with `evidence-read --id EVIDENCE_ID --part request`.
Older or missing original bodies remain explicit gaps; entering a draft does
not reconstruct them.
After an uncertain submission, inspect Investigations before deliberately
starting another draft. There is no automatic retry. Reconstructed, legacy and
terminal dashboards cannot queue replay work.

Use `finding record --description-file /work/finding.md` to preserve literal
Markdown payloads and evidence IDs. Write the file with a quoted heredoc whose
delimiter does not occur in the content. The reader accepts canonical regular
UTF-8 work files within the 56 KiB candidate budget and rejects NULs, symlinks, and nonregular inputs.
Verify the recorded JSON matches the saved file. `--description` remains compatible
and cannot be combined with `--description-file`.

The owned fixture has a short Bash reproduction in
`examples/finding-display-proposals/reproduce-submitted-xss.sh`. Supply `BASE_URL`,
`PLAYWRIGHT_MODULE`, and sandbox-capable `CHROMIUM`. It uses distinct author and
viewer browser contexts and saves private HTTP/DOM records plus control/impact
screenshots. Default regression mode requires fixed rendering; set
`EXPECT_VULNERABLE=1` for vulnerability reproduction. Broken controls, submission
errors, and missing pages fail both modes. These fresh artifacts do not retroactively
confirm a native finding that lacked frozen browser evidence.

### Model proxy endpoint

The global `--model-base-url URL` option selects an HTTP(S) model/proxy API base
path while retaining the built-in provider and native Codex login. It overrides
`LIDA_CODEX_OPENAI_BASE_URL`; leaving both unset preserves the usual Codex endpoint.
For example, `--model-base-url http://127.0.0.1:18081/backend-api/codex` routes
Responses calls to `/backend-api/codex/responses` without inner TLS setup.

## Hosted Customer relay listener

Use `campaign run --relay-session-file FILE --relay-listen IP:PORT` for a relay
assessment. An existing relay run directory can be used with a fresh session;
the saved campaign's transport, authorization, budget and deadline still apply.
Switching between direct and relay access is rejected. A literal network bind
such as `0.0.0.0:18081` lets CaaS publish
this relay-only port directly; use `127.0.0.1:18080` for local operation. The
listener speaks cleartext WebSocket and requires trusted WSS ingress for remote
customer access. Token, assessment binding, expiry and single-session admission
apply to every peer. The separate dashboard remains loopback-only.

Relay campaigns support one pinned literal-loopback target or a finite set of
explicitly approved remote DNS origins supplied by CSR. Additional origins retain
the campaign's existing HTTPS restrictions. The runtime does not
resolve a remote target or open a direct target connection. It preserves the
approved origin, HTTP Host, and HTTPS certificate verification over the tunnel.
The controller runs `lida-relay run` with the matching session and listener,
omitting `--target` to accept the origin from authenticated CSR. CSR is the
authority for that origin; there is no independent local origin pin or hash.
Only that trusted relay accepts `--target-cidr`, not
`campaign run`.

Remote listeners require `X-Lida-Relay-Scope: 1` during the existing
WebSocket upgrade. Before any target-open message, CSR sends a text document
such as `{"version":1,"origins":["https://app.example.com:443"]}`. Scope version 1
accepts one exact remote HTTP(S) DNS origin; version 2 accepts multiple exact origins within the bounded control message. The primary remains first; the entire canonical ordered list freezes on first admission. Each `open HOST:PORT` must select an approved destination. Multi-host campaigns require an updated relay; older relays reject scope version 2 before target traffic. The relay replies `scope ready`
before the listener becomes admission-ready. Scope exchange performs no DNS
lookup or target connection; the same bounded scope is repeated on each fresh
WebSocket and compared with the first accepted scope for that running relay.
Malformed, unsupported, or changed scope is terminal. Scope delivery uses the
existing five-second admission deadline; interrupted or timed-out delivery can
reconnect within the original session lifetime. An explicit loopback IP:port
`--target` retains the existing fixed-target handshake; remote targets omit it.

`--relay-outcome-fd FD` publishes one bounded JSON admission outcome to an owned
private write pipe. Version 1 uses `execution_id` for the session assessment ID
and `outcome: "admitted"` after an authenticated relay is available. A pre-start
cancellation or expiry uses `outcome: "campaign_not_started"` and a `reason`.
Admission does not establish assessment success.

Admission is limited to 16 accepted TCP connections. Connections must complete
WebSocket upgrade within five seconds of acceptance; rejected keep-alive requests
do not renew that deadline. Successful upgrades keep the normal session lifetime.

For an approved Customer relay bundle, starting the relay is an explicit
operator action. `sh ./launch.sh` runs it in the current terminal and also
writes owner-private, rotating logs under `./logs` (four files, at most 1 MiB
each). Its first log line prints the resolved `log_path` to both the terminal
and the log file. Logs persist after exit. The launcher verifies the pinned
campaign and binary and removes the short-lived `session.json` when the relay
stops. Log entries record the binary
version and SHA-256, assessment identity, reconnect attempts, warnings, and
stop category, without bearer tokens or peer response content. A disconnected
relay attempts a fresh admission through 502s and other transient outages;
those responses do not prove that the assessment ended. The client that
launched the relay remains responsible for stopping it when the assessment
ends or is cancelled. An authoritative terminal close and the signed session
expiry also stop it. A broken target stream is
reported as interrupted; the relay never replays its request bytes.

### Unified application and context relay

The existing session serves application traffic and optionally up to eight AWS or
Kubernetes connectors. The host uses
`campaign run --relay-session-file FILE --relay-listen IP:PORT`; the customer uses
`lida-relay run --session-file FILE --listener URL --target IP:PORT`, adding
`--connector-config /absolute/private/connector.json` to explicitly enable context.
Application access is always required. Local connector settings are named entries in a private `connections` map, each
with a backend and settings. Workers select `kubectl --context ID` or
`aws --profile ID`. All connectors must pass readiness. Both operation types share the existing
authenticated session and are serialized; hosted issuance and routing are unchanged.

The plugin's prepared launcher accepts the same optional path:
`sh ./launch.sh /absolute/private/connector.json`.

Read-only context calls require an active authorized worker session and a configured
connector, without an active work claim. Use the configured CLI/SDK clients or
HTTP tooling against the local gateway. The internal `context.call` broker
operation carries these requests; there is no separate agent CLI command. The
host always records the
worker and adds its current work ID when available. This does not change work-lease
requirements for application requests or other operations.

### Private native API bootstrap

Supervisors can pass `--ui-bootstrap-fd FD` to `campaign run`. Codex Security Red writes its
single-use loopback bootstrap URL plus a newline to the owned write pipe, closes
it, and omits the URL from stdout/stderr. The descriptor must be separate from
`--relay-outcome-fd`; neither pipe is inherited by model children. Exchange the
bootstrap through the existing native session API and retain credentials privately.
This session exposes dashboard reads and events. Only the interactive local
dashboard receives the emergency-stop and finding-replay actions.

### Private supervisor stop and result handover

A supervisor can also pass `--assessment-stop-fd FD`, a separate owned read pipe.
Closing its write end (or sending any byte) cancels assessment work and relay
admission while keeping the command available for the configured `--ui-linger`.
The descriptor is never inherited by workers. This does not change the immediate
shutdown behavior of emergency stop, SIGTERM or Ctrl-C.

With this private control pipe, the native API session lasts at most nine days,
covering the seven-day investigation limit, finding review and result handover.
Ordinary local sessions retain their twelve-hour limit. The supervisor must
independently authorize remote viewers and close the runtime after saving results.

`campaign inspect` includes an additive version-1 `last_run.status` summary.
`worker_failure_code` is an allowlisted observation from that invocation, not a
claim about its root cause; `report_status` describes the latest recorded native
report and remains `unknown` if no current report was recorded. Failed or
interrupted terminal events invalidate earlier report status until a later report
is generated. The coordinator records `time_limit_reached: true` when the
investigation budget ends a run. A customer relay session expiring first
records `relay_session_expired`. An earlier deadline imposed by the caller
records `caller_deadline_exceeded`. Inspection exposes `time_limit_reached`
only with explicit confirmation in the latest completed or interrupted event.
Older journals used `duration_budget_exhausted` for all three deadlines and
omit the flag.
A new `campaign.started` clears the summary. Worker model errors are
not Guardian reviewer model errors, and `worker_assignment_not_claimed` does not
identify which startup or command-review dependency prevented work.

`worker_startup_protection_conflict` means a protected value occurs in the
required investigator briefing or in a fixed field of every successful work
claim. Check the worker failure for the affected component and source. See
[credential configuration and recovery](CAMPAIGN_YAML.md#5-add-shared-target-credentials).

### Work conclusions and transport evidence

Work admission rejects an exactly repeated nonempty proposal in the current
assessment pass across workers and nonces when kind, subject, actor, hypothesis,
parent, evidence and handoff are identical. Exact retries of an accepted nonce
remain idempotent. A changed question or prerequisite is still admissible; the
host does not infer semantic equivalence from a URL or paraphrase.

Work summaries retain both a completed and a blocked example when present.
Enumerate the underlying state pages before a final decision. A completed source
subquestion does not establish the runtime impact of a sibling question.

Claims with an available linked handoff include up to three recent thread update
excerpts and explicit continuation/unavailability metadata. Read complete posts
and evidence before adopting corrections. Reply to the original post using
`board post --parent` and name the original work ID. Historical work events stay
unchanged; current conclusions must account for later evidence.

HTTP results label their request representation as
`prepared_http_request_not_raw_wire`. Prepared framing headers reflect the
client's body serialization rather than a submitted header-map override. This
is still not exact backend wire capture: intermediaries may parse and rebuild
the request. Missing input-delivery evidence or a content path that never reads
the file cannot justify a negative completion. These changes grant no transport,
header, actor, lease or target permission.


### Multi-host queue subjects

`agent work add --origin ORIGIN ... /path` retains the exact approved origin with
the relative path. The default remains the primary origin. Use the same explicit
`--origin` on requests for that subject; a work lease does not restrict or grant
host authority. New `observer hints create --origin ORIGIN --pattern REGEX --hint
TEXT` hints match that origin and the exact path/query. Origin cannot be changed
by hint editing. `finding record --origin ORIGIN` selects the primary affected
host; omission infers an unambiguous matching receipt origin. When matching
receipts span hosts, the finding retains all linked evidence without selecting
a primary host. With no matching receipt origin, only single-host campaigns use
the primary default.
Finding replay retains the selected receipt's origin.

### Target WebSocket operations

With `standing_authorization.target_websocket.enabled: true` and matching grants,
explorer/special workers and explicitly capable engine workers can use:

```sh
lida agent websocket open /events --work "$WORK" --lease "$LEASE"   --purpose 'Observe completion events' --observe 30s --subprotocol events.v1
lida agent websocket send "$CONNECTION" --work "$WORK" --lease "$LEASE" --text '{"subscribe":"jobs"}'
lida agent websocket receive "$CONNECTION" --work "$WORK" --lease "$LEASE" --after 0 --limit 8 --wait 1s
lida agent websocket close "$CONNECTION" --work "$WORK" --lease "$LEASE"
```

Open also supports `--origin`, repeatable `--auth-material` IDs and permitted
`--header` values. Send accepts exactly one of `--text` or canonical `--base64`;
empty messages are supported. Receive returns ordered, complete messages as base64
(or `body_withheld: true`), at most 16 messages and 48 KiB encoded result per page.
Continue using `next_after`; `has_more` describes that retained cut, not stream
termination. A canceled receive does not stop background capture. Output-policy
changes recheck full messages and bounded preceding context; binary bytes are never
redacted in place. The host counts authenticated reads and repeat deliveries.

A local `written` send proves no application acknowledgement. Inspect separate
received evidence before claiming an application effect; never replay an uncertain
send. Close returns sealed coverage. Reading/closing does not mark it assessed.
`work release --observations '[{"window_id":"wo-...","captured_through":2,
"disposition":"assessed","reason":"Compared the expected events",
"evidence_ids":["ev-..."]}]'` submits an explicit exact-cut assessment. Nonempty
assessed cuts must cite their final receive receipt. Use `unassessed` and explain
remaining uncertainty when appropriate. The observer has the same `--observations`
flag on `observer review complete`, and `observer snapshot --after-observation ID
--observation-limit 8` pages coverage. Final review cannot silently declare pending
observations complete.

Native browser applications use the same target WebSocket policy during `agent
browser`. Their sockets use the current browser invocation, work lease, actor and
configured material selection. Guest-side 101 follows validated, retained upstream
101. Origin, application cookies, inspected Set-Cookie and the selected subprotocol
are preserved; compression and extensions are disabled. Ordinary unbound HTTP
upgrades remain denied, and WS/WSS destinations cannot expand approved origins.

Native observations last at most 30 seconds, clamped to owner/pass deadlines.
The bridge has one outstanding message acknowledgement, finite local queues and
five-second write/acknowledgement bounds. More than 64 retained messages awaiting
browser delivery closes that observation with `delivery_backpressure`; complete
capture remains independently available. A withheld message closes delivery
instead of changing text or binary bytes. Guest transport acknowledgement proves
neither JavaScript event handling nor semantic assessment. Chromium application
buffers remain subject to the existing guest memory/runtime limits; CSR cannot
infer DOM consumption from a successful socket write.

Work release, browser closure, authority loss and campaign cutoff stop both hops.
There is no automatic reconnect. CSR aborts the native socket at its observation
boundary; a browser can report abnormal closure (1006), and should not interpret
it as the target's application-level close reason. Reports retain the captured,
guest-acknowledged and explicitly assessed prefixes separately, with stop reasons.
