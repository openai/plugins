<a id="lida-alpha-desktop-plugin"></a>
<a id="codex-security-red-desktop-plugin"></a>
# Daybreak Red Team

**Approved access required.** Installing this plugin does not grant access to Daybreak Red Team.

Sign in to Codex with an API key from an approved project. In Plugins, install **Daybreak Red Team**, then start a new chat and ask Codex to check your project's access. For a hosted assessment, use the `csr-hosted-assessment` skill and only test targets you are authorized to assess.

The plugin helps you define scope, connect a target, monitor an assessment and review results. The standalone Linux workflow requires an eligible ChatGPT login and a separate runtime download.

## Dashboard viewer

The first live or saved dashboard downloads the viewer for your OS and CPU.
The plugin verifies its SHA-256 and reuses the verified copy in
`$CODEX_HOME/codex-security-red-viewers` (or `~/.cache/lida/viewer` when
`CODEX_HOME` is unset). You can reopen saved runs offline after that first
download. For an offline setup, set `LIDA_VIEWER_PATH` to the absolute path of
a trusted viewer before starting Codex.

## Standalone Linux setup

| Destination | Where the bootstrap runs | What the execution host needs |
| --- | --- | --- |
| Local Linux | Current Codex environment | Linux/amd64 and Codex Security Red runtime prerequisites; Node and signed-in Codex for the bootstrap |
| Linux over SSH | Desktop/current Codex environment | SSH, Linux/amd64, and Codex Security Red runtime prerequisites; no separate Codex, Node, or remote plugin |

Select the destination explicitly: Linux users can also choose a remote host.
Codex's remote-project feature is optional. The SSH path uses the normal SSH
configuration, identities, and host-key verification; the plugin does not manage
a separate SSH service or credential store.

Use `csr-prepare-campaign` for the portable scope/YAML handoff. Use
`csr-run-campaign` for installation, preflight, runtime login, validation,
execution, opening the live dashboard, and reading reports. For an SSH run, the
skill forwards the dashboard to the user's machine before opening it in Codex.
Preparation never starts an assessment.

Use `csr-support-bundle` to collect retained assessment, relay, plugin and desktop
diagnostics into a local support bundle, with optional observability evidence.
It preserves the original assessment archive separately and packages run
diagnostics with source coverage, omissions and a file inventory. Collection
does not restart or cancel an assessment and does not upload the bundle.
The local `red_package_support_bundle` tool takes a run directory and optional
relative file selection, excludes credential stores and scrubs text using the
run's private configured-value history alongside Ona-style rules. It strictly
decodes supported UTF-8 text and native base64 body/capture fields. Other file
types retain their bytes; known configured material in a binary stops packaging.

## First installation on Linux

The MCP launcher uses Codex's bundled Node from `CODEX_MCP_NODE_PATH` when
provided by the host, and otherwise uses `node` on PATH. No application install
path is hardcoded. A host-selected runtime that cannot start fails without
silently switching runtimes.

For a corporate proxy, set `HTTPS_PROXY` (for example, `http://proxy.example:80`)
and any `NO_PROXY` exceptions in the environment that starts Codex. Use a Node
runtime with built-in fetch proxy support, such as Node 24.5 or newer. The MCP
launchers enable `NODE_USE_ENV_PROXY=1` when `HTTPS_PROXY` or `HTTP_PROXY` is set,
respect an explicit override, and keep local dashboard traffic on loopback.
For an enterprise CA, set `NODE_EXTRA_CA_CERTS` to the trusted PEM file before launch.

On the relay host, set `HTTPS_PROXY` and `NO_PROXY` separately.
The relay uses HTTP CONNECT for the hosted WSS listener. These environment
variables leave target connections direct unless the campaign separately
opts into a Fleet target proxy. On Linux, use `SSL_CERT_FILE` for a custom CA bundle.
Keep proxy credentials out of the handoff bundle and support logs.

Use the Node executable supplied by desktop or installed in the current Codex
environment:

```sh
node scripts/install.mjs --help
node scripts/install.mjs
node scripts/install.mjs --host my-linux-host
node scripts/install.mjs --host my-linux-host --destination /home/me/bin/lida
```

The default is an existing `lida` on the execution host's PATH, or
`~/.local/bin/lida`. The installer prints the selected path. It does not change
shell profiles or PATH. Relative custom destinations are resolved in the
execution host's working directory (normally the SSH user's home).

Download authorization uses the current Codex ChatGPT login through a local,
plugins-disabled Codex app-server. `--codex PATH` selects its executable; otherwise
the plugin uses the desktop-selected `CODEX_APP_RUNTIME_CLI_PATH`, then
`CODEX_CLI_PATH`, `CODEX_BIN`, or `codex` on PATH. The release
endpoint checks Codex Security Red access and returns a short-lived Azure URL plus SHA-256
checksum. The bootstrap streams and
verifies the download, then installs it locally or streams verified bytes through
SSH. Only the release service receives the ChatGPT bearer/account headers; no
credentials or signed URLs are copied to the host or printed.

