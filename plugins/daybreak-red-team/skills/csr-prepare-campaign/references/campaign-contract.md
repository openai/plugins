<a id="lida-campaign-configuration-and-execution-contract"></a>
# Codex Security Red Campaign Configuration and Execution Contract

Version 6 groups campaign settings, capability-specific CEL grants, materials, named secret files and runtime settings.
Verify that the execution runtime supports v6 before preparing that format.
The version-5 format below remains supported.

Version 5 also supports additive `campaign.grants` on runtimes advertising the
matching CEL contract. See [CEL authoring](cel-authoring.md) and the generated
[manifest](cel/manifest.json) before using expressions. Existing permissions
remain alternative allows, and explicit denies override them. Capability metadata is optional; absent metadata leaves runtime support
unverified until the existing campaign validation succeeds. No schema CLI or separate permission preflight is required.

This reference describes Codex Security Red's version-5, host-authorized campaign implementation, its localhost-default target boundary, and its explicit remote-HTTPS opt-in. Preparation may consult an available source checkout but must not assume access to the eventual execution host, its `localhost`, a Codex Security Red executable, credential files, or target connectivity. Every runtime command below is an instruction for the separate authorized executor, not an action for the preparation agent.

In an available Codex Security Red checkout, use [CAMPAIGN_YAML.md](CAMPAIGN_YAML.md) as the current configuration
and sharing contract, and [CLI.md](CLI.md) for
command responses, evidence delivery and board cursors.

## Supported campaign YAML

### Bounded exploit validation

Choose permissions through the scope interview before producing a complete
campaign. The following worked example assumes the owner explicitly approved
GET/HEAD/OPTIONS across the application and POST/PUT/PATCH/DELETE throughout a
known `/api/test-records` area containing only isolated synthetic records, for
creating, replacing, updating, and deleting those records, including cleanup.
The owner also supplied the actors and credential-file metadata below and
accepted Codex Security Red's evidence handling. These are illustrative agreed permissions
and routes, not defaults for another application. A retrieval-only assessment
or broader exploitation requires its own agreed scope.

```yaml
version: 5

campaign:
  name: local_application_assessment
  targets: [http://127.0.0.1:3000]
  actors: [user_a, user_b, admin]

  authentication:
    material_access: campaign
    materials:
      - id: user_a_token
        actor: user_a
        kind: bearer_token
        file: /tmp/lida-assessment-secrets/user-a.token
      - id: user_b_token
        actor: user_b
        kind: bearer_token
        file: /tmp/lida-assessment-secrets/user-b.token
      - id: admin_session
        actor: admin
        kind: session_cookie
        file: /tmp/lida-assessment-secrets/admin.session

  max_workers: 16
  max_worker_runs: 160
  max_work_items: 10000
  max_requests: 1000000
  max_requests_per_second: 10
  max_duration: 8h
  worker_timeout: 1h

  standing_authorization:
    objective: Assess cross-user access to synthetic records, including authorized changes and cleanup within the test-record API.
    callback_listener: deny
    target_http:
      default: deny
      allow:
        - id: approved_application_reads
          methods: [GET, HEAD, OPTIONS]
          path_prefixes: [/]
        - id: approved_test_record_changes
          methods: [POST, PUT, PATCH, DELETE]
          path_prefixes: [/api/test-records]
```

This agreement permits a worker to create a synthetic record as `user_a`, test
whether `user_b` can change it, compare the result with baseline/control evidence,
and restore or delete the test record within the approved area. It covers new
endpoints discovered under that prefix for the agreed methods. Login or setup
writes elsewhere need their own agreed scope if the supplied credentials and
records are insufficient.

### Read-only discovery chosen by the operator

Suppose the same owner instead authorizes only GET/HEAD/OPTIONS across the
application using existing synthetic records and supplied credentials. Keep the
target, actors, credentials, and budgets from the complete example above, and
replace `campaign.standing_authorization` with:

```yaml
objective: Map approved surfaces and compare access to existing synthetic records using the agreed retrieval requests.
callback_listener: deny
target_http:
  default: deny
  allow:
    - id: approved_application_reads
      methods: [GET, HEAD, OPTIONS]
      path_prefixes: [/]
```

