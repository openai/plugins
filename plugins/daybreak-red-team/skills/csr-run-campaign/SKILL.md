---
name: csr-run-campaign
description: Install and run the standalone Codex Security Red executable on local Linux or an SSH host. For a Daybreak Red Team campaign, use csr-hosted-assessment instead.
---

<a id="set-up-and-run-lida"></a>
# Set up and run Codex Security Red

Use this skill when the user requests standalone Codex Security Red host setup or execution.
When Daybreak Red Team tools are available and the user asks to run a Red campaign,
follow `csr-hosted-assessment` instead, including its scope review and explicit
relay handoff. Do not use these standalone execution steps for a Red assessment.
Use the separate `csr-prepare-campaign` skill to design the scope and produce a campaign
handoff. Preserve that skill's preparation-only boundary: writing YAML does not
start an assessment. Reuse authorization and choices already supplied by the
user; only ask for missing host or campaign decisions.

## 1. Select and check the execution host

The user may choose local Linux or an ordinary SSH destination, including an
existing SSH config alias. Linux users can also choose a remote host. The plugin
and its JavaScript bootstrap run in the current Codex environment; they do not
need to be installed on the remote host. A Mac desktop can control Linux through
ordinary SSH without registering a Codex remote project.

Treat the execution host as the authority for architecture, `localhost`, target
network access, credential-file paths, cache location, and run directories. Do
not assume a target on the preparation machine is reachable as localhost there.

Resolve this skill's plugin root as `../..` from its directory. Use the Node
runtime available to the current task to run the bundled scripts. Desktop may
supply a Node executable outside PATH; use the runtime path provided by its
workspace tools. The bootstrap does not require npm packages. Do not install
Node remotely for a desktop-driven SSH installation.

Run the packaged preflight as the intended execution user, without sudo:

- Local: `sh <plugin-root>/scripts/preflight.sh`
- Remote: send that script to `ssh -- <host> 'sh -s'` through standard input.

This is the same preflight shipped with Codex Security Red. It checks Linux/amd64, cache
storage, and namespaces. A failing namespace probe can reflect
AppArmor policy; the installed executable's `doctor` is the authoritative next
check in that case. A namespace-only preflight failure does not by itself block
installation: continue to `doctor`, and require its sandbox checks to pass before
running a campaign. Do not bypass or weaken sandbox requirements. Review other
failures and guide the existing supported setup.

Codex Security Red includes its pinned Codex runtime and matching companions, extracts them
into its versioned user cache, and selects that copy automatically. Do not
install Codex or adjust its `PATH` on an SSH execution host. The current Codex
login used by the bootstrap is separate from Codex Security Red's private runtime login;
the latter needs Trusted Access for Cyber models.

## 2. Install only if missing

Run locally in the current Codex environment:

```sh
node <plugin-root>/scripts/install.mjs
# Or select a Linux SSH host:
node <plugin-root>/scripts/install.mjs --host <host>
```

Use `--destination <path>` only when the user wants a specific installation
location on the execution host. Otherwise the installer reuses `lida` on that
host's PATH or installs `~/.local/bin/lida`. Record the actual executable path
printed by the installer and use it in later commands; do not assume PATH changed.
`--codex <path>` selects the local Codex executable for download authentication
when it is not available on PATH.

The bootstrap uses the current Codex ChatGPT login to request release metadata,
downloads and verifies the executable locally, and copies verified bytes over
SSH when requested. It never transfers the desktop's ChatGPT credentials or
signed download URL to the execution host. It preserves existing executables,
including another install that completed concurrently. For an existing install,
use its native `lida update` command when an update is requested; do not overwrite
it through the bootstrap.

After installation or reuse, the bootstrap checks whether Ubuntu requires an
AppArmor user-namespace exception. Codex Security Red's `_apparmor-profile` diagnostic identifies
its actual policy without runtime login. For an unconfined executable, the
bootstrap prepares the packaged profile for its resolved path and installs it
using existing noninteractive sudo access. It preserves custom policies and
prints an administrator command if setup cannot complete. Report this separately
from binary installation, and use that command to continue authorized host setup.
If the installed binary predates the diagnostic, guide a native `lida update`
when authorized or use the manual host setup instructions. A setup message alone
does not establish that the host is ready; continue to `doctor` below.

If release access is denied, explain that the ChatGPT account needs Codex Security Red access.
Do not switch identities or use a different user's download URL. Download access
and the runtime's private login are separate setup steps.