Release checks have one 60-second deadline, including retrieval and refresh of
existing Codex authentication. Downloads stop after five minutes of network
inactivity, with no total download deadline; local writes and verification do
not consume that idle budget.

The alpha verifies checksums supplied by the authenticated release service.
Artifact-signature publication and verification remain a coordinated signing
follow-up. Checksums do not constitute a publisher signature.

First install is atomic and will not replace an existing destination, including
one created concurrently. The temporary executable is removed after use. The
installed native `lida update` owns later replacements and coordination with
active campaigns; the bootstrap does not implement an independent update path.

After installing or reusing a binary, the bootstrap checks whether the execution
host needs an AppArmor user-namespace exception. It uses Codex Security Red's small
`_apparmor-profile` diagnostic to preserve existing custom policies and configures
the packaged profile for an unconfined executable's exact resolved path using
existing sudo access. If administrator action is needed, it prints the command
to complete setup. Older binaries need an update containing the diagnostic or
manual administrator setup. This is separate from download success.

The separate Codex Security Red runtime login lives on the execution host. Run `lida codex
status`, `lida login --device-auth` if needed, and `lida doctor` before execution.
The human can complete device login in their desktop browser. Installing the
binary includes Codex Security Red's pinned Codex runtime and matching companions; it does not
grant runtime model access. Codex Security Red extracts and selects its bundled runtime
automatically, so an SSH execution host does not need its own Codex installation.
See [prebuilt host setup](docs/HOST_SETUP.md) if `doctor` reports an AppArmor
restriction. The plugin includes the existing Codex Security Red profile template; no source
checkout or build is needed.

The plugin and Codex Security Red have separate releases. Updating Codex Security Red also updates its
bundled Codex runtime; the plugin does not update the desktop's Codex.

<a id="codex-red-assessment-first-cut"></a>
## Hosted assessments

Use `csr-hosted-assessment` for authorized hosted assessments. The service checks access on each request.

For native hosted assessments, an enrolled Platform project can use the
stored Codex login. Sign in with `codex login --with-api-key` or the app’s API-key option.
Red does not read `CODEX_API_KEY` overrides for `codex exec`. Verify the stored
login and destination project before uploading source. The project and its organization must have the required cyber access tier. The key needs read and write access to Responses and Files.
Red shares assessments with other authorized keys in that project
and bills hosted model calls to the project. Key rotation requires a fresh
online read to open a saved view. Reopen the same assessment by ID.

The plugin sends the key only to the selected environment's
`/backend-api/codex-red/project` endpoints. Project relay downloads come from
the assessment itself and must match its SHA-256. A credential never goes in
a relay bundle. Fleet and private runtime overrides require ChatGPT operator
access. Use the native hosted runtime in API-key mode.
The plugin registers a local MCP server with these tools:

| Tool | Operation |
| --- | --- |
| `red_package_support_bundle` | Package a run or selected run-relative files, excluding credential stores and scrubbing text with private configured-value history and Ona-style rules. Optional summary becomes `SUPPORT.md`; the bundle includes a plain file inventory. |
| `red_campaign_config` | Call with `{}` to return the current account/environment campaign configuration JSON unchanged before preparing YAML; no cached policy. |
| `red_create_assessment` | Create an approved draft; supply `previous_assessment_id` to start a genuine follow-up pass with retained context and updated approved YAML. |
| `red_update_campaign` | Edit a draft or extend a settled pass's approved total duration using its current revision and complete YAML; preserves existing inputs and starts no execution. |
| `red_list_files` | Read declared input paths, sizes, SHA-256 digests, and ready states without exposing upload capabilities. |
| `red_upload_file` | Require `upload_approved: true` after explicit transfer approval, verify and upload the input, recover interrupted uploads through a fresh server grant, then confirm Red reports it ready. |
| `red_start_assessment` | Start a draft or explicitly restart a settled stopped assessment using its latest revision, current approved campaign SHA-256, and verified source input. |
| `red_assessment_status` | Read phase, fixed failure metadata, the Fleet campaign link or bound native outcome, and current revision/campaign digest for reconciliation. |
| `red_list_assessments` | Discover the signed-in owner's Fleet campaigns and Daybreak links in the selected workspace. |
| `red_list_findings` | List a Fleet campaign's current finding IDs, versions, titles and severities when available. |
| `red_get_finding` | Read an exact Fleet finding version with report sections, a suggested patch, citations and paginated reviews. |
| `red_cancel_assessment` | Request cancellation of an assessment when the user asks to stop it. |
| `red_download_result` | For native runs, save a verified full result (.tar.gz) or select `artifact: "findings"` for the latest retained report (.zip), even during a run. Both require a new owner-private path. |
| `red_open_assessment` | Open a running native assessment in the bundled live dashboard by assessment ID. |
| `red_open_result` | Download, verify, extract, and launch the local saved-run dashboard for a native assessment. |
| `red_open_saved_run` | Open an existing complete private run locally. Nightly requires sign-in to download an uncached viewer. |
| `red_viewer_summary` | Read bounded progress, coverage and follow-up context, including pending validation, scope questions, blockers and remaining budgets, without displaying another App. |
| `red_read_follow_up_context` | Read bounded scope, work or board details from an owned viewer to understand an unresolved question or handoff. |
| `red_close_viewer` | Close a session-owned live connection or saved viewer without cancelling the assessment; optionally remove its managed extracted copy while retaining the archive. |
| `red_prepare_relay` | Save a short-lived relay session in an owner-private local file. |
| `red_bundle_relay` | Prepare a private, digest-checked relay handoff and return a local command, a portable container/VM bundle, or secret-free `scp`/`ssh` commands. |

