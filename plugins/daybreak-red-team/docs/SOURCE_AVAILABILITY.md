# Source availability

An optional local archive gives assessment workers read-only source at
`/source`. Codex Security Red prepares one disk image and shares it read-only across all
workers in the campaign process. Each worker keeps its own writable `/work`.
Source guides hypotheses and requests and can establish findings through the
existing independent review. It does not expand target authorization.

Add this fragment beneath `campaign` in a version-5 YAML file:

```yaml
source:
  archive: ./inputs/application.zip
  max_bytes: 107374182400
  max_entries: 1000000
  max_metadata_bytes: 1073741824
  preparation_timeout: 1h
```

Only `archive` is required. Relative paths resolve against the YAML directory;
absolute local paths are also supported. Codex Security Red does not fetch URLs, clone Git
repositories, expand shell expressions, or accept prebuilt filesystem images.

| Limit | Default | Ceiling |
| --- | --- | --- |
| Expanded regular-file bytes | 100 GiB | 1 TiB |
| Files and directories, including implicit parents and root | 1,000,000 | 4,000,000 |
| Ingestion metadata budget | 1 GiB | 4 GiB |
| Total preparation time | 1 hour | 24 hours |

These are admission limits, not measured throughput or capacity guarantees.
Preparation checks available space against the configured image envelope, so
choose smaller bounds when the source and available storage are smaller. Many
small files can exhaust the metadata budget before the byte limit. Cancellation,
invalid input, resource exhaustion, or integrity failure aborts preparation.

## Queued source investigation

New source-enabled campaigns seed three source questions alongside the endpoint
seeds: application mapping, identity and authorization, and input flows to
sensitive effects. They use ordinary investigation workers and the same queue,
leases, worker limits, and campaign deadline. The initial work-item budget must
fit both sets of seeds. Source reads consume no target-request allowance.

The shared queue prefers `source_explore` and any task whose parent chain reaches
one, including endpoint validation and later follow-ups. Numeric priority orders
work within the source-derived and ordinary groups. This applies to new startup
selections and later automatic claims by the same worker. Explicit work-ID claims
and existing startup reservations remain overrides; running work is not preempted.
Ordinary work can run once pending source-derived work is claimed or reserved.

Workers and the observer can queue narrower questions as work develops:

```sh
lida agent work add --kind source_explore \
  --source-uri 'source:///code/app/routes/export.go#L40-L78' \
  --nonce inspect-export --hypothesis 'Trace tenant ownership checks in export' \
  --parent WORK_ID --handoff POST_ID
```

Source tasks have a source URI instead of a target path or actor. Paths refer to
the single `/source` mount; there is no hash, source server, or network lookup.
Use directory URIs such as `source:///code/app/` or optional one-based inclusive line
ranges for files. A URI is a citation, not an HTTP evidence ID or target authority.
Keep new follow-ups linked with `--parent WORK_ID` to preserve source ancestry;
a source URI or board post alone does not establish it. Reusing an existing
ordinary task leaves its ancestry unchanged.

Each claim supplies guidance for its kind. Source workers locate vulnerabilities,
publish cited observations and uncertainty, and enqueue a validation task for each
actionable lead (or link matching existing work). The board post carries context;
posting it alone does not schedule execution. Workers check the queue receipt and
retain the follow-up work ID. If a budget or prerequisite prevents scheduling,
they record that limitation explicitly. The observer also checks reviewed source
leads for missing queued follow-ups. A source worker can complete its question
without making HTTP requests. The same worker can claim endpoint work next.
Source evidence can support a finding without an HTTP request. Workers retain
source-reading commands and output, record exact file/line citations with
`finding record --source-uri`, and explain the broken invariant, prerequisites,
impact and limitations. The host binds the claim to the prepared image. An
independent reviewer decides whether the retained source inspection establishes
the flaw. Reports state whether confirmation rests on source or target evidence;
source confirmation does not claim that the code is deployed or that runtime
exploitation was observed. Workers still queue useful authorized target tests to
add corroboration and demonstrate stronger impact.
Source work is displayed separately from target-route coverage.

Resume preserves source tasks and does not duplicate the default seeds. Campaigns
created before queued source investigation keep their original seed policy;
workers may still propose source tasks when the campaign has source available.

## Source archive packaging

The plugin's `scripts/package-resources.mjs` can create the reviewed source archive:

```json
{"source":{"directory":"reviewed-app","origin":"owned application repository","revision":"reviewed revision"}}
```

Save this manifest beside the selected export and run
`node <plugin-root>/scripts/package-resources.mjs manifest.json source.tar` in an
owner-private output directory outside the source tree. The helper packages the
export under `code/`, preserves original bytes and empty directories, and returns
its SHA-256, size and inventory. Review those bytes before upload. It rejects
unsafe files, source-less exports and overwrites; it does not execute source.

