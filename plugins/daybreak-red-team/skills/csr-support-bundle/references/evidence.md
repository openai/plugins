# Evidence collection guide

Use the installation/revision actually involved in the incident. Paths below
describe current CSR defaults; inspect schema/format before reading, and record
drift. A checkout or cache directory does not establish what a process loaded.

## Relay host

Find the existing bundle from this assessment's returned relay handoff, recorded
command or process-identity log. Do not search all session files or dump command
environments. The relay writes beside its private session file:

```text
<bundle>/logs/relay.log
<bundle>/logs/relay.log.1
<bundle>/logs/relay.log.2
<bundle>/logs/relay.log.3
```

Current rotation retains four files of at most 1 MiB each. The `Relay process
identity` record includes `binary_version`, `binary_sha256`, PID, `log_path` and
`session_expires_at`. Later records identify the assessment, listener host,
target policy, admission/reconnect events and stop reasons. Collect the available
rotations covering the incident; record missing older intervals and a snapshot
cutoff. Preserve timestamps/ordering and useful failure classifications after
reviewing arbitrary free text and scrubbing host/user paths. A log from another
handoff or relay binary is not evidence for this process.

Logs survive relay exit; capability-bearing session files may already have been
removed. Never collect `session.json`, launcher scripts containing capabilities,
connector settings, credential files or the entire handoff. If already present,
a release receipt states transports closed, not assessment success. Do not create
a new session, launch another relay or stop the existing one for collection.

Remote evidence must come from the actual relay host (possibly inside a
container/VM), through existing authorized access or operator-provided excerpts.
A local plugin cannot retrieve customer-host logs through a CSR MCP endpoint.

## Assessment archive and standalone run

Check fresh hosted status. Fleet (`assessment.compute: hosted_fleet`, formerly `hosted_swarm`) has no
archive. For native runs, use an available `red_download_result` receipt.
This tool downloads stopped-run gzip results to a new owner-private path and
checks compressed and uncompressed sizes/digests against authenticated service
metadata. A locally computed SHA-256 without that metadata is only a local hash.
Do not change accounts/backends to bypass an access denial.

The current persistent cache, when correlated to the correct profile, is:

```text
<CODEX_HOME>/codex-security-red-results/<binding>/<assessmentId>/<stored-sha256>/
  result.tar.gz
  receipt.json
  extracted.json
  run/
```

An existing cache entry alone does not prove current service access. Record it as
local retained evidence if live authentication/status is unavailable; never
claim that the service authorized its use merely from its presence. Prefer an
already verified, extracted run; record whether its native reader has verified
the journal/evidence. No need to open a dashboard or restore its process just to
collect files.

Before inspecting any user-provided archive, inventory it with a bounded reader.
Do not blindly run `tar -x` or `extractall`. Reject absolute/traversal/duplicate
member paths, links and special entries; bound member count, declared and actual
uncompressed bytes, and per-file reads. Prefer streaming only selected regular
members to a new private raw working area rather than extracting a whole archive.
Use the trusted packaged result/cache reader when applicable. Never execute
archive code or follow links into the host. If safe inspection is unavailable,
retain only its size/digest and mark content inspection unavailable.

Native-run evidence to consider, when present:

- `run.json`, reports and version/runtime metadata: select configuration and
  nonsecret provenance fields, findings/coverage counts and terminal/cleanup
  state. Do not copy complete campaign YAML/configuration as a shortcut.
- Checked journal/worker audit extracts around admission, runtime failures,
  interruption, cancellation, safety intervention and export. Journals may use
  `events.jsonl` or `journal/manifest.json` plus segments; a tail of one file does
  not establish complete history. Prefer the native read-only inspector and its
  integrity checks where available, then sanitize its output locally.
- Relevant coordinator/worker stderr, `app-server-events.jsonl`, traces,
  safety-monitor and isolation diagnostics. These can contain model prompts,
  tool arguments, personal/customer data and credentials; select relevant
  records and redact before staging. Do not copy whole worker Codex homes.
- Already enabled `runtime-diagnostics-*.jsonl` sidecars: bounded allowlisted
  metadata with segment-local identifiers; record dropped/truncated intervals.
  Missing sidecars do not establish no activity. Never enable or rerun them now.
- `red-runtime-diagnostic.json` and `red-process-logs/stderr.log` may be the only
  useful records in a diagnostic-only export. Record `no_native_run`; do not
  reject it merely because it cannot populate a saved-run dashboard. Stderr is
  private arbitrary text, even if the viewer exposes only a safe fixed message.

`lida campaign inspect RUN_DIR` is a checked read-only operation, but its output
still needs review. It may acquire a read lease incompatible with a live writer;
do not stop the writer, change locks, mutate the journal or repair the original.
Never run the assessment again to obtain a report. Sanitized inventory entries
should include path aliases, sizes and selection reasons. Do not
emit credential-file names or value-bearing filenames through that inventory.