New hosted campaigns require full reviewed application source. Before upload,
disclose that the snapshot will be transferred to OpenAI's hosted CSR service,
identifying repository/revision/local changes, relevant nonsecret contents,
exclusions, and destination/account/environment. Obtain affirmative acknowledgment,
optionally bundled with run approval; generic scan or local-read permission is
insufficient. Reuse only explicit acknowledgment matching that snapshot and
destination. A decline stops the upload and hosted scan without a silent switch
to another execution mode. The required `upload_approved` tool argument asserts
that approval was obtained; it does not independently verify the conversation.
Preparation derives roles, seed paths, and bounded settings (normally 4 or 8
workers) from the source
and agreed scope. `red_start_assessment` requires the reviewed `source_file`
(path, `size_bytes`, `sha256`) and verifies it against the current service manifest,
with every declared input ready and the same revision, before sending start. The
source review establishes completeness and the YAML source reference; this tool
check establishes upload identity/readiness. Standalone campaigns retain optional
source support. Provisioning precedes relay-session creation; relay admission and
application reachability must be observed before declaring hosted readiness.

Assessment operations after create accept `assessment_id`; relay handoff uses
verified file paths. Local viewer tools use `run_path` or
`viewer_id`. The user reviews and approves the scope before draft creation.
Creation is draft-only; list the declared inputs and upload each missing file; start
returns dispatch, not completion. Cancellation returns a request flag, not a
terminal result. If a mutation's outcome is uncertain, reconcile the same
assessment before further action. Writes are never retried automatically.
After start, keep the workflow active until status returns `terminal: true`.
Provisioning, relay wait, running, export, and finalization are progress states. If Codex
launches the relay, it observes both the attached process and assessment status;
relay admission alone does not complete the task. When the operator must act,
ask for that action and resume the same assessment from status after their reply.
Status also projects `relay_required`. A stopped relay while that flag is true
pauses target-side progress. The relay process retries admission and control
failures by default with bounded backoff within its current session; keep it
running across those rotations. An authenticated close 4001 (`native_terminal_close`) ends relay recovery for that execution, including while an older service still reports `running`. Continue monitoring through export. The hosted relay remembers the close in the relay user's private cache or private temporary directory on that machine. A newly authorized execution has a distinct identity. If the process exits unexpectedly while the relay is still required, retrieve the current
unexpired capability into a new private handoff and reconnect the same
assessment. This does not renew or extend the capability: its service-owned
expiry remains fixed at the assessment execution deadline.
Assessment phases are linear within an execution, so relay recovery does not
move the public phase back to `waiting_for_relay`. Verify successful relay
admission and renewed target traffic instead, then keep observing relay liveness
and assessment status. If the relay exits again while it is still required,
repeat recovery for the same assessment. Do not infer continuing server-side
work from a phase value, process launch, operator confirmation, clean relay exit,
rejected admission, or `connection_failed`.
`relay_required` is a requirement rather than proof of relay liveness; `running`
does not establish that an operator-owned process remains connected. Paused investigation preserves its remaining active-time allowance. Recover relay
loss promptly because the relay capability has a fixed service-owned expiry and
recovery may consume another cumulative worker launch.