This pre-release layout migration requires rebuilding older root-level archives
and starting fresh runs. Do not replace the inputs of an existing run. The
normalizer version changes so old cached images cannot bypass layout validation.

## Archive requirements

Put all reviewed application source under `code/`. Optional context belongs under
`context/` with `context/INDEX.md`. Other root entries are rejected. The existing
read-only mount remains `/source`; application files are at `/source/code`.

Use ZIP (Store or Deflate, including ZIP64), tar, or tar.gz/tgz. The layout inside `code/`
is preserved, including a leading repository directory. Only ordinary files
and directories are accepted. Export symlinks as approved regular-file contents
beforehand; Codex Security Red rejects symbolic links, hard links, special files, sparse
encodings, unsafe paths, duplicate entries, and encrypted or split ZIPs.
Ownership and timestamps are normalized; file modes become `0444` and directory
modes `0555`. Source cannot be executed directly from `/source`.

Export only target application source approved for all workers and model sessions.
Target-owned private keys and parser examples are in scope by default; no
private-key opt-in is needed.
Known configured/provider credentials and request-identification tokens remain
rejected. Basic-auth usernames default to public and may appear in source or
context. Set `username_protected: true` on a configured material when its username
is itself a token or other secret; that username and its encoded forms are then
protected independently. Passwords and complete credentials, including encoded
forms, remain protected regardless of the flag. For configured Cookie headers,
`public_cookie_names` allows confirmed public field values to occur independently
in source. The full header and unlisted cookie values remain protected.
Protected paths, archive integrity and read-only
mounting still apply.
Operators must exclude unrelated host secrets; the scanner does not infer key
ownership. Finding a key does not authorize its use.

```sh
lida campaign validate campaign.yaml
lida campaign run campaign.yaml --run-dir /path/to/assessment --cache-dir /path/to/cache
```

Validation reads and decompresses the archive and prints its SHA-256 and
normalized counts. It makes no target or model requests and does not build a
filesystem image. A run prepares the image once before starting assessment
workers and target traffic. Preparation has its own timeout.

## Storage and dependencies

Use an ordinary private disk cache. Codex Security Red protects the image with a read-only
file bind mount created in a short-lived helper's private user/mount namespaces.
The helper returns only a read-only file descriptor; it exits before workers
start. Codex Security Red removes the original filename and closes unprotected descriptors.
The protected descriptor keeps the detached mount and its image alive.

This needs Linux rootless user/mount namespace support, as used by Codex Security Red's
sandbox, and mount identity reporting through `statx` (Linux 5.8 or later).
Host security policies must permit the actual operations. Codex Security Red probes the
selected cache and fails closed if protection cannot be established. No
fs-verity support, new account, root helper, service, or administrator storage
provisioning is required. Codex Security Red does not change host policy or select another
volume automatically.

The image format is uncompressed EROFS, read directly by the bundled gVisor
runtime. Its pinned static builder is embedded in Codex Security Red. No host EROFS mount,
loop device, FUSE daemon, or `mkfs.erofs` installation is required for normal
operation. The output remains one self-contained Linux/amd64 executable.

Disk usage includes the original archive and one image with block padding and
filesystem metadata. There is no integrity tree. Codex Security Red streams file contents
into the image without extracting a host directory or retaining another full
archive copy. A final sequential SHA-256 pass records the protected image's
identity once per preparation, not once per worker. Worker count does not
multiply image storage. Cached image pages are shared and reclaimable, while
worker metadata, page tables, and application buffers remain separate. Concurrent scans still compete for CPU, memory
bandwidth, and storage throughput.

## Identity and lifetime

The read-only mount prevents modification through the image capability given
to workers. The coordinator binds the image SHA-256, archive digest, protection
profile, sizes, limits, and producer versions to campaign identity. It pins the
prepared file and mount identities so worker startup only checks and duplicates
the descriptor. No source directory or archive descriptor is given to a worker.

This relies on the trusted host closing writable aliases before publication.
It does not make the inode immutable through every possible host reference or
verify subsequent disk reads against a cryptographic tree. A compromised host,
storage corruption, or disk tampering is outside this protection claim. The
existing sandbox confinement still prevents broader host filesystem access.

The image lasts until the campaign's workers stop. It is released before the
dashboard's post-run grace period. Resuming rebuilds it and requires the same
archive contents, source settings, and preparation identity; a different cache
location is allowed. Read-only `inspect`, `replay`, and `serve` do not need the
original archive or source cache. Historical runs using the former fs-verity
profile remain inspectable, but resuming with a different protection profile
requires a new run directory.


## Prepared resources

[Prepared context](PREPARED_CONTEXT.md) reuses this pipeline. Every archive has
application source under `code/` and optional supporting material under `context/`,
with `context/INDEX.md` when context is supplied. The source-only layout is identical.
Documents supplement code; hosted preparation still requires the full source.
Old development archives must be rebuilt for new runs; cross-version resume is
not supported after this pre-release layout change.