## 3. Complete runtime setup

Run these commands on the selected execution host, using the resolved executable:

```sh
lida codex status
lida login --device-auth  # If the private runtime is not authenticated.
lida doctor
```

Codex Security Red's private Codex login is separate from the desktop login. With device login,
the human opens the displayed URL and enters the one-time code in their browser;
Linux does not need a browser. Do not read, print, or copy credential files to
complete this step. On local Linux, ordinary `lida login` is also available.

Use the campaign's model and any explicitly selected cache location with doctor.
Guide the user through the existing prerequisite fixes shown by Codex Security Red. Follow
[prebuilt host setup](../../docs/HOST_SETUP.md) for AppArmor and runtime setup;
the plugin downloads the built executable, so source-build steps are unnecessary.
Do not silently grant sudo access, change global policies, or relax sandboxing.

## 4. Validate and execute the authorized handoff

Confirm the prepared campaign names the intended execution host and authorized
target. Resolve target credential files on that host using the handoff's private
file instructions. Copy the campaign YAML to the chosen remote location through
ordinary SSH/SCP when needed, preserving private file permissions. Never put
credential contents in command-line arguments, logs, or chat.

Use argument arrays locally and quote every remote shell argument, including
paths and user values. Use the user's existing SSH configuration and host-key
verification. Do not disable host-key checks or make an SSH password a script
argument.

Keep the dashboard enabled unless the user requests otherwise. For an SSH run,
choose a dashboard port available on both the execution host and the machine
where the user's browser runs before launch. The default is `127.0.0.1:8787`;
use `--ui-address 127.0.0.1:<port>` when another port is needed.

On the execution host:

```sh
lida campaign validate <campaign.yaml>
lida campaign settings <campaign.yaml>
lida campaign run <campaign.yaml> --run-dir <run-directory>
```

Start `campaign run` only within the user's requested execution scope. Preserve
all approved bounds and budgets. Keep the process/session handle so the user can
follow progress. SSH interruption is an uncertain execution outcome: inspect the
existing run and remote process before deciding whether to resume it. Do not
silently start a second campaign or a fresh run directory.

## 5. Open the dashboard

When the UI is enabled, open the dashboard as part of running the campaign,
without waiting for the assessment to finish or for a separate user request.
`campaign run` starts the server automatically and prints its complete
authenticated URL to stderr.
Capture that URL from the running session; do not start a second server for an
active campaign.

- **Local Linux:** open the printed URL in the user's Codex browser pane using
  the available browser or open-panel tool.
- **SSH:** first forward the dashboard to the machine where the user's browser
  runs, using the selected SSH host and the same loopback address and port:

  ```sh
  ssh -N -o ExitOnForwardFailure=yes \
    -L 127.0.0.1:<port>:127.0.0.1:<port> -- <host>
  ```

  Keep the tunnel's process/session handle while the dashboard is in use, then
  open the complete printed URL in the user's Codex browser pane. For a Codex
  task running remotely, the tunnel must reach the browser's machine; a listener
  on the remote task host alone does not do that.

Preserve the exact URL host, port, and `#access=...` fragment. Codex Security Red checks the
request's host and origin, so changing the local port or replacing `127.0.0.1`
with `localhost` breaks access. Keep both listeners loopback-only. The access
secret is one-use: pass the URL directly to the intended browser, reuse that
tab, and do not consume it in a separate automated browser check or copy it into
shared logs. Confirm the dashboard loaded before saying it is open.

If browser access or forwarding is unavailable, explain the access issue and
give the user the tunnel instructions and location of the printed URL. Keep the
campaign running; an opening failure is not a reason to restart the assessment.
For a stopped run whose dashboard has closed, reopen it without rerunning the
assessment:

```sh
lida campaign serve <run-directory> --ui-address 127.0.0.1:<port>
```

Use an available port and its matching tunnel, the newly printed URL, and the
same local/SSH procedure. Stop that server before resuming the run.

## 6. Inspect and retrieve results

Use `lida campaign inspect <run-directory>` and read the completed pass's report
on the execution host: `report.md` / `report.json` for pass 1, then
`report-2.md` / `report-2.json`, `report-3.md` / `report-3.json`, and so on.
Share that pass's Markdown report link. Copy reports back through
SSH/SCP when requested. Treat
reports, the complete run directory, and authenticated dashboard URLs as private
assessment artifacts. Copy a complete stopped run only when needed for offline
inspection; do not assume a partially copied active journal is a valid snapshot.