**Archive privacy:** `configured-redaction.json` retains exact configured values
and fragments; JSON byte slices are base64, not encrypted. It is necessary for
valid saved-run reopening, while raw evidence remains unchanged. Preserve it in
the private original; the tool reads it privately for exact-value scrubbing and
excludes it from the support archive. Editing/removing
it or rewriting the journal does not create a safe replay archive. Raw evidence,
source archives, HTTP bodies, SQLite files and native transcripts can contain
customer content. The support tool scrubs configured values and recognized
credentials in supported UTF-8 text and native base64 body/capture fields. Changed
payloads omit stale integrity and capture-offset metadata; use the original for
verification or replay. Other file types retain their bytes. Packaging stops for
invalid supported text or a binary containing known configured material;
review binary containers and other customer content when selecting files or sharing.

## Plugin and desktop host

Resolve `CODEX_HOME` for the actual desktop/SSH host and profile; `~/.codex` is
only the default. A staging profile may differ. Record platform/architecture,
plugin manifest version, installed path alias and executable/bundle digest when
observable, plus evidence linking them to the loaded process. The MCP handshake
version is not reliable plugin-build provenance. Do not update or reload it.

The matching `<CODEX_HOME>/lida-viewers/<viewerId>.json` or
`<viewerId>.pending.json` can correlate assessment/environment/run identity.
Select only needed fields from that one record; do not package the whole
directory or unrelated account metadata.

The Codex host may retain `<CODEX_HOME>/logs_2.sqlite`. Open it in read-only mode
with the host's existing SQLite client, inspect the schema and retained interval,
then query metadata first. For the current schema:

```sh
sqlite3 -readonly <verified-codex-home>/logs_2.sqlite '.schema logs'
```

Use a parameterized query through an existing SQLite binding for arbitrary
incident IDs/timestamps. With Python's standard library, a read-only connection
uses `sqlite3.connect(Path(db).as_uri() + '?mode=ro', uri=True)` and
`PRAGMA query_only=ON`. Inspect available columns before applying this pattern:

```sql
SELECT id, ts, level, target
FROM logs
WHERE ts BETWEEN ? AND ?
  AND (instr(feedback_log_body, ?) > 0
    OR instr(feedback_log_body, ?) > 0)
ORDER BY ts, id
LIMIT ?;
```

Bind UTC epoch seconds, exact assessment/viewer identifiers and a bounded page
size. Omit predicates for unknown IDs rather than binding an empty match-all
string. Once correlated, include relevant lifecycle/error rows in the same
window/process even if they lack an ID. Inspect only selected raw bodies locally
and project reviewed fields/excerpts into private output files. Do not print raw
rows to chat/tool output or copy the database/WAL into the bundle. Do not change
journal mode, checkpoint the database or alter retention. A read-only query may
still fail on an unavailable WAL/profile; record the failure without changing it.

Metadata searches for `codex-security-red`, `dashboard_startup_failed`,
`dashboard_source_unavailable`, `dashboard_preparation_failed` and related MCP
transport errors help when IDs are unknown. Paginate with timestamp plus row ID,
or split intervals until all relevant rows are considered; record limits and
truncation. Match emitted diagnostics rather than quoted chat/tool text.
Thread-only filtering can miss lifecycle records without a chat association.

On macOS, applicable logs may also exist under
`~/Library/Logs/com.openai.codex/`. Check filenames/mtimes and interval coverage
before selecting relevant files/rotations. Other platforms/hosts have different
locations; discover documented paths, not all user files. Never collect general
Codex session history, auth/config files, shell history, full environment dumps
or process command lines that might carry credentials.

Current CSR event interpretation:

- `dashboard_startup_failed`: MCP logging notification at error level with
  logger `codex-security-red.dashboard`. JSON-line stderr is fallback **only**
  when delivery fails; absence from stderr is not absence of a diagnostic.
- `dashboard_preparation_failed`: client console error, possibly outside MCP
  logging. It is not necessarily a server failure.
- `dashboard_source_unavailable`: live-source loss; retain its safe reason,
  close code/reason and last known phase. An archive can remain available.

Prefer diagnostic event/stage/category, HTTP status, errno, exit/signal, close
code, phase and correlation IDs over arbitrary exception bodies. Delivery does
not guarantee retention. No matching event does not prove no error occurred.
The host's feedback export is user-controlled; never claim this skill creates
one or includes every log that feedback would include.

## Optional observability

When requested or already authorized, discover the available read-only
observability capabilities and use their own log/trace/metric query guidance.
Start from this assessment's environment, narrow UTC interval and exact
assessment/request/trace identifiers; expand to linked service/pod errors only
when evidence warrants it. Avoid broad cross-account/customer searches. Preserve
query text/filters, time range, returned/truncated counts, timestamps, service
revision and sanitized log records or span/error summaries. Query links can
contain sensitive filters or credentials; inspect them before including them.

Record missing permissions, unsupported tools or empty retention honestly. Do
not invent service names, metric names, endpoints or access. No notebook, alert,
monitor, deployment or external support ticket is required for a local bundle.