An authorized restart uses `red_start_assessment` on the same settled completed,
failed or cancelled assessment. Read status and its input manifest first, verify
the current accepted approved digest and original source, and use the current revision. Red checks
cleanup and checkpoint availability before accepting it. The checkpoint restores
existing context with the original scope, instructions, spent budgets and remaining
active-time allowance. A repeated start alone does not extend that allowance or
create a native pass. The header shows the native pass number; checkpoint restarts leave it
unchanged. Checkpoints are best effort, so recent effects may exceed saved state.
Changes to scope, instructions, actors, credentials or fixtures use the
child-assessment workflow below with matching authorization. An uncertain start
must be reconciled before any retry. Each accepted restart needs a fresh relay
session. The plugin refreshes the existing dashboard tab, and waits for terminal
status before handing off to an archive because the previous result can remain
downloadable during the new execution. If a restart fails to export, the retained
archive can still be from its predecessor; the header uses current API status.
Archive lifecycle reads never enable cancellation. A dashboard refresh failure
does not undo a confirmed start or authorize sending it again.

A rejected start retains `error: conflict` and can include an allowlisted,
static `message` describing the action needed before another start. Detailed
admission reasons remain in service logs; private backend state and arbitrary
messages are not exposed. Older or unrecognized responses remain a generic
conflict. Read the same assessment and follow its guidance before deciding on
another authorized action; a 409 alone does not establish that the assessment
is permanently unrestartable. Contact support with the assessment ID when the
message requests it.

Use `red_update_campaign` before the first start for approved draft corrections,
or after a pass settles to extend its approved total `max_duration`. Read status
and any retained follow-up context, explain what useful work remains, and propose the exact
new total and additional allowance. Reuse matching approval already given; an
explicit instruction to add ten minutes and continue covers both the edit and
restart. Obtain the missing approval for newly proposed scope, time, load or
effects. An exhausted clock or failed status alone does not justify another run.
For ordinary native checkpoint resume, change only `max_duration`; preserve all
other definitions, including omitted fields, target scope, actors, credentials,
model settings, request/work-item/worker-launch limits and request rate. Time and
other consumption remain cumulative: after one hour spent, a ninety-minute total
leaves thirty minutes. New scope, credentials or objectives need a genuine new
pass rather than an ordinary restart. Declared files and source selection cannot
change in place.

The update supplies the current `expected_revision` and complete approved YAML.
The backend accepts draft or settled terminal states, rejects active work and
competing stale revisions, and preserves the phase, prior result, failure and
checkpoint. Editing starts nothing; the previous failure can remain visible.
Save the accepted revision and exact YAML digest, verify status and all existing
inputs, then call the separate start tool with the current approved digest. After
an uncertain update, compare status with the saved edited YAML before another
mutation; do not overwrite a concurrent change or blindly replay with a new
revision. Keep the original create key/YAML for idempotent create reconciliation
and each accepted edit separately. No automatic extension/restart loop is implied.

After a pass stops, the agent reads status and the viewer summary, explains
what finished and what remains, and checks scope questions, prerequisites,
unknown outcomes, later resolutions and remaining budgets. If another pass would
help, it proposes the concrete reason and missing decision. For example, it asks
whether an exact subdomain and the proposed actions are authorized before adding
that origin. A question, recommendation or blocked-work note never grants scope.
A disabled monitor is not proof that scope is settled, and historical interrupted
work can already be resolved by later evidence.

The summary's `followUpContext.validation` reports current pending validation
and a bounded finding sample from the same authenticated projection for live
assessments and verified downloaded results. The agent uses it after settlement
to suggest a focused pass that validates retained finding IDs, with a concrete
duration, request allowance and required prerequisites. It distinguishes pending
review from source-confirmed findings that still need target verification;
reviewed leads, rejections and duplicates are not unreviewed findings. Running
passes wait for settlement, unknown effects require reconciliation, and missing
or truncated detail remains explicit. If a live summary is unavailable, use
the ordinary verified archive handoff in the same viewer and read it again.

The suggestion is agent guidance on a lifecycle or summary read, not a
background notification or automatic run. The agent obtains any missing scope,
time, load and execution approval before creating or starting a follow-up. It
does not add dashboard mutations or change the native validation coordinator.

For an approved follow-up, call `red_create_assessment` with a new saved key,
complete approved child YAML and `previous_assessment_id`. The child is a
separate assessment; the original assessment and retained result stay unchanged.
Preserve
`campaign.name` and the primary target; make cumulative request/worker/work-item
ceilings cover retained usage plus approved new work. The new duration applies to
the new native pass. Upload and verify the child's inputs, start it normally and
open its own dashboard once. The backend verifies the owned settled predecessor,
restores its retained result and invokes native `campaign new-pass`, preserving
prior evidence and spent counters. The resulting native Pass 2 appears before
the date. A 409 can be predecessor readiness or idempotency conflict: reconcile
the original key, exact YAML and predecessor; never silently drop that ID or
create an unrelated scan. The agent asks before newly proposed scope or budget
and avoids automatic chains of follow-up passes.