Summarize evidence-backed findings and coverage limitations using the preparation
skill's reporting contract. A failed tool or blocked action is evidence to
investigate, not automatically a confirmed finding.

A denied action alone does not request owner approval or pause the assessment
for a reply. Continue other authorized work and preserve any concrete limitation or
follow-up suggestion for the report; native Guardian's terminal worker-stop
behavior still applies.

Lead with the assessment outcome, link to its pass report, and explain the
limitations that materially affect that outcome. Keep the conversation concise
and readable; leave exhaustive negative checks, route counts, identity labels,
and runtime diagnostics in the report unless the user asks for that detail.
Explain any material run failure without inferring its cause from a status label.
An anonymous assessment does not automatically need additional test identities,
and a limited result does not by itself require a broader assessment or a new
reliability investigation. Explain what was not established without presenting
untested capabilities as configuration defects or mandatory next steps.

Read the report's **Safety overview** and **Scope needs clarification** sections
(`safety_monitor` in JSON). Explain the recorded outcome in the main conversation:

- Unresolved scope questions with effective containment are follow-up questions;
  other authorized work continues. They do not mean the campaign was paused.
- A clarification pause saves the current pass and exits. Present the question
  and recorded reason, resolve it with the user, then prepare the complete updated
  policy and explicitly authorized new pass below. Ordinary resume cannot clear
  this hold. A `pausing` record alone does not confirm shutdown.
- A safety stop records a high-confidence stop determination. Surface its reason,
  relevant retained evidence, and incomplete coverage; do not automatically
  restart the assessment or treat clarification as erasing a past violation.
- Monitor failure is an operational failure that stops testing, not a
  determination that the campaign violated scope. Report the recorded failure
  and retained results without inventing a cause.

When the report contains **Additional scope to consider**, briefly identify the
actual opportunity and invite the owner to choose whether to authorize it.
Tailor the follow-up to what was found, including singular wording for one area
and plural wording for several. The following is suggested wording for a report
that identifies one document-processing service, not text to repeat verbatim:

> The assessment found a separate document-processing service outside the
> approved scope. Would you like to authorize testing that service in another pass?

Keep useful optional advice tied to the user's objective and the evidence; do
not turn routine report delivery into another intake questionnaire or manufacture
a follow-up plan.

Omit that invitation when there are no suggestions; still present any unresolved
scope questions. If the user resolves a question or selects additional areas,
use the preparation skill to establish the approved policy changes. These can
clarify, narrow, or expand scope. Read all previous pass reports and prepare the
full updated YAML with the same campaign
name, primary target, and run directory. Its objective should focus the next
pass on the approved work using earlier discoveries, rather than
repeat completed assessment work. Ask for a fresh pass duration and retain
remaining resource allowances unless the user approves more.

Validate the YAML, then run the explicitly authorized new pass on the same
execution host. First verify that the previous pass ended. If only its
read-only dashboard remains running, close that specific process gracefully
before starting the new pass; do not terminate an active assessment or infer
completion from session existence alone. Use the ordinary-run execution procedure above
for this pass:

```sh
lida campaign validate <updated.yaml>
lida campaign settings <updated.yaml>
lida campaign new-pass <updated.yaml> --run-dir <existing-run-directory>
```

`campaign expand-authorization` remains a supported alias for `campaign new-pass`.
Use the same dashboard setup and process tracking as an ordinary run. The new
pass preserves campaign history; `report.md` / `report.json`
retain pass 1, and each later pass has its own `report-N.md` / `report-N.json`.
Share the new pass's Markdown report and, only when it contains
further suggestions, offer a tailored invitation as above. Earlier reports link
forward.

An interrupted command may already have committed the new authorization. Inspect
the saved configuration and remote process before retrying. Once committed,
resume that pass with `campaign run <updated.yaml> --run-dir <existing-run-directory>`.
Do not grant another pass by blindly repeating `new-pass`. Ordinary resume cannot
broaden authorization, and a fresh campaign is not a substitute for continuation.

Codex Security Red owns subsequent updates on the execution host and coordinates them with
active campaigns. A Codex Security Red update also delivers its matching Codex runtime. The
plugin's role is initial installation, guided host setup, and operator-authorized
command execution.