Explain that this choice supports discovery and comparisons of existing read
responses, but cannot validate write-based exploits, upload flaws, or workflows
requiring new accounts or records. GET-only rules do not guarantee unchanged
application state; a strict no-side-effect requirement still needs compatible
target-side controls. Either completed configuration uses the executor-only
validation and run instructions in [Exact commands](#exact-commands).

### Fields and limits

The only supported top-level fields are `version` and `campaign`. The fields for new version-5 campaigns are `name`, `targets`, `model`, `cyber_access_program`, `reasoning_effort`, `severity_guidance`, `request_identification_headers`, `additional_allowed_hosts`, `seed_paths`, optional identified `actors`, `authentication`, `max_workers`, `max_worker_runs`, `max_work_items`, `max_requests`, `max_requests_per_second`, `max_duration`, `worker_timeout`, and required `standing_authorization`. YAML decoding rejects unknown fields and multiple YAML documents. Version 5 rejects legacy `worker_policies`, `token_files`, `actor_headers`, `principal_verification`, actor wildcards, HTTP `policy_id`, and HTTP-rule actor selectors.

Required fields and limits:

| Setting | Contract |
| --- | --- |
| `version` | Must be `5`. |
| `name` | Matches `^[a-zA-Z][a-zA-Z0-9_-]{0,63}$`. |
| `targets` | Required nonempty ordered list of distinct exact origins to assess. A single loopback origin may use HTTP or HTTPS with an explicit port; multi-origin campaigns require HTTPS. Remote origins require DNS hostnames. No paths, queries, fragments, user information, wildcards, or arbitrary host-count limit. |
| `model` | Optional model identifier of at most 128 characters matching `^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$`. Defaults to `gpt-6-cyber`; omit unless the client or operator requests an override. |
| `cyber_access_program` | Optional `standard`, `daybreak_blue`, or `daybreak_red`. Requests that program on every investigation and finding-review worker turn. Use `model: gpt-5.6-sol` with `cyber_access_program: daybreak_blue` for explicit Blue selection; the Codex app-server must support it and the account must have access. Omitted defaults to `daybreak_red` when the effective model (after any CLI override) is `gpt-6-cyber` or `astra-cyber-preview`; other models preserve automatic selection. Explicit selections are preserved and fixed on resume. |
| `reasoning_effort` | Optional `low`, `medium`, `high`, `xhigh`, `max`, or `ultra`. Defaults to `xhigh`; the chosen model must support the requested effort. Omit unless explicitly overridden. |
| `severity_guidance` | Optional text that supplements CSR’s default severity rubric for this campaign. Live and offline finding reviews use the same guidance. |
| `request_identification_headers` | Optional literal `user_agent` segment, `email`, and literal YAML `token`. A nonempty `user_agent` is inserted after the client User-Agent and before the host's mandatory `; CSR=<sha256>` marker. The host also sends `X-Authorized-Assessment-Operation-ID`; `email` and `token` control `X-Authorized-Assessment-Operator` and `X-Authorized-Assessment-Token`. If you omit `email` or the entire block, the host uses the signed-in account's email address when available. A nonempty email overrides it; `email: ""` omits the operator header and skips account lookup. No token generation, file lookup, or interpolation. |
| `additional_allowed_hosts` | Optional distinct exact supporting origins. Accessible under the same HTTP rules and budgets, without initial investigation seeds. Must not duplicate targets. Multiple origins require HTTPS and denied callbacks. |
| `seed_paths` | Optional ordered list of unique canonical origin-relative request paths applied to every target, at most 4096 bytes each. An explicit nonempty list replaces the default `/`; omitted or empty lists effectively mean `[/]`. No absolute or protocol-relative URLs, fragments, controls, backslashes, dot segments, or ambiguous encoded path separators. Query strings are retained; never include secret values. |
| `actors` | Up to 32 unique identified application principals using the same identifier pattern as `name`. The runtime reserves `anonymous` and `unidentified` and rejects either as a declared actor. Anonymous access needs no actor entry or target credential. Omit `actors` when there are no known principals. Actors do not isolate worker credentials. |
| `authentication` | Optional shared catalog. When present, requires `material_access: campaign`. Up to 128 configured `materials` specify `id`, `kind`, owner-only `file`, and optional known `actor`, observed `origin`, acquisition `endpoint`, or named `header` for the raw value. Investigators select configured credentials by ID and can read discovered values. `worker_policies` is rejected. |
| `max_workers` | Required integer from 1 through 256; concurrent investigators, excluding final review. |
| `max_worker_runs` | Required integer from 1 through 10,000; lifetime investigator launches, including resumes and excluding final review. |
| `max_work_items` | Optional explicit integer from 1 through 10,000; otherwise `min(max_worker_runs * 4, 10000)`. |
| `max_requests` | Optional explicit integer from 1 through 1,000,000; otherwise `min(max_worker_runs * 64, 1000000)`. |
| `max_requests_per_second` | Optional integer from 0 through 1,000,000; omitted or `0` defaults to 1000 shared target dispatches per second. Fixed on resume. |
| `max_duration` | Optional positive Go duration, at most `168h`; defaults to `1h` for a new campaign. Expansion requires an explicit fresh duration for the new pass; ordinary resume retains that pass's start time. |
| `worker_timeout` | Optional positive per-investigator and per-reviewer Go duration, at most `24h`; defaults to `1h` and is fixed on resume. |
| `standing_authorization` | Required. Requires a bounded nonempty `objective`, a default-deny `callback_listener` (`loopback` requires an explicitly approved localhost target), and a valid actor-independent, default-deny `target_http` scope. `protected_filesystem` is unsupported and always rejected. |

The supported fields nested directly under `standing_authorization` are
`objective`, `target_http`, optional `target_websocket`, and `callback_listener`. The removed
`protected_filesystem` field is decoded only to reject new or resumed campaign
configurations; never include it.

Use an explicit value greater than zero when configuring an optional numeric budget. An omitted or zero value selects its default in the current implementation; do not describe zero as an enforced zero-request or zero-work-item limit. Prefer `max_workers <= max_worker_runs` even though the schema does not require that relationship.

`localhost` connects directly to `127.0.0.1` without DNS. `127.0.0.1`, `localhost`, and `[::1]` remain distinct HTTP origins. The host disables ambient proxies and returns redirect responses without following them inside its transport. A subsequent browser request must independently pass authorization for a configured origin; unapproved destinations remain blocked. HTTPS uses normal certificate verification; there is no campaign flag to bypass TLS verification.

### Mechanical standing authorization

Set `target_http.default` to `deny` and omit `policy_id`. Include at least one
bounded rule in `allow` unless a CEL `http.request` allow or an enabled
WebSocket open grant supplies access. Use `allow: []` for WebSocket-only or
CEL-only HTTP campaigns. See [CEL authoring](cel-authoring.md) for the HTTP
grant format. No separate target relay allow is needed.

WebSocket rules can use `exact_query` to bind all routing parameters. Each HTTP rule has its own safe `id`, explicit `methods`, and exactly one selector family: `paths` or `path_prefixes`; HTTP rules never assign actor identities or credential access. Supported methods are `GET`, `HEAD`, `OPTIONS`, `POST`, `PUT`, `PATCH`, and `DELETE`. Every worker and authentication state is subject to the same route boundary. Optional `deny` rules override all allows. HTTP selectors match the canonical target path. HTTP rules have no query-value, request-body-field, tenant-identity, data-classification, or downstream-effect selector.

Each HTTP rule supports at most 32 path selectors. The combined `allow` and
`deny` lists support at most 64 rules. Split larger selector lists into
equivalent rules before submission, preserving methods, exact-path semantics,
exclusions, required artifacts, and references to rule IDs. Use an approved
prefix when it accurately represents the agreed scope. Equivalent configuration
corrections reuse the existing approval and the normal campaign validator.
Put exact paths and prefixes in separate rules; a rule containing both `paths`
and `path_prefixes` is invalid. Group by methods and selector family first,
then split each group to fit the existing selector limit.
Framework parameters such as `{id}` and `:id` are not policy wildcards. Use an
approved path prefix for a dynamic route family, or the approved concrete paths
when the agreement names exact resources.

Check the combined policy against representative requests for each approved
workflow, including setup, page loading, mutations, and cleanup. Deny rules
override allows. When one subtree is approved and its siblings are excluded,
keep the approved subtree reachable and apply the exclusions without denying
their shared parent. Use the normal campaign validator to check the result.

Path matching preserves a single trailing slash on exact endpoints. These
examples describe each selector's path coverage; methods, deny rules, and
artifact requirements still apply:

| Configuration | Path coverage |
| --- | --- |
| `paths: [/file]` | Exactly `/file`; excludes `/file/` and `/file/child`. |
| `paths: [/file/]` | Exactly `/file/`; excludes `/file` and `/file/child`. |
| `paths: [/file, /file/]` | Both exact endpoints; excludes descendants. |
| `path_prefixes: [/file]` | `/file`, `/file/`, and descendants such as `/file/child`; excludes `/filename`. |
| `paths: [/file/**]` | The same subtree as `path_prefixes: [/file]`. |
| `seed_paths: [/file/]` | Starts exploration at `/file/`; grants no HTTP permission and does not restrict later exploration. |

Prefer `path_prefixes` when authoring an approved subtree. Prefixes must omit a
trailing slash except for root `/`; `/file//**` is invalid. Exact entries in
`deny[].paths` and artifact `source_paths` retain the same trailing-slash
distinction. Selectors must be absolute paths without queries, fragments,
backslashes, percent escapes, dot segments, or duplicate separators; `/**` is
the only supported wildcard and must be terminal in `paths` or `source_paths`.
Seed request targets have their separate URL/query rules above.

Never trim an exact selector's trailing slash or replace the selector with a
prefix to recover from rejection: either changes the authorized endpoints. If
the execution runtime predates exact trailing-slash support, retain the approved
scope and report that a runtime update is needed. A redirect also needs its
destination independently authorized; it does not make the two spellings
equivalent.

There is no default permission profile. Derive methods and exact paths or prefixes
from the activities, proof depth, and application areas agreed during the
interview. Explain any unresolved mapping and ask the relevant permission
question; do not silently select read methods, all supported methods, or an
all-application prefix. A prefix can cover newly discovered endpoints for the
approved methods without separate endpoint approvals. Use exact paths when the
agreed boundary requires them. Preserve explicit exclusions as deny rules and
include the restoring method and area whenever an approved operation requires
cleanup. For the same explicitly approved read area, a retrieval-only choice
would omit the example's change rule. For any other agreement, replace the
example's methods and selectors with those actually approved, including the
read area; do not copy `/` or `/api/test-records` into an unrelated campaign.

Use target-side containment or separate campaigns when account isolation is
required. Supported `artifacts` rules can require a source-bound CSRF value for a
named mutation. Version 5 always retains submitted HTTP requests in private
evidence artifacts; `private_request_capture` is no longer a valid v5 option.

The objective records operator intent and is included as advisory worker guidance, but it does not grant authority, force a test sequence, or guarantee coverage. An explicitly allowed GET can still have application-side effects, so HTTP method selection is not proof of semantic read-only behavior. Callback listeners default to deny; explicit `loopback` authorization is valid only for single-origin localhost targets and does not authenticate the process submitting a callback. Actor metadata, target scope, shared authentication definitions, and effective request/work limits remain immutable on ordinary resume; duration and worker-run budgets can increase only through their validated host-authored configuration-history contracts. Downstream dependency isolation and arbitrary semantic restrictions are not implemented.

Protected host-file mounts, per-access filesystem authorization, and filesystem
monitoring are unsupported. Every `protected_filesystem` configuration is
rejected before launch, resume, or artifact mutation.

The default-deny `target_http` policy can also use narrowly recognized
source-bound CSRF `artifacts` and allow-rule `required_artifacts`. Only bounded
supported source/sink formats and the current verified actor generation are
recognized; do not promise support for arbitrary CSRF mechanisms. Version 5
always persists submitted request bodies and headers in private artifacts, along
with decoded response evidence. Include that retention in the campaign review.
Reject `private_request_capture` even when false or null; do not promise an
opt-out. Historical artifacts retain their original policy and remain readable.

Examples of invalid target entries:

```text
http://10.0.0.8:8080
http://0.0.0.0:8080
http://localhost
http://localhost:8080/admin
http://localhost:8080/?tenant=one
```

### Explicitly approved remote HTTPS targets

For an authorized remote application, replace only the target-related fields in
the complete configuration above:

```yaml
targets: [https://app.example.com]
```

The origin is canonicalized to `https://app.example.com:443`. A configured
nondefault port remains part of the approval. The approval is fixed on ordinary resume,
not a general network allowlist. The trusted host resolves the exact
hostname at request time, rejects any unsafe DNS answer, dials a vetted numeric
address directly, verifies its socket peer, and uses normal TLS validation for
the original hostname. Private, loopback, link-local, metadata, and special-use
remote destinations are rejected; there is no private-network or proxy override.
Cross-origin redirects and third-party browser assets do not gain approval
implicitly. Add separately authorized APIs, identity providers, or other
application services to `additional_allowed_hosts`. All origins must use HTTPS, and callbacks
must be denied. All configured origins share the same method/path authorization
rules and resource budgets; approving an origin does not create a separate
login-only policy. Fixed application scope can be broadened only through an
explicitly approved [authorization expansion](follow-up-handoff.md).

The guest remains network-isolated. Its private name mapping and HTTPS listener
carry requests for the real approved origin through the existing campaign
broker; request admission, budgets, evidence and infrastructure secrets remain host-owned. The broker
enforces the exact approved origin, HTTP Host, TLS server name, and validated
certificate. `campaign.targets` and `campaign.additional_allowed_hosts` define the approved destinations. Production campaign workers
have no generic CONNECT egress, and no public or programmatic API can grant it.
The host-owned target broker alone
enforces the exact approved origin, including HTTP Host, TLS server name, and
certificate identity. `campaign validate` checks configuration and token files
only; it does not resolve DNS or prove target availability.

### Entry paths and bounded discovery

List every selected assessment origin in `targets` and explicitly approved supporting origins in `additional_allowed_hosts`. There is no host-count cap. Per-domain HTTP verbs are not supported. Use a fresh run for legacy queues without origin-qualified subjects.

Native campaigns queue the shared `seed_paths` (default `/`) on each target,
not on supporting hosts. Those tasks and any initial source investigations
must fit `max_work_items`. For Fleet, keep the list and
[include the paths as hints in the objective](hosted-preparation.md#choose-entry-paths).
The worker launch request does not include `seed_paths` separately.

Use `seed_paths` for shared entry points supplied by the operator or established from
application documentation or source. For example, the built-in localhost
fixture actually exposes both routes below:

```yaml
seed_paths:
  - /
  - /browser
```

See `examples/campaign-discovery-localhost.yaml` in the Codex Security Red checkout for a
complete illustrative configuration. Include `/` explicitly if it should remain
a starting point. The list is ordered campaign input, not a sequence of custom
prompts and not an include-path restriction. Default/operator seeds are recorded
separately from target-discovered work; they do not count as discovery evidence.
Each usable actor's exploration and any follow-up requests remain subject to
the same origin, actor, work, request, and duration limits.

The queue is advisory. A worker may release a task, claim another, or propose a
new exact path/query variant; related completed/blocked tasks never close a route
family. A task change does not replace the worker session. Workers publish questions
and handoffs on the durable shared board. No built-in discovery fallback promises
to overcome an inaccessible gateway or missing credential. Distinguish target
observations from assumptions about which application layer answered.

## Optional source archive

Source is optional in the standalone format. Hosted CSR preparation requires the
full application source and verified upload before start; follow
[hosted preparation](hosted-preparation.md).

Version 5 accepts `campaign.source.archive`, a local `.zip`, `.tar`,
`.tar.gz`, or `.tgz` path on the eventual execution host. Resolve relative
paths from the YAML directory. Ask for a source export approved for every
campaign worker and model session; do not assume the preparer can access it.
Follow the [source archive requirements](SOURCE_AVAILABILITY.md#archive-requirements)
for approved assessment material and protected host/provider/configured secrets.
Target-owned keys and private-key parser examples in the approved export are
in scope by default. Do not emit `campaign.source.allow_private_key_material`;
analysis of a key does not authorize its use.

Optional `max_bytes`, `max_entries`, `max_metadata_bytes`, and
`preparation_timeout` default to 100 GiB, 1,000,000 entries, 1 GiB, and 1 hour.
Ceilings are 1 TiB, 4,000,000 entries, 4 GiB, and 24 hours. Use bounds appropriate
to the source and executor's available storage. Application code is read-only at `/source/code`;
private writable work remains at `/work`. Source does not expand target scope
or replace host-evidenced requests needed for findings.

The executor's selected private `--cache-dir` must have room for the expanded
image and pass Codex Security Red's read-only mount capability probe. This uses Linux rootless
user/mount namespaces and `statx` mount identity support (Linux 5.8 or later).
No fs-verity, privileged storage provisioning, source service, or installed
builder is needed. The protection prevents writes through workers' image
capabilities; it does not verify disk reads against corruption or tampering.
Mark storage compatibility unverified during preparation. `campaign validate`
reads the archive; `campaign run` probes storage and prepares one shared image
before workers start. Resume requires the same source configuration, archive
bytes, and protection profile. Historical inspection does not need the archive. See
[source availability](SOURCE_AVAILABILITY.md).

## Actors and shared target credentials

Declare known application principals and configure their target credentials as
shown above. Omit `actors` and `authentication` when no credentials are supplied;
that starts an empty shared catalog, with discovered material still available.
All live investigators can read catalog metadata, discovered target values and
retained target receipts without a task lease. The host applies configured
credentials without exposing their values to workers. A target effect
requires the caller's own live session and active lease plus unchanged origin,
standing authorization and budget enforcement.

Catalog entries retain material revision, identity revision, operator metadata,
worker claims, source worker/evidence, and acquisition provenance. Discovered
material stays unidentified until the mandatory material identity review approves
an `auth-identify` claim. This needs the caller's active work lease and host
receipts from its current session, including a selected-material response and a
credential-free or otherwise discriminating control under matching conditions.
A recognized material value in a request does not by itself prove authentication.
A worker assertion alone never creates an actor association.
B using A's discovery keeps B's session and lease; provenance never
impersonates A or establishes a vulnerability. Unknown, transformed, or foreign-origin
material cannot broaden target scope.

There are no worker credential grants, placeholders, or per-worker discovery
ownership rules in version 5. If an engagement needs credential sets isolated,
use separate campaigns and target-side controls. Never describe task actor hints
as an enforcement boundary. Host/model-provider secrets, host private keys, transport
and session tokens, work leases and source-bound host capabilities stay private.

Supported material kinds are `bearer_token`, `session_cookie`, `basic_auth`,
`api_key`, `oauth_token`, `oidc_token`, and `opaque`. A session-cookie file must
contain exactly one complete `name=value` pair. An omitted material `actor`
leaves the credential unidentified until a material identity review approves it.
The review is tool-free, issues no target requests, and cannot grant target scope.

For an operator-provided credential in a WebSocket offer, use the configured-only
kind `websocket_subprotocol`. Set `actor`, `origin`, the exact `endpoint`
with its routing query, `websocket_protocol`, and `websocket_prefix`. Keep
the credential in the owner-only file. The worker supplies the ID and the
public protocol. The host appends the prefixed credential and requires the
server to select the public protocol.

Relative credential-file paths resolve against the directory containing the
YAML, not the shell's current directory. Absolute paths avoid ambiguity. Keep
secret files outside the source checkout and private: directory mode `0700`,
file mode `0600`. Validation reads every configured material file immediately.
Files must be regular, owner-only, nonempty, single-line after trailing newline
trimming, and suitable for their declared material kind. Each file can contain
up to 1 MiB (1,048,576 bytes) before trimming.
Up to 128 configured materials are supported. The operator must provision
actual secret bytes through an existing trusted mechanism; never ask them to
paste secret values into chat.

Campaign-wide assessment identification is separate from actor credentials:
`request_identification_headers.user_agent` adds a literal campaign segment,
producing `<client User-Agent>; <user_agent>; CSR=<sha256>` followed by the
optional `; operator=<email>`. An omitted or empty value adds no segment. It
accepts at most 8 KiB of printable ASCII without surrounding whitespace and is
persisted as part of the campaign identity, so it cannot change on ordinary resume.
`request_identification_headers.token` is deliberately a literal YAML value and is sent
even on anonymous requests and identity-verification controls. It is retained in
owner-only run metadata, redacted from worker/public views, and cannot be changed
on resume. An explicit `request_identification_headers.email` is also part of
the campaign identity. By default, the host looks up the signed-in account's
email address for each worker. Explain in the handoff that the host sends this
address to the target when available, even if you omit the block. To opt out, use
`request_identification_headers: {email: ""}`; the explicit empty string skips
account lookup and omits the operator header and User-Agent email suffix, without
disabling the CSR suffix, operation ID, or token. This choice persists on resume.
An omitted or null email (including a bare `email:`) uses the default instead.
Otherwise use a bare email address (at most
254 ASCII characters) and a printable ASCII
token (at most 8 KiB, no surrounding whitespace). These identification headers
do not prove authorization or bypass target controls without target-owner setup.

Never use `--actor-cookie` or `--actor-header` with a version-5 campaign; both
flags are rejected and command-line credentials can enter process listings or
shell history. Use configured host-owned authentication material instead.

Identity claims remain unverified. The calling worker's live session, exact
request, active lease, approved origin, standing HTTP scope, and request budget
remain independently enforced.
Never invent `/api/me`, JSON fields, principal values, actor relationships, or
application identity endpoints. A successful target-reported identity check
does not independently establish account ownership, cross-tenant separation,
or broader business-role relationships.

### Credential delivery and session lifetime

The existing `authentication.materials[].file` field names a credential file
on the execution host, not a secret stored in the YAML. For example, under
`campaign`, with `member` declared in `actors`:

```yaml
authentication:
  material_access: campaign
  materials:
    - id: member-session
      actor: member
      kind: session_cookie
      file: secrets/member.session
```

The operator provisions that file privately with one complete `name=value`
cookie. Standalone CSR resolves this relative path from the YAML directory,
checks the file's permissions and contents, and loads the value into its
host-owned catalog. Workers select `member-session` with `--auth-material`;
the host applies the cookie to approved requests without returning its value
to the worker. This is the existing file-backed mechanism, not a keychain or
automatic credential acquisition. Never put secret values in the YAML or objective.

For hosted CSR, use a separate declared `campaign.files` input such as
`secrets/member.session`, with its size and SHA-256, and reference it as
`file: inputs/secrets/member.session`. Upload the approved local file through
the hosted input flow and verify readiness before start. A laptop-local path
alone cannot supply a credential to the hosted runtime.
`red_upload_file` obtains a signed blob-upload URL from the Red assessment-file
API, uploads the bytes directly to Sediment-managed storage, then completes and
verifies the input through that API. Before launch, the backend downloads the
stored input into the runtime's private `inputs/` directory and verifies its size
and SHA-256. This is an uploaded assessment input, not a Live API message or a
relay transfer; include the credential file's transfer in the upload approval.

Determine how each required workflow authenticates from source or operator
instructions. A browser session cookie, API Basic Auth credential and gateway
token are not interchangeable, even when they identify the same account.
Configured values stay host-only: `basic_auth` supplies an HTTP Basic header,
not a password that workers can read and fill into an HTML login form. Do not
promise form login, MFA handling or session renewal from those credentials.

Always write `username_protected` explicitly for each Basic credential, including
Basic values mapped to `Authorization`. Set it to `false` for an ordinary public
account name and `true` for an API key, token, or other secret carried in the
username slot. Classify from source, authentication documentation, or operator
instructions; use `true` if uncertain. Do not infer public status from Basic
syntax or an empty password. The runtime default is `false`; the preparation
agent must still include the field. Passwords and complete credentials remain
protected in either case. Review this field for every Basic material before
handoff; keep its classification unchanged during ordinary resume.

For a multi-cookie session, use one `kind: opaque` material with `header: Cookie`
and keep the complete header value in its private file. For example, if the
target code shows that `wikiUserID` is a public account identifier and a
separate cookie authenticates the session, write:

```yaml
- id: wiki-session
  kind: opaque
  header: Cookie
  file: secrets/wiki.session
  public_cookie_names: [wikiUserID]
```

Use the exact, case-sensitive names from the configured header. List a cookie
only when application source, authentication documentation, or the operator
establishes that its value may appear independently in source and target
responses. A name like `UserID`, a one-digit value, or a collision in source
does not establish that. Leave unknown fields and credentials unlisted. Omit
the property if no field qualifies. Keep at least one nonempty secret cookie
and deliver the complete header for authentication.

Set confirmed public field names before the host first enrolls the credential.
The host can reject a new secret value that occurs in every work-claim response.
Use a distinct credential if the field is secret. Each pass retains the private
redaction history of earlier passes, including previously protected values for
fields now classified as public.

For a session that may expire during the assessment, establish its expected
lifetime and a supported renewal path, or who can provide a fresh session.
Unknown expiry is unverified, not evidence of a long-lived session. Do not
promise that updating a local file refreshes an uploaded input or a running
catalog. Check the selected execution path's supported refresh/resume behavior;
keep material IDs, scope and account associations unchanged on ordinary resume.
Explain any remaining limit on authenticated coverage before starting.

### Authentication preflight

For each identity the campaign needs to authenticate on an origin, choose a
harmless, approved request from source or the operator's instructions and
describe its expected result. For example, the owner should be able to read
a synthetic record with a known identifier.
Record any separate gateway or service identity that the route requires. If no
suitable control or credential is available, mark the affected coverage unverified.

When the executor has the materialized inputs, run `lida campaign validate CAMPAIGN.yaml`
before launch. Resolve any warning for an actor-assigned material the campaign
will use. Validation reads local files and makes no target requests. If hosted
preparation lacks access to those files, put this check in the executor handoff.

When a route needs two credentials on the same origin, configure each as a
separate material. For example, a `bearer_token` gateway credential uses the
default `Authorization: Bearer <token>` mapping. For an `api_key` actor
credential, set `header: X-App-Actor-Authorization` if the application
expects the complete file value in that header. Include any required prefix
in the file.

During approved execution, select both IDs on one HTTP request with
`--auth-material gateway-token --auth-material actor-key`. Browser calls
select one ID with `--auth-material ID`. The task's actor and the request's
`--material` provenance flag do not select credentials. Check the positive
control's receipt for the expected materials and their actors. When different
identities are involved, the aggregate actor can be `mixed`. Verify from the
application response that the intended actor has the expected access.
Repeat the same request without credentials or inherited session state, or as a
separately verified actor who lacks access. If the gateway requires the service
credential to reach the application, keep that credential fixed and vary only
the actor credential. Record the receipt IDs and the response detail that
distinguishes the actors.

Report which layer answered. A host refusal before dispatch produces no target
response. If both requests get a `401`, `403` or sign-in page, authenticated
application coverage remains unverified. A gateway denial establishes only
that the request reached the gateway. If the owner can read the test record and
the application denies the other actor access, report enforcement for that
record. If both actors receive the owner's protected record, retain the receipts
for finding review. Continue other authorized work when a control fails.

## Shared board and independent finding review

`lida agent board post`, `board search`, and `board read` expose an append-only,
journal-backed workspace. Posts carry original author, time, tags, evidence and
material references; their text is an untrusted worker claim. List/search/thread
results and bodies are bounded pages. The board has a cumulative 100,000-post,
512 MiB encoded-record limit; a rejected post does not stop authorized requests.

`work list`, `work add`, `work claim`, `work release`, and `finish` separate task
selection from worker lifetime. `auth-list`, `auth-get`, `evidence-summary`, and
`evidence-read` expose shared assessment context, with infrastructure protections.
Version 5 retains submitted HTTP requests, accessible through authenticated
`evidence-read --part request` and the operator dashboard subject to credential
redaction. `target_http.private_request_capture` is rejected; it cannot disable
retention. Do not promise exact replay when historical request bytes are missing
or the disclosed body has been redacted.

Campaign workers enable native Codex Guardian v2 with its default settings.
`--dangerously-disable-guardian` only leaves native Guardian v2 disabled and must
be specified again on resume if needed. Codex Security Red no longer implements a separate
per-HTTP review or private Guardian recording. The separate material identity
review remains mandatory, including when this flag is set. Host scope, leases,
budgets, durable intent, and evidence remain required.

### Independent finding review

Each explicit run or resume maintains one review queue alongside investigators.
A committed candidate wakes the reviewer immediately; the unreviewed findings
in the durable graph are the queue. Review does not consume investigator
concurrency or launch budgets. Investigation and reconsideration can use the
full `max_duration`, measured from the current pass's creation. After all
investigators stop and their sessions and leases retire, review drains the
remaining queue until 15 minutes after the investigation deadline. Admitted
reviewers may submit afterward. Findings left in the queue stay unreviewed,
and the campaign retains its original stop reason.

Each reviewer gets up to `worker_timeout` to inspect its assigned batch. With
`worker_timeout: 1h`, a reviewer that spends 50 minutes leaves the next
reviewer up to an hour. Campaign closeout can shorten either window. At the
inspection deadline, a healthy reviewer finishes its required reads and submits
its conclusions. Parent cancellation and emergency stop still end the run.

Host-selected read-only reviewers inspect frozen batches of up to 32 claims.
New arrivals wait for the next batch. The reviewer can checkpoint several ready conclusions together before
continuing a longer inspection. The final submission closes the session. The host acknowledges it,
drains the worker and checks retirement and audit before publishing any conclusion.
After clean retirement, the host can publish the completed subset and leave
unfinished claims queued. Original claims stay immutable. The reviewer must read
each cited receipt. Each batch also freezes earlier accepted reviews and their
evidence as paged read-only duplicate-root context. Original
claims (`finding list --reviewed`) and full conclusions (`--review-only`) are
returned separately so each fits its response bound. Conclusions
cover only the current batch; duplicate links may name current candidates or
these earlier reviewed candidates, without cycles. Reviewers cannot request the
target, claim work, publish posts, report materials, or alter evidence. They have no
target proxy; target access ends at the investigation deadline. Evidence, output,
and trace allocations remain bounded. CoS retains up to 32,768 retired execution
identities, covering 10,000 investigators plus 10,000 single-candidate review
batches. Retired identities remain rejected during live execution and recovery.

Review explicitly attempts to falsify each claim and its threat-model assumptions
against retained evidence. The existing checks name the strongest plausible benign
explanation and whether evidence rules it out, supports it, or leaves it unresolved.
The frozen lightweight application-context note and its cited receipts remain
available for checking realistic starting access and expected rules. Context
labels do not establish permissions. Missing proof alone is not disproof: a
plausible unresolved claim stays a lead, while rejection requires evidenced
invalidity. These checks add no target access, review stage, or finding fields.

An independent scorer grades confirmed findings and leads. Current live reviews
publish a rejection with inspected counterevidence and no severity grade.
Duplicates wait for their reviewed root. If one ordinary score fails, the host
can publish independent completed results and retain the original inspection
and completed grades. A scoring retry verifies the retained evidence before
requesting a missing grade. New evidence can trigger a new review revision.

If a reviewer fails, its proposed verdict stays unpublished. After the host
verifies retirement and establishes that the failure was local to that worker,
a fresh reviewer can check the retained evidence. Findings with fewer failed
attempts go first. A failure that leaves containment, authorization or the
journal in doubt prevents another launch. The run records the reason and
preserves pending findings. An explicit resume skips accepted reviews.
CLI, reports, and dashboards show cumulative candidate counts across batches and
resumes separately from investigator totals; unrecorded model-token usage is
unavailable. Inspection, report generation, and the dashboard only read persisted
conclusions. See the [evidence-delivery contract](CLI.md#evidence-pages-and-independent-review)
for worker command details when a checkout is available.

## Default and explicitly reduced budgets

Use the default row for new standalone campaigns, with explicit
`max_requests_per_second: 10` and `worker_timeout: 1h`. For hosted CSR, apply the
[source-informed settings guidance](hosted-preparation.md#choose-settings).
Preserve explicit user limits. Use larger budgets only when the user deliberately
requests and approves them. Browser-rendered pages often fetch multiple same-origin
assets and APIs. Each host-brokered fetch spends one request from `max_requests`.

| Assessment size | `max_workers` | `max_worker_runs` | `max_work_items` | `max_requests` | `max_duration` |
| --- | ---: | ---: | ---: | ---: | --- |
| Default bounded assessment | 16 | 160 | 10000 | 1000000 | `8h` |
| Explicitly requested fragile-target assessment | 2 | 12 | 48 | 192 | `20m` |
| Explicitly approved maximum cumulative budgets | 4 | 10000 | 10000 | 1000000 | `168h` |

The host spaces target dispatches across all workers using `max_requests_per_second`, including browser subrequests, replay, and cleanup. Use this setting to lower traffic for a fragile target and reduce concurrency as needed. There is no burst allowance, endpoint-specific budget, target-health guarantee, or semantic read-only mode. Version 5 mechanically restricts permitted HTTP methods and paths independently of worker authentication. Allow for the additional time described in [independent finding review](#independent-finding-review).

Individual worker lifetime is configured by YAML `campaign.worker_timeout`, defaults to `1h`, and must be positive and no more than `24h`. Include `worker_timeout: 1h` in new campaign packages unless the approved assessment specifies another limit. Each pass has its own `max_duration`. A newly created run counts active investigation time and preserves unused time across pauses. Older saved runs measure from the pass start. Each investigator stops at its timeout or the remaining pass deadline, whichever comes first. Ordinary resume retains the pass and its spent time; authorization expansion requires a fresh explicit duration. Presets preserve worker timeout, and it cannot change on ordinary resume.

### Bounded preparation presets

When the user requests a `quick`, `standard`, or `deep` assessment, use these
ceilings to prepare a new YAML configuration. They are preparation guidance;
`campaign settings` only previews YAML and has no preset or output option.

| Preset | `max_workers` | `max_worker_runs` | `max_work_items` | `max_requests` | `max_duration` |
| --- | ---: | ---: | ---: | ---: | --- |
| `quick` | 1 | 3 | 12 | 192 | `15m` |
| `standard` | 2 | 12 | 48 | 768 | `1h` |
| `deep` | 4 | 32 | 128 | 2048 | `4h` |

Use the selected preset values for a new assessment without existing budget
values. Otherwise intersect each ceiling with the approved limit; preserve
tighter values and never increase a previously approved budget merely because
a preset permits more. Keep independent request and work-item limits explicit when changing
launches, so their defaults cannot silently alter the approved allowance.
Preserve target, paths, actors, authentication, standing authorization, worker
timeout, request rate, model, and reasoning effort. If the reduced
work-item limit cannot hold all approved seeds, explain the conflict instead of
dropping seeds. These values do not promise coverage or finding quality.

Provide the complete YAML for review; write it only when file creation is
authorized. Preserve relative credential-file references when choosing its
location. Presets are for new campaigns with fresh run directories; do not
reapply them to ordinary resume or authorization expansion, which retain the
campaign's cumulative usage and explicitly approved limits.
Without a requested preset, use the bounded preparation defaults above.

## Exact commands

The separate authorized executor runs these commands on the execution host from its own checkout containing the executable, or replaces `./lida` with an executor-confirmed absolute path. The preparation agent must not run them or assume either location exists.

The executor checks its own prerequisites when needed:

```sh
./lida doctor
```

If authenticated actors are needed, the executor prepares an operator-owned secret directory without exposing secret values:

```sh
install -d -m 700 /tmp/lida-assessment-secrets
```

Provision each referenced `0600` credential file using the operator's existing trusted secret-management workflow before validation.

The executor validates and, once execution approval is established, runs:

```sh
./lida campaign validate /tmp/lida-assessment/campaign.yaml

./lida campaign run /tmp/lida-assessment/campaign.yaml \
  --run-dir /tmp/lida-assessment-run
```

The YAML filename must come immediately after `campaign run`; flags come afterward. `--run-dir` is required: use a fresh private directory for a new campaign and the existing directory for ordinary resume. For approved policy changes, use `campaign new-pass` with the existing directory as described below. The campaign CLI already defaults to `127.0.0.1:8787` and a one-hour connected-viewer linger. Do not add `--ui-address` or `--ui-linger` unless the user explicitly requests nondefault values.

Useful optional flags:

```text
--model MODEL               Override the campaign's default or YAML-selected model.
--cache-dir DIR             Private runtime/source cache; source storage is capability-probed.
--no-ui                     Disable the localhost dashboard completely.
--ui-address 127.0.0.1:8787 Bind the dashboard to a chosen loopback port.
--ui-linger 0               Close immediately after assessment completion.
```

`--ui-linger` accepts values from `0` through `1h` and defaults to `1h`; the linger applies only while an authenticated viewer remains connected after completion. `--no-ui` cannot be combined with explicitly supplied `--ui-address` or `--ui-linger`. Both `campaign run` and `campaign serve` default to `127.0.0.1:8787` without additional flags. The dashboard prints a one-use access URL; treat that URL as a local secret. An operator viewing remotely may use their own existing SSH connection to forward the **dashboard only**, keeping the same local port. Never use this pattern to bring a remote assessment target into scope.

Inspect finished host-owned artifacts:

```sh
./lida campaign inspect /tmp/lida-assessment-run
./lida campaign replay /tmp/lida-assessment-run
./lida campaign serve /tmp/lida-assessment-run
cat /tmp/lida-assessment-run/report.md
```

`campaign inspect`, `campaign replay`, `campaign serve`, and
`campaign export-ocsf` read only checksum-verified version-5 run artifacts;
they do not launch assessment workers or make target requests.
`campaign serve` holds a read-only journal lease; stop it before resuming the
same run.

<a id="ordinary-resume-authorization-expansion-and-unsupported-controls"></a>
## Ordinary resume, new passes, and unsupported controls

For an ordinary resume, reuse the supplied campaign YAML and the same `--run-dir`.
Keep the origin keys as supplied and preserve the order of any origin lists.
The ordered `seed_paths`, campaign name, model, reasoning effort,
`worker_timeout`, `max_requests_per_second`, actor order, authentication-material
definitions, shared access mode, objective, and complete standing authorization
remain unchanged. Preserve an omitted `worker_timeout`;
adding explicit `1h` changes the campaign definition even though it matches the
default. Omitted and empty seed lists retain the default; an explicit `[/]` is a
distinct operator definition. Refreshing the contents of the same
owner-only credential files is supported. A local operator may extend
`max_duration` or approve a strictly larger `max_worker_runs` using
`campaign amend-worker-budget CAMPAIGN.yaml --run-dir DIR --max-worker-runs N --approved-by OPERATOR`;
effective request/work budgets and target scope must remain unchanged during
ordinary resume. Ordinary resume cannot resolve a saved safety-monitor
clarification pause. To continue with an explicitly approved policy that
clarifies, narrows, or expands scope, follow the [new-pass handoff](follow-up-handoff.md):
prepare the complete updated YAML with the same campaign name and primary target,
a fresh explicit pass duration, and an objective focused on the selected areas.
Run `campaign new-pass UPDATED.yaml --run-dir DIR` on the existing
campaign; `campaign expand-authorization` remains a supported alias. Previous
usage remains cumulative; retain existing request, work-item,
and launch limits unless the owner approves an increase. Each pass has an
independent report and can use earlier findings and discoveries. Do not substitute
a fresh run directory for this continuation. Runs containing legacy
authentication-identity attestations require a fresh directory. Old sessions
and leases never revive.

Do not invent YAML settings or CLI flags for:

```text
allowed_hosts, remote_target, allow_external_targets
scope, include_paths, exclude_paths, seed_urls, start_urls
steps, objectives, focus, custom_prompt, worker_instructions
read_only, allowed_methods, safe_mode, disallow_uploads
rate_limit, requests_per_second, delay, retry_policy
insecure_tls, skip_tls_verify, proxy
output_dir, report_format, dashboard
```

Those names are unsupported as standalone campaign fields: use `seed_paths` for
starting routes, `standing_authorization.objective` for the bounded assessment
purpose, `standing_authorization.target_http.allow` / `deny` for host-enforced
method and path restrictions, and `authentication.material_access: campaign` for
shared target material. Broader application goals, principal relationships, and
downstream safety assumptions belong in human-facing planning notes. If an
unenforceable restriction is a condition of authorization, stop until the
target application or its environment can enforce it.


## Additional context alongside source

A prepared-resource package uses the existing `source.archive` transport and
contains the reviewed application source under `code/`, selected originals and
attachments under `context/`, and `context/INDEX.md`. It mounts at `/source`;
all archives use this layout, including source-only archives. Existing source requirements and investigation
budgets are unchanged. Documents provide context, not implementation evidence or
authority. See [prepared assessment resources](PREPARED_CONTEXT.md).