Relay downloads use `<CODEX_HOME>/codex-security-red-relays` when `CODEX_HOME`
is selected; standalone calls without it retain `~/.cache/lida/relay`.
Separate Codex homes therefore keep their relay downloads separate.

Use `red_bundle_relay` with the explicit approved `target_url` (for example
`http://127.0.0.1:8080` or `https://approved.example`), assessment ID, campaign
SHA-256, and private session from `red_prepare_relay`. Use a new or empty
owner-private bundle directory; existing files are never
overwritten. The tool creates the directory when absent. Literal-loopback targets
use `--target IP:port`. Remote targets omit `--target` so authenticated CSR
supplies the approved origin, which the relay fixes for its lifetime while
retaining its destination-address policy. During hosted preflight, resolve the
approved hostname from the relay's execution environment. If it has private DNS
answers, pass the operator-approved destination prefixes as `target_cidrs`. The
launcher passes these prefixes as repeated `--target-cidr` flags. An explicit
list must cover every DNS answer for every approved remote origin. Omit the list
for the default public-only policy or for literal loopback. No campaign file is
read or copied to the relay. For a local relay on Linux (x64 or ARM64),
macOS (ARM64) or [Windows (x64 or ARM64)](#running-the-relay-on-windows),
omit the platform and remote host arguments and run the returned `runCommand`.
For a Linux or macOS destination, provide `bundle_platform` alone for a portable
bundle and its in-bundle command, or `remote_host` and `remote_platform` for
`scp` and `ssh` commands.

For an approved proxy campaign (native v5 or Fleet), pass `target_proxy: true` to
`red_bundle_relay`. Use one remote DNS origin without additional hosts or
callbacks. The relay checks its own DNS answers against the destination policy.
The trusted proxy can resolve the hostname differently, read or modify traffic
and choose the upstream address. Enforce upstream restrictions at the proxy.

Run the returned command as written. `--prompt-target-proxy` asks for the
listener URL on each launch, including over SSH. For Burp's default listener,
enter `http://127.0.0.1:8080` even for HTTPS targets. For an HTTPS listener,
enter an absolute CA path when prompted or press Enter to use system trust.
For noninteractive launches, replace `--prompt-target-proxy` with explicit
flags on the relay host. For example, inside the private bundle directory, run

```sh
sh ./launch.sh --target-proxy http://127.0.0.1:8080
```

Use a literal loopback IP and explicit port. For HTTPS listeners only,
`--target-proxy-ca /absolute/path.pem` sets the CA for the connection to the
proxy. For HTTPS interception, bind the public signing CA to the approved
origin with v5 `campaign.target_tls` or, on services supporting v6 target
CAs, `capabilities.http.target_tls`. Declare the upload in `campaign.files`
or v6 `materials.files` respectively. The plugin checks that each bound file
contains exactly one currently valid public PEM CA certificate (16 KiB maximum)
before uploading it. Never copy the signing key. Put any
connector path last. For SSH, supply the flags inside the remote command.
Native v5 requires a runtime with `native_target_proxy_v1`. Direct HTTPS with
a private CA and v6 proxy campaigns require Fleet. Missing proxy settings or
relay support stop the launch before target traffic.

The launcher requires the selected native OS and architecture. It
exits before starting the relay when the bundle does not match its environment,
and refuses Linux/amd64 CPU translation on an ARM host; prepare a Linux/arm64
bundle for an ARM container or VM. Give the applicable wrapper or exact
commands to the user for an operator-run relay, or execute them when Codex is
authorized to install and launch in that environment. An operator relay
handoff response must include the exact returned command in a code block, where
to run it inside the approved customer network, the session expiry, and a
request to confirm when the relay starts; a bundle path alone is incomplete.
If the customer requires a container, VM, or network wrapper, use its supplied
invocation instead of bypassing that boundary. “I will run the relay” assigns
execution to the customer; it does not remove the obligation to provide an
exact provisioning command. When an approved application-workspace path is
available, read its documented relay launcher or wrapper and compose the exact
command with the returned bundle directory. If wrapper syntax is unavailable,
show the direct command that must execute inside the customer environment plus
a concrete wrapper template, and request only the missing invocation. Never
invent a remote host or silently fall back to execution outside the required
application network. The
launcher verifies the bundled native relay, fixes the explicit target for the
relay lifetime, carries the listener only inside the private bundle, and removes
the short-lived session after exit. The plugin binds the public assessment ID and campaign
digest in its own private handoff envelope. Red's private relay session is
opaque to the plugin: its identifier, capability fields, and future extensions
are neither derived nor interpreted, and the complete session is passed
unchanged to the relay. The plugin first looks for a cached relay matching the
platform and SHA-256 from Red. On a cache miss, it uses the release URL from
the session, preserving its path and query. With ChatGPT sign-in, that URL
can serve a newer release. The plugin verifies and caches the executable using
the SHA-256 from the authenticated release response. With a project key, Red
serves the exact relay selected at start and the plugin verifies the session SHA-256.
If Red omits the release selection, installation stops before contacting the
release service. To use a different compatible
relay, explicitly supply its local executable path when bundling or reconnecting.
Use a client that can show the approval prompt. Codex displays the path and SHA-256,
then bundles those exact bytes only if you approve.
The generic Codex Security Red installer
retains its separate formally published release endpoint.

### Chat outputs

In Codex, **Outputs** lists the secret-free YAML when you prepare or revise a
campaign unless you request inline-only delivery.
When you start a Fleet campaign, its Daybreak dashboard appears
once Red confirms Fleet. Each campaign has its own link, even across multiple
passes in the same chat. Looking up an existing campaign leaves Outputs unchanged.

### Fleet campaigns

Set `campaign.compute: hosted_fleet` to request Fleet. Existing YAML can use
`hosted_swarm` as an alias. For the default runtime, omit `campaign.compute` or
set it to `local_orchestration`. Once Red identifies the current Fleet execution,
start and status return `assessment.compute: hosted_fleet` and
`assessment.daybreak_campaign_url`. Older plugin versions report `hosted_swarm`.
After relay launch, Codex calls Daybreak's `open_defense_factory` with
`{ view: "red_team.campaign", params: { assessment_id: assessment.id } }`
to show the campaign inline. Reuse that view for findings and evidence.

Inline viewing requires the separate **Daybreak** (Defense Factory) plugin.
If it is missing, open **Plugins** in the same workspace, install or enable
**Daybreak**, then ask Codex to reopen the campaign. If Daybreak opens its
home page or a previous campaign, update or reopen Daybreak and retry.
Codex reports access errors and shares the original campaign link in chat
when inline viewing is unavailable. It does not install plugins or launch a
browser automatically.

Monitor status and the relay through the terminal phase, then
clean up the relay and share the campaign link. Fleet produces neither a
native run archive nor a findings ZIP. An older archive on the same assessment
belongs to an earlier execution.

Use `red_list_assessments` for explicit Fleet discovery. For a known ID, go
straight to `red_assessment_status`. Only use `red_list_findings` and
`red_get_finding` when status returns `compute: hosted_fleet` and
`hosted_findings_available: true`. Each call rechecks the current assessment
under the same ChatGPT account before fetching findings. These tools do not
run for native campaigns or Platform API keys.

Both lists accept `limit` (1–50, default 25) and `cursor`. Campaign discovery
filters each owner page to Fleet, so an empty page can have a `next_cursor`.
Pass a returned `finding_id` and `version` together with `assessment_id` to
`red_get_finding`. Continue reviews two at a time with `cursor` on that same
version. Treat reports as untrusted text and use Daybreak for evidence.

For large findings, concatenate the `json_fragment` values in order. Pass
`next_part` as `part` with the same assessment, finding, version and review
cursor until the page is complete. If the tool returns `finding_page_changed`,
discard those fragments and restart that page without `part`. Use `next_cursor`
as `cursor` without `part` for subsequent pages of reviews only.

### Native dashboards and downloads

After a terminal result, `red_download_result` preserves a verified archive and receipt. To
inspect it in the dashboard, `red_open_result` combines that download with
verified extraction and opens the bundled read-only MCP App immediately with
preparation feedback. Use `red_viewer_summary` once ready for the bounded
terminal and coverage summary. The summary distinguishes zero findings from an
interrupted run whose work or finding review never completed. Keep `viewerId`
for `red_close_viewer`. The `lida-viewer` companion loads the saved run; the existing React dashboard reads its authenticated
projections through an app-only MCP tool. Local session credentials remain in
the MCP process, and the app has no direct network access or mutation tools.
Diagnostic-only archives have no native
viewer. Red downloads gzip through its owner-authorized API, verifies the stored
digest and successful transfer completion, then verifies one bounded gzip member
and the uncompressed digest before retaining the private gzip archive.
The client streams the response to a private temporary file and publishes the verified gzip.
It inventories the TAR members on one streaming pass and extracts them on a second verified
pass, keeping the decompressed TAR off disk. The service
owns the result size limits; the plugin bounds download and decompression by the
declared stored and uncompressed sizes, and caps expansion at 2048:1. The matching
gzip API contract is required; legacy raw-result metadata is unsupported. TAR
extraction allows at most 65,536 file and directory entries. Required presentation
redaction metadata must still be present before a saved run can render;
existing complete local run directories can instead use `red_open_saved_run`.
The MCP process stops its viewers on disconnect. While connected, it also stops
helpers that have gone five minutes without a dashboard request and have no
request in progress. Open dashboards already make the requests that keep a
helper alive. A later request can reopen an idle helper without changing the
assessment or deleting its saved results. Assessment viewer bindings
under `$CODEX_HOME/lida-viewers` (default `~/.codex/lida-viewers`) survive; they
contain assessment/run IDs and a backend/account/user binding hash, never
credentials, access URLs, PIDs, or evidence. A restored tab's ordinary reads
and watches authenticate again and recreate one shared viewer process on
demand. Concurrent requests share startup; live/result opens reuse its stable
viewer ID. Explicit close removes the binding. Local saved-run viewers remain
process-local. A host-restored MCP App must retain its original tool result
and reconnect its bridge; the plugin cannot itself restore or deduplicate
host tabs. Verified archives and extracted files are reused from
`$CODEX_HOME/codex-security-red-results/<backend-account-user-hash>/<assessment-id>/<gzip-sha256>/`
(default base `~/.codex`). Entries contain `result.tar.gz`, `receipt.json`, `run/`,
and an extraction-version marker. Both initial opens and live handoff use this
cache; shutdown and explicit viewer close retain it, including when
`remove_extracted_copy` is requested. The cache does not expire automatically.
Initial opens and process restoration keep the existing authenticated source
and cache-metadata lookup. Once open, reads, watches, readiness and close do not
make additional identity or authorization probes. Transport failures retain
loaded results; explicit denial responses and redaction still invalidate them.
After archive handoff, result-availability polling stops.
An initial open returns the durable assessment/viewer identity before a run ID
exists. Open after launching the relay or after the operator confirms startup,
unless they explicitly request earlier inspection. The full-screen App blocks
until a verified snapshot is ready. It shows provisioning, relay wait, live-data
startup, connecting, cache lookup, downloading, verification,
extraction and opening states through `red_prepare_dashboard`, then displays
the verified dashboard. Failed preparation offers retry; diagnostic-only results
remain retained without claiming a dashboard. Restored tabs use the same flow.
For a running assessment, `red_open_assessment` opens the same bundled dashboard
without downloading an archive. It launches the same `lida-viewer` companion
with the assessment ID, selected backend and endpoint flags supplied by the
plugin's backend adapter. The companion obtains credentials
through the selected Codex executable and proxies a read-only `lida.rpc.v1`
WebSocket to Red. Its RPC source interface selects either the in-process saved
reader or the remote proxy; both serve the existing authenticated loopback API. Reads reuse that connection; bounded app-only update watches wake
on native events. The frontend receives a viewer ID, run ID and projections,
never Red credentials or an upstream URL. Ordinary updates refresh in place;
redaction and loss of the authenticated source clear presentation. Temporary
disconnects reconnect with fresh credentials and a run-bound cursor; policy
revocation requires reopening. Closing the viewer stops its companion and sockets.

The standalone CLI also serves the existing browser dashboard directly over the
same local endpoint. Embedded MCP Apps continue to use the app-only transport;
no cross-origin browser access or broader CSP is needed for that path.

For a live or exported assessment, the launcher supplies `-assessment ID`,
`-backend shared-staging` or `-backend production`, and `-red-api-base-url`
for the selected gateway's HTTPS mount. The backend adapter in
`scripts/red-backend.mjs` selects this destination for both MCP and native
viewer requests. Direct CLI operators supply the corresponding endpoint
explicitly. The viewer validates the HTTPS destination and refuses redirects.

Adding `RUN_DIR` opens an extracted export without authenticating or opening a
live connection. `red_open_result` retains the assessment identity when it
launches an exported-run viewer. Plain `lida-viewer RUN_DIR` serves a standalone
local run.

Initial live viewing requires Red's live API and a compatible worker/Codex Security Red
artifact. The existing tab waits through export and switches to the verified
archive. Use `red_assessment_status` for agent lifecycle checks; do not reopen
the dashboard to poll it. App-only reads and watches lazily restore a missing
process. Responses carry a process generation: changing generation resets
revision cursors and invalidates old presentation, while late replies from a
retired generation are discarded. Authorization failures remain fail-closed.

An approved follow-up pass gets a new assessment ID. After its start and relay
launch, call `red_open_assessment` with that new ID even if its predecessor is
already displayed. Keep one preview per assessment ID and retain each returned
viewer ID for that pass. Earlier tabs and verified archives remain available
for comparing findings and coverage; opening a child does not repoint or close
its predecessor. A checkpoint restart keeps the same assessment ID and tab.
The plugin provides separate stable viewer identities; the host owns tab display
and restoration.

Embedded dashboards opened with `red_open_assessment` offer **Cancel**
when Red reports the assessment is running. Confirmation requests asynchronous
cancellation through the authenticated host; **Cancellation requested** remains
pending until Red reports a terminal phase, including during Live-source gaps.
Saved runs remain read-only; native local **Stop** keeps its emergency semantics.

The MCP process uses the host-supplied Codex executable to refresh the current
session on each call. The selected backend verifies account access and
assessment ownership. The backend adapter fixes the HTTPS destinations, and
the host verifies TLS and refuses redirects. Credentials stay in process memory,
outside tool results and process arguments. Failures identify session
acquisition or the Red API. HTTP failures include their status. A Red 404 is not proof of access to a real assessment.

The packaged server requires Node 20+ on PATH and includes its dependencies.
Its bounded native HTTPS transport has been probed on macOS/arm64 and
Linux/amd64. Start a new Codex thread after updating the plugin to load its
MCP tools.

## Windows saved-run viewing

The viewer supports native x64 and ARM64 Windows executables. WSL is
not required. Install Node.js 20+ on PATH. Windows PowerShell must be available
under `%SystemRoot%` and permit the bundled `windows-file-access.ps1` script.
The launcher does not change the machine's execution policy.

Keep saved runs on a local fixed drive in a directory owned by your account.
The reader checks Windows ACLs, rejects junctions/reparse points inside the run,
and takes a shared journal lock. Other principals may not access the run;
SYSTEM and local administrators remain trusted host administrators. Downloads
use a new private directory with inheritable permissions for your account.
The Windows companion supports read-only saved and live viewing; assessment execution remains Linux-only.

## Running the relay on Windows

On Windows x64 or ARM64, call `red_bundle_relay` without `bundle_platform`,
`remote_host` or `remote_platform` to run on this machine. Run the returned
`runCommand` in PowerShell. The private bundle's `launch.ps1` checks the
digest of `lida-relay.exe` before starting it and removes the bundled
`session.json` on exit. Keep the terminal open while the relay runs.

Use a local fixed drive and account-owned private directories for the session
and bundle parent. The relay cache must also have protected ancestry.
Validation rejects shared access, unsafe ancestry, junctions, mapped drives
and alternate data streams. SYSTEM and local Administrators retain their
trusted-host role. Windows PowerShell must permit `windows-file-access.ps1`
and the generated launcher. The plugin leaves ACLs and execution policy
unchanged.

For an approved proxy campaign, the returned command prompts for the proxy
on this machine. To specify the listener directly, run this command in the
private bundle directory in PowerShell.

```powershell
& '.\launch.ps1' --target-proxy http://127.0.0.1:8080
```

For an HTTPS listener, append `--target-proxy-ca 'C:\private\proxy-ca.pem'`
if a custom CA is needed. Place an optional absolute connector path last.

### Transferring a relay from Windows to Linux or macOS

Select `bundle_platform` for a portable bundle or `remote_host` and
`remote_platform` for SSH. Both produce `handoff.tar`, returned as
`bundleArchivePath`, with Unix modes for the private session and executable
relay. Keep the archive private because it contains the short-lived session
capability. For SSH,
run the returned `copyCommand` and then `runCommand` in Windows PowerShell.
The copy command creates a new private remote directory before transferring
any capability and stops if that directory already exists. The run command
extracts the archive, removes it and starts the existing platform-checking
launcher. The destination needs `sh` and `tar`.

For a portable bundle, transfer `bundleArchivePath` into a private directory
inside the approved Linux/macOS environment, then run `bundleRunCommand`
there with `handoff.tar` in the working directory. It creates a fresh private
extraction directory, preserves Unix modes and removes the archive before
launching. Do not unpack the archive on Windows or recursively copy loose
Windows files as a substitute: Windows modes cannot express the Unix owner-only
session-file permissions. The original private session file remains subject
to its existing lifecycle and expiry.

## Source archive packaging

All source archives place application files under `code/`, mounted read-only at
`/source/code`. Use `scripts/package-resources.mjs` with a source-only manifest;
see [source archive packaging](docs/SOURCE_AVAILABILITY.md#source-archive-packaging).
The source requirement and existing upload/readiness flow remain unchanged.


## Additional prepared context

Append selected documents and attachments to a reviewed application source export
with `scripts/package-resources.mjs`; see [the package guide](skills/csr-prepare-campaign/references/prepared-context.md).
All source archives place application files under `code/`. Optional context and
its `INDEX.md` live under `context/`. The helper supports source-only manifests
and preserves original bytes and relative links. Existing source requirements are unchanged: hosted preparation still
requires full application source. Resource packages always include source; source
is still optional for existing standalone campaigns without a resource package.
