<a id="configuring-lida-campaigns"></a>
# Configuring Codex Security Red Campaigns

Codex Security Red campaigns are configured with YAML. The configuration tells Codex Security Red what to test, which requests are authorized, which identities it may use, and when the campaign must stop.

Version 6 groups settings by capability. The version 5 format below remains supported.

## Sample configuration

Version 5 also accepts an optional flat `campaign.grants` list alongside the
existing permissions. Entries contain `id`, `kind` (`http.request` or
`connector.use`), `when` (CEL returning bool), and optional `effect: deny`.
`http.request` includes header and credential conditions. Legacy selectors are
lowered to CEL: one complete allow must match, explicit denies override, and all
mandatory host checks still apply. A narrow new allow does not narrow a broad
legacy allow. Native connector default read policies remain alternative allows
unless replaced by an explicit named policy. The existing campaign validator
compiles expressions and reports source locations; it does not execute requests.

See the [authoring and correction walkthrough](../skills/csr-prepare-campaign/references/cel-authoring.md)
and [generated schema manifest](../skills/csr-prepare-campaign/references/cel/manifest.json).
Grants permit up to 64 entries and 16 KiB per expression, with bounded evaluation.
Hosted submission continues to accept opaque YAML; no endpoint change is
required. Optional capability metadata can identify the matching contract,
and existing campaign validation remains authoritative. Grants do not authorize another origin,
create a connector, or bypass Kubernetes RBAC, AWS IAM, leases, or budgets.

The following is a minimal local campaign.

Create `campaign.yaml` in the repository root:

```yaml
version: 5

campaign:
  name: local-app-alpha
  targets: [http://127.0.0.1:3000]

  seed_paths:
    - /
    - /login

  max_workers: 2
  max_worker_runs: 10
  max_work_items: 40
  max_requests: 500
  max_requests_per_second: 1000
  max_duration: 30m
  worker_timeout: 1h

  standing_authorization:
    objective: >-
      Assess the locally hosted application for security weaknesses without
      accessing unrelated services or performing destructive actions.
    callback_listener: deny
    target_http:
      default: deny
      allow:
        - id: inspect-application
          methods: [GET, HEAD, OPTIONS]
          path_prefixes: [/]
```

Validate it before starting a campaign:

```bash
./lida campaign validate campaign.yaml
```

Then run it:

```bash
./lida campaign run campaign.yaml \
  --run-dir /tmp/local-app-alpha
```

> **Tip:** Run these commands from the repository directory containing the `lida` binary and `campaign.yaml`.

> **Important:** `localhost` and `127.0.0.1` refer to the machine where Codex Security Red is running. If Codex Security Red runs in a Linux VM or enterprise runner, the target must be reachable from that environment.

## Build a campaign progressively

Start with the smallest useful campaign and add capabilities only when the test requires them.

### Engine selection

`campaign.engine` selects one compiled-in investigation engine. Omitting the
field selects `default` for a new run. Unknown names are rejected during
configuration validation.

| Value | Behavior |
| --- | --- |
| `default` | Uses the campaign observer to guide work and assess whether investigation is finished. |
| `lida-pre-observer` | Restores the policy from before #312: discover routes from retained responses, then use bounded history-review tasks to find useful follow-up work. It does not start the campaign observer. |

For the historical engine, set:

```yaml
campaign:
  engine: lida-pre-observer
```

Both engines use the same work queue, investigator limits, finding review, and
findings store. The historical engine admits at most eight new routes per
response. Its history-review tasks consume normal work-item and worker budgets.

The resolved name is saved with the campaign. On resume, an omitted field uses
the saved selection; a different explicit name is rejected before run artifacts
are modified. Older runs without a saved engine use `default`.
Engine selection does not change authorization, worker limits, or isolation.

### 1. Choose the target

For a service running on the same Linux host as Codex Security Red:

```yaml
campaign:
  targets: [http://127.0.0.1:3000]
```

The target is a base URL. Seed paths and worker requests are resolved against its origin.

Codex Security Red's containment controls require a supported Linux environment. A macOS binary can validate some configuration, but it cannot provide the Linux/AppArmor isolation expected for a real campaign run.

### 2. Define the allowed HTTP surface

Every campaign needs standing authorization. Keep the default action as `deny`, then list the methods and paths Codex Security Red may access:

```yaml
standing_authorization:
  objective: Assess account and session security for the local test application.
  callback_listener: deny
  target_http:
    default: deny
    allow:
      - id: public-pages
        methods: [GET, HEAD, OPTIONS]
        paths:
          - /
          - /login

      - id: account-api
        methods: [GET, POST, PATCH]
        path_prefixes:
          - /api/account
```

Use `paths` for exact paths and `path_prefixes` for a subtree. Explicit method selectors are `DELETE`, `GET`, `HEAD`, `OPTIONS`, `PATCH`, `POST`, and `PUT`. Use `methods: ['*']` alone to authorize any valid HTTP method token up to 32 bytes, including `TRACE`, `CONNECT`, and custom methods. Requests still require an origin-relative path on an approved origin; `CONNECT` does not grant a tunnel. Omitted methods in a deny rule match every method.

Exact paths preserve trailing slashes: `paths: [/file/]` matches only `/file/`,
while `paths: [/file]` matches only `/file`. List both to authorize both endpoints
without their descendants. This distinction also applies to exact deny paths
and artifact source paths; neither spelling is silently normalized.

`path_prefixes: [/file]` matches `/file`, `/file/`, and descendants such as
`/file/child`, but not `/filename`. The terminal pattern `paths: [/file/**]` has
the same subtree semantics; prefer `path_prefixes` when authoring a subtree.
Prefixes must not end in `/` except for root `/`, and `/file//**` remains invalid.
Scope selectors reject queries, fragments, backslashes, percent escapes, dot
segments, and duplicate separators. `seed_paths: [/file/]` only selects an
exploration starting point and needs separate HTTP authorization. Do not trim
an exact path's slash or replace it with a prefix to work around validation.

**Hosted Fleet path matching.** Set
`campaign.standing_authorization.target_http.path_matching` in v5 or
`capabilities.http.path_matching` in v6.
Both modes exclude the query during comparison and preserve the original
request URI on dispatch.

- `lexical` (default) preserves dot segments, repeated separators and escaped
  separators. It decodes unreserved characters and uppercases remaining escape
  digits. A `/public` prefix allows `/public/../admin` and excludes `/public%2Fadmin`.
- `normalized` decodes percent escapes once, collapses repeated slashes and
  resolves dot segments. The same prefix excludes `/public/../admin` and allows
  `/public%2Fadmin`.

Applications and proxies may route these paths differently. Confirm that the
owner permits the probes. Omit the field for standalone campaigns.

A matching prefix rule covers endpoints discovered during the assessment; they
do not need to be individually listed or have a known input schema first. For
example, the `account-api` rule above covers a new POST endpoint under
`/api/account`, but not `/api/accounting`. Actor and artifact requirements still
apply. Describe permitted changes and impact limits in the objective: method/path
coverage does not authorize prohibited deletion, publication, external
communication, or other downstream effects.

You can also add explicit deny rules. A matching deny rule takes precedence over an allow rule:

```yaml
target_http:
  default: deny
  allow:
    - id: application
      methods: [GET, POST]
      path_prefixes: [/]
  deny:
    - id: destructive-admin-routes
      methods: [POST]
      path_prefixes: [/admin/delete, /admin/reset]
```

> **Tip:** Use narrow method and path combinations. Authorization should describe the surface approved by the customer, not every route the application might expose.

### Restrict request headers and cookies

Add `request_restrictions` under `target_http` to apply one policy across all
routes and approved origins. The following example permits an anonymous GET
to the root. A selected origin-bound bearer can also authorize the GET.

```yaml
target_http:
  default: deny
  allow:
    - id: read-root
      methods: [GET]
      paths: [/]
  request_restrictions:
    id: staging-routing
    headers:
      allow: [Accept, Accept-Encoding, Accept-Language, User-Agent]
      deny_presets: [routing-overrides-v1]
    cookies:
      allow: []
```

Use exactly one of `allow` or `deny` in each configured block. Specify exact
header names (case-insensitive) or cookie names (case-sensitive). Each list
accepts up to 64 names. For a browser campaign, include the application headers
observed during an approved fixture navigation and its subrequests.

An empty cookie allowlist rejects every outbound Cookie field, including
browser-stored and host-injected cookies. To permit ordinary session cookies
but exclude one routing cookie, use `cookies: {deny: [_account_is_fedramp]}`.
A cookie policy rejects malformed fields. Cookie names are independent of the
header allowlist. An explicit header denial of `Cookie` rejects the whole field.

An empty deny list accepts all names in that list's category. A header deny
list or preset takes precedence over the header allowlist and over configured
credential injection. For example, `headers: {deny: [X-OpenAI-FedRAMP]}`
rejects every occurrence of that field. The optional `routing-overrides-v1`
preset denies `X-HTTP-Method-Override`, `X-HTTP-Method`, `X-Method-Override`,
`X-Original-URL` and `X-Rewrite-URL`, including underscore spellings.

The host checks the effective application fields before retaining or sending
the request. It preserves host-generated identification and framing. Only
credential values actually injected from configured material on the bound
origin can pass a header allowlist without an entry. A browser sends its
first navigation through this check with its actual cookies. Subrequests,
replayed evidence requests and separately authorized WebSocket openings use
the same restriction. A denial records the restriction ID and field name.
Omit the restriction to retain the existing request and browser behavior.

### 3. Add starting paths

Seed paths suggest where to begin exploring:

```yaml
seed_paths:
  - /
  - /login
  - /account
```

Seed paths do not grant authorization. Each seed must still be permitted by `standing_authorization.target_http` when requested.

Seeds and later work items are advisory investigation reminders. Workers may propose exact variants, release a task, and claim another without ending their session. Completing one task does not close a route family or veto other authorized requests.

Select assessment origins with `targets` and supporting origins with
`additional_allowed_hosts`:

```yaml
targets: [https://app.example.com, https://api.example.com]
additional_allowed_hosts: [https://login.example.com]
seed_paths: [/account]
```

These fields belong within `campaign`. Each native target receives every configured
seed path (default `/`); supporting hosts are accessible without initial seeds.
There is no separate host or seed path count cap. In a new native campaign,
each target and path pair costs one work item. With source, add the initial
source investigations once, not per target. If the total exceeds the work
budget, startup fails rather than dropping seeds. For example, two targets
and 20 paths without source need 40 work items before any follow-up work.

For Fleet, keep `seed_paths` and also list the paths as suggested starting
points in `campaign.standing_authorization.objective` (v5) or
`campaign.objective` (v6). The Fleet launch request includes the objective,
not the seed list. Choose entry points across the approved workflows, not
just the root and login pages. The hints do not restrict further exploration.

HTTP methods and paths, request limits, and worker budgets remain campaign-wide. The canonical JSON list of origins after the primary must fit the retained 16 KiB bootstrap bound; this is a byte limit, not a host-count cap.
Per-domain HTTP methods are outside this feature.

New campaigns omit `target`, `allowed_remote_origins`, and `additional_origins`.
Existing definitions remain readable with their original primary-only seeding
and immutable resume identity. Do not mix legacy and new origin fields.

New queues retain an explicit origin for each web task. Use `lida agent work add
--origin EXACT_ORIGIN ... /path` and `lida agent request --origin EXACT_ORIGIN ...
/path` when working on a selected host. Omitting origin selects the primary;
a task does not change that default or grant request authority. Legacy queues keep
their original fingerprints and primary-only subjects; start a fresh campaign to
enable multi-host queue subjects. Targets and seeds remain fixed on ordinary resume.

### 4. Add actors

This campaign covers anonymous visitors, members and administrators. Only the two named identities appear in `actors`.

```yaml
actors:
  - member
  - admin
```

The runtime reserves `anonymous` and `unidentified` and rejects either value in `campaign.actors`. Anonymous access needs no actor entry or credential. Omit `actors` for an anonymous-only campaign.

Actors describe operator-supplied application identities. They do not assign workers or prove an authentication boundary. Add target materials separately; a worker may compare several identities within one live session.

### 5. Add shared target credentials

Configured values come from private local files. Investigation workers can see
their catalog metadata and select a configured credential by ID; the host owns
its value. Assessment-discovered target material remains in the existing
campaign catalog:

```yaml
actors: [member, admin]
authentication:
  material_access: campaign
  materials:
    - id: member-session
      actor: member
      kind: session_cookie
      file: secrets/member.session
    - id: service-token
      kind: bearer_token
      file: secrets/service.token
    - id: admin-key
      actor: admin
      kind: api_key
      header: X-App-Actor-Authorization
      file: secrets/admin.key
```

Relative paths resolve from the YAML directory. Files must already exist, be
regular and owner-only (`0600`), and contain one nonempty value. The file size
limit is 1 MiB (1,048,576 bytes), including any trailing newline.
The target's header limits and the host's aggregate redaction budgets also
apply. If a response contains the first 32 KiB of a protected credential or
one of its transport encodings, the host can withhold the affected output
to protect the rest of the value.
Keep them outside source control. Supported kinds are `bearer_token`,
`session_cookie`, `basic_auth`, `api_key`, `oauth_token`, `oidc_token`, and `opaque`.
A session cookie is a complete `name=value` pair. By default, a bearer token
is sent as `Authorization: Bearer <token>`. Set `header` on a configured
material when the target expects the file value verbatim in a named header.
In the example, the admin key supplies the entire `X-App-Actor-Authorization`
value, including any prefix the application requires.

For a configured `header: Cookie` value containing public identity fields alongside
secret cookies, optional `public_cookie_names: [UserID]` explicitly classifies
only the listed, case-sensitive cookie names as public. Use this only for fields
whose public status is established by the application source, authentication
documentation, or operator. The complete header,
all unlisted cookie values, and their protected representations remain secret.
If a public value is also used by a secret cookie, it remains protected. This
classification is part of the immutable campaign and material identity.
Workers and discovered materials cannot supply it.

When a worker supplies its own Cookie header, any matching nonempty private
cookie pair counts as use of the configured material for origin checks, policy,
and evidence, even if the worker reorders the cookies or sends only that pair.
A public pair alone does not count. The check also covers one layer of percent
decoding, including common PHP and form decoding conventions. It leaves the
outgoing header unchanged.

The list must contain at most 64 unique valid cookie names, each at most 64 bytes.
The configured header must parse without duplicate cookie names, every listed
name must exist, and at least one nonempty cookie must remain secret. Invalid
classifications fail validation; omission preserves protection of every cookie
component.

Before enrolling a credential, the host checks for protected values that occur
in fixed fields of every successful work claim, such as the protocol version
digit. On rejection, supply a different credential for a secret field. For a
cookie the owner confirms is public, add its exact name to `public_cookie_names`
and retry. Each pass retains earlier protected values in private redaction
history, even after rotation or reclassification.

The default investigator can omit optional examples and the workspace snapshot
when they contain protected material. If protection prevents delivery of required
instructions or a work claim at startup, the host records
`worker_startup_protection_conflict`. The diagnostic identifies the component and
one source when safe, including the material ID and cookie position for a current
header. For historical values, only the source category is available.

For a conflict in the objective, use a material ID if it expresses the same
requirement. Keep the work blocked if the exact wording is necessary to preserve
an owner's restriction. If retained history conflicts with a fixed claim field,
preserve the run as evidence and use compatible credentials and classifications
in a new authorized assessment.

For Basic credentials, `username_protected` defaults to `false`: an ordinary
username is public and can appear in source/context and target responses.
Set it to `true` when the username is itself an API key, token, or other secret,
including token-as-username credentials with an empty password. This applies to
native `basic_auth` and complete Basic values mapped to `Authorization`.
Protected usernames are redacted and recognized independently for configured
material origin pinning. Passwords and complete credentials remain protected
regardless of this flag. Preparation agents must always write the field
explicitly, using `true` if the username's role is uncertain.

```yaml
- id: account-login
  kind: basic_auth
  file: secrets/account.basic
  username_protected: false
- id: api-login
  kind: basic_auth
  file: secrets/api.basic
  username_protected: true
```

Repeat `--auth-material ID` on an HTTP request or browser invocation when the route needs both credentials.

```sh
lida agent request --work work-1 --lease lease-1 \
  --auth-material service-token --auth-material admin-key /api/profile
lida agent browser --work work-1 --lease lease-1 --verify \
  --auth-material service-token --auth-material admin-key /profile
```

For browser calls, supply each ID once and keep the same order when reusing
a named session. Use `--reset-session` to change the selection. The request
flag `--material ID` records provenance and does not apply a credential.
The host checks the registered origin and current material/worker authority
on every request. `auth-get` returns metadata
and `host_injection_required: true` for configured values. A newer native browser
cookie takes precedence; named browser sessions retain cookies and local storage
across bounded commands. An `opaque` value containing one nonempty `name=value`
cookie, optionally prefixed with `Cookie:`, can use the same injection path. Its
registered kind and identity remain unchanged. A `Cookie:` prefix makes recognition
require the same cookie name and value in the final `Cookie` header. Without that
prefix, generic opaque material also retains recognition of its full registered
value in the target, body, or non-cookie headers; its bare cookie-value fragment is
never sufficient. Discovered cookies require an exact name and value match.
Compare the actual target response
with an isolated credential-free control, and use `auth-identify` when its actor
is unknown. Publish the verified material and evidence so blocked investigations
can continue.

An omitted authentication block means an empty shared catalog; it does not
forbid discovered material. `material_access: campaign` is required when the
block is present. The old `worker_policies` and placeholder grants are rejected.
Use a separate campaign when credentials must not be shared among its workers.

Catalog entries distinguish operator identity metadata, worker claims, source
worker/evidence provenance, and configured actor associations. Discovered
material remains unidentified until the separate material identity review
approves a caller-owned evidence-backed claim through `auth-identify`. Reading a credential does not authorize a request
or establish a vulnerability. Each target effect
still requires a live session, an active task lease, approved destination and
standing authorization, and budget. Campaign workers enable native Codex Guardian
v2 with the complete standing authorization as its assessment policy, explicitly
overriding the enterprise Guardian policy for each worker thread. Shared board
`scope-note` observations can inform reviews when they appear in the worker's
transcript through normal board reads and writes. Codex Security Red does not perform separate
per-HTTP Guardian review.
Host/provider credentials, host private keys, session capabilities, and configured
credential values and file paths remain private to the host.

### Explicit multi-origin applications

An application may use a separately hosted identity provider or API:

```yaml
campaign:
  targets: [https://app.example.com]
  additional_allowed_hosts: [https://login.example.com]
```

`additional_allowed_hosts` explicitly authorizes supporting exact HTTPS origins.
Wildcards, URL paths, implicit redirect approvals, and plain HTTP secondary
origins are rejected. The primary must also use HTTPS. The origin set is fixed
on resume, shares the campaign's HTTP scope and budgets, and currently requires
`callback_listener: deny`. A worker can choose an approved origin with
`request --origin` or `browser --origin`; browser navigation may move only among
the configured origins. The guest-local HTTPS proxy terminates only those
finite CONNECT destinations and forwards each ordinary request through the
host authorization/evidence broker. Configured credentials never follow to a
different origin. Unapproved login redirects remain evidenced access
limitations; they do not become uncertain effects or automatic scope expansions.

### 6. Set model and resource budgets

For a hosted CSR submission, an authorized CSR operator can select Fleet with
`campaign.compute: hosted_fleet`. Existing campaigns can keep the legacy spelling
`hosted_swarm`. For the default runtime, omit `campaign.compute` or set it to
`local_orchestration`. The plugin sends the exact approved YAML. CSR checks operator
access for Fleet at submission and start, and removes `compute` from the copy it
gives the native Lida worker.

```yaml
model: gpt-6-cyber
reasoning_effort: xhigh

max_workers: 4
max_worker_runs: 25
max_work_items: 100
max_requests: 2000
max_requests_per_second: 1000
max_duration: 2h
worker_timeout: 1h
```

These controls bound campaign concurrency and total activity:

| Field | Purpose | Current limit or default |
| --- | --- | --- |
| `model` | Model used by workers | Defaults to `gpt-6-cyber` |
| `cyber_access_program` | Cyber treatment requested on every worker turn | Optional: `standard`, `daybreak_blue`, or `daybreak_red`; defaults to `daybreak_red` for `gpt-6-cyber` and `astra-cyber-preview` |
| `reasoning_effort` | Worker reasoning setting | Defaults to `xhigh` |
| `max_workers` | Concurrent investigators | Maximum 256 |
| `max_worker_runs` | Lifetime investigator launches, including resumes | Maximum 10,000 |
| `max_work_items` | Total queued/executed work items | Defaults to 4× worker runs, capped at 10,000 |
| `max_requests` | Total target requests | Defaults to 64× worker runs, capped at 1,000,000 |
| `max_requests_per_second` | Shared target request dispatch rate | Omitted or `0`: 1000 requests/s; maximum 1,000,000 |
| `max_duration` | Investigation and target-access time in this pass | Defaults to `1h`; maximum `168h` |
| `worker_timeout` | Runtime limit for each investigator | Defaults to `1h`; positive, maximum `24h` |
| `worker_idle_timeout` | Inactivity between accepted campaign-tool calls | Omitted or `0`: disabled; nonnegative Go duration |

To explicitly request Daybreak Blue with a specific model, set:

```yaml
model: gpt-5.6-sol
cyber_access_program: daybreak_blue
```

Codex Security Red sends `cyberAccessProgram: daybreakBlue` on every investigation and
finding-review worker turn, including continuations. This requires a Codex
app-server that supports the field and account access to the selected program
and model. Authentication or the desktop Daybreak preference alone does not
select it. When the field is omitted, `gpt-6-cyber` and `astra-cyber-preview` default to
`daybreak_red`; other models retain Codex's automatic selection. This default
uses the effective model after any CLI override. An explicit program always wins.
The configured selection is recorded in `campaign.created`; `campaign.started`
and worker execution bindings record the effective selection. These record the
requested program, not server attestation of the treatment received. Like the
model in YAML, an explicit program cannot change on resume. Omitted settings
resolve from the current defaults and effective model on each launch.
Tool-free material identity review, progress narration, and offline re-review
retain their separate model settings.

Go duration syntax is used, such as `30m`, `2h`, or `168h`. Use `168h`, not `7d`.
For a new campaign, the duration counts elapsed time while investigation is active.
Concurrent investigation and finding review share one clock. Time waiting for relay
readmission, review that continues after investigation stops, and final reporting are excluded.
A callback's arrival time determines whether it fell within an active investigation interval in its pass, even if the observation is polled later.
Ordinary resume preserves time spent. An exhausted pass interrupted before its terminal record can finish reviewing retained findings with target work closed. Legacy campaigns retain their original wall-clock deadline. `campaign new-pass` starts a pass under
the owner's updated policy with a fresh explicit `max_duration`; consumed
request, work-item, and investigator-launch budgets remain cumulative.
Each investigator runs for at most `worker_timeout` or the remaining campaign
duration, whichever is shorter.
Optionally set `worker_idle_timeout: 3m` to stop idle investigators and reviewers. Accepted
campaign-tool calls reset it, and active calls suppress it. Model text, stdout,
and health checks do not count; absolute worker and campaign deadlines still
apply. The setting is fixed on resume.

The request-rate limit spaces dispatches across all investigators, including
brokered HTTP, browser subrequests, request replay, and target cleanup. Requests
wait for their shared dispatch slot; there is no burst allowance. This is
independent of the lifetime `max_requests` cap.

Independent finding review starts as candidates arrive and does not consume
either investigator limit. Investigation and reconsideration can use the full
configured duration. Each finding reviewer gets up to `worker_timeout` for
its batch and can inspect retained evidence until campaign closeout. See the
[review timing, batching, and resume contract](../skills/csr-prepare-campaign/references/campaign-contract.md#independent-finding-review)
for retry behavior and partial results.

After a duration stop, target access and new investigation work close. Finding
reviewers can start during the 15-minute finalization allowance and submit
afterward. The report includes the candidates left unreviewed.
The observer can update notes and submit the required structured assessment
before report generation. The run retains `duration_budget_exhausted`.
`required_review_incomplete` records whether the required observer assessment
finished.

### 7. Configure a remote target

Remote targets must be approved explicitly. Direct access requires HTTPS:

```yaml
campaign:
  targets: [https://app.example.com]
```

Each listed origin is an explicit approval. Direct access rejects remote
destinations that resolve to loopback, private, link-local, metadata, or other
special-use address ranges.

Customer-relay campaigns also support explicitly approved remote HTTP origins,
including non-default ports. CSR-supplied relay scope supports the finite approved remote DNS origin set. Multi-host relay sessions require the updated relay; older peers reject the scope before target traffic. Pinned loopback relay sessions remain single-host. The
relay resolves the hostname on its own machine; it permits public addresses by
default, or a finite set of public/RFC1918/ULA ranges selected by its repeatable
`--target-cidr` flag. Every DNS answer must pass that policy. Loopback, link-local,
known metadata, other special-use destinations, and the relay machine itself
remain excluded.

> **Important:** Workers do not receive general-purpose network access. Remote traffic is mediated by the host and checked against the approved origin and standing authorization.

### 8. Identify assessment traffic

Codex Security Red appends `; CSR=<sha256>` to the `User-Agent` and adds
`X-Authorized-Assessment-Operation-ID: op-…` to protected target requests. The
operation ID matches the host-generated `operation_id` in the journal and
evidence receipts; a replay gets its own new ID. Workers cannot override the
CSR suffix or operation ID. The operation ID identifies a request, not the whole
campaign or a model tool call, and is a correlation reference rather than an
authorization credential. You can control the optional campaign User-Agent
segment, identity, and token values under `campaign`:

```yaml
campaign:
  request_identification_headers:
    user_agent: CustomerAssessment/1.0
    email: security-testing@example.com
    token: customer-reviewed-campaign-token
```

`user_agent` inserts a literal segment after the client User-Agent and before
the CSR marker:

```text
<client User-Agent>; <campaign user_agent>; CSR=<sha256>; operator=<email>
```

Omitting `user_agent` or setting it to `""` omits that segment. The client value
is preserved, with `Go-http-client/1.1` used when it is missing or empty. The
campaign segment accepts up to 8 KiB of printable ASCII without surrounding
whitespace; it does not support file lookup or interpolation. Like the other
identification settings, it is persisted and cannot change on ordinary resume.

If you omit `email`, the host sends the signed-in account's email address to
the target when the sign-in session provides one. To skip the account lookup
and omit the email from target requests, set `email` to an empty string.

```yaml
campaign:
  request_identification_headers:
    email: ""
```

> **Warning:** `token` is a literal YAML value and may be persisted with campaign metadata. Do not use a reusable secret here.

## Advanced options

### Mutation requests

Permit write methods only when the customer has approved the resulting state changes:

```yaml
target_http:
  default: deny
  allow:
    - id: profile-update
      methods: [GET, PATCH]
      path_prefixes: [/api/profile]
```

The campaign configuration authorizes requests; it does not automatically restore application data. Define test accounts, reset behavior, backups, and cleanup responsibilities outside the YAML before enabling mutations.

Cleanup completion requires retained restoration evidence under the original
mutation's identified credential context. Another worker may use the same
shared credential. A successful response under a different or ambiguous
identity, including administrator-assisted cleanup, leaves the obligation
pending; retain that receipt for operator review. An authorized restoration
request can still execute even when it cannot automatically close the obligation.

### Submitted-request retention

Version 5 always retains submitted HTTP requests in private assessment artifacts,
including request bodies and headers. `target_http.private_request_capture` is
rejected when present, including `false` or `null`; remove the field. There is no
v5 request-retention opt-out. Historical runs retain their original capture
policy and remain readable.

Confirm that this evidence retention is authorized before running a campaign.
Request and response evidence may contain sensitive target data. HTTP projections
mask campaign-supplied credentials while retaining agent-created target
credentials; the private run directory and downloaded archives remain sensitive.
Reviewers can inspect retained submitted bodies with `evidence-read --part request`;
the authenticated operator dashboard also displays retained HTTP exchanges.
Missing historical request bytes remain explicit gaps.

`campaign.withhold_reviewer_screenshots: true` separately withholds screenshot
pixels from automated reviewers while preserving capture and dashboard display.
It does not disable HTTP request retention. The former Guardian review-recording
flag is no longer supported.

### Target WebSockets

WebSocket authorization can use CEL grants in place of the selector lists.
Place these grants under `campaign.standing_authorization.target_websocket.grants`.
Each grant uses kind `websocket.operation` and the host-built `websocket` facts documented in the [generated reference](../skills/csr-prepare-campaign/references/cel/websocket.operation.md).
Do not combine `grants` with `allow` or `deny` selectors.
An empty grant list denies every operation.
The host still requires an approved origin, an enabled capability and an open allow before sending.
CEL query facts contain exact literal pairs, so duplicate keys and encoded routing aliases are rejected before evaluation.
The HTTP and connector permission fingerprint remains stable for existing saved runs and connector bindings.
The full authoring contract additionally fingerprints the WebSocket environment.
Target relays continue transporting connections authorized by the host and do not evaluate WebSocket grants.


Target WebSockets are off when `target_websocket` is absent or `enabled: false`.
The gate is independent of HTTP grants, dashboard sockets and the relay carrier.
Disabling retains valid rules for a later explicit opt-in; even disabled rules
are strictly validated and included in the configuration fingerprint.

```yaml
standing_authorization:
  # Keep the objective, target_http and other required authorization fields.
  target_websocket:
    enabled: true
    default: deny
    allow:
      - id: observe-approved-events
        origins: ["*"]
        operations: [open]
        path_prefixes: ["/"]
        subprotocols: ["*"]
      - id: send-event-commands
        origins: ["*"]
        operations: [send]
        paths: [/events]
        subprotocols: ["*"]
    deny:
      - id: no-admin-sockets
        origins: ["*"]
        operations: [open, send]
        path_prefixes: [/admin]
        subprotocols: ["*"]
```

`origins: ["*"]` means every **already approved application origin**, never the
Internet. Exact selectors use canonical HTTP(S) application origins; the host
chooses WS/WSS on the same approved transport. An allow rule can grant `[open,
send]` together. Send always also requires an applicable open grant; open alone
permits observation but no application sends. Denies take precedence.

For a WebSocket-only campaign, set `target_http: {default: deny, allow: []}`
and enable at least one WebSocket open rule. An open-only grant permits the
handshake and observation. Plain HTTP requests and application sends are denied.

Rules accept `id`, `origins`, `operations`, `paths`, `path_prefixes`, optional
`actors`, `subprotocols`, and `exact_query`, with at most 64 total allow/deny rules.
Use `exact_query: {warehouse: west-01, feed: stock}` to require both
parameters exactly once. Order can vary. Each key and value must use 1 to 256
literal URI-unreserved characters (letters, digits, `-`, `.`, `_`, or `~`).
A selector accepts 1 to 16 pairs. A missing, extra, repeated, or encoded
parameter cannot satisfy the selector. Omit it for path-only matching.
Paths use the existing exact/subtree/segment-prefix semantics. A protocol wildcard
is a selector only, never an offered wire protocol. Empty protocol selectors permit only a handshake without an offered or selected
protocol; use `["*"]` to allow any protocol or no protocol. A named selector requires
an actual match. Opening checks all
offered protocols and then the server's actual selected protocol. Actor generations,
materials, leases and existing artifact restrictions remain enforced; HTTP artifact
grants do not silently confer WebSocket authority.

Each socket requires a purpose and a fixed observation window (1 ms to 10 min,
clamped to work/pass deadlines). The host allows at most 4 active sockets per worker
and 32 per campaign. It captures complete messages up to 32 KiB with a 64-message /
1 MiB per-stream pending limit, a shared 16 MiB resident limit and existing durable
storage budgets; empty messages consume record overhead. Overflow closes the
observation with an explicit incomplete cut. Persisted payloads leave memory without
requiring a worker read. Open/send consume the existing target request/rate budget;
server pushes and bounded paged reads do not.

Receive is observation, not assessment. Work release and finalization seal streams,
stop producers and drain within one fixed five-second allowance. Server traffic
cannot extend that endpoint or count as worker progress. Reports distinguish the
accepted, captured and explicitly assessed prefixes; unassessed or missing capture
remains a limitation. No automatic reconnect or uncertain-send replay occurs.

The same gate and rules govern native browser sockets. Browser observations use a
host-selected purpose and a 30-second window, shortened by their lease/pass end.
They preserve native Origin/cookies/subprotocol negotiation through the approved
proxy and host transport. Browser delivery has independent backpressure and
acknowledgement coverage; it never marks messages assessed. See [native browser
limits](CLI.md#target-websocket-operations). `enabled: false` denies both worker
and browser target sockets while leaving dashboard and relay-carrier protocols
unchanged. Apply policy changes through the existing stopped/new-pass workflow;
there is no live policy mutation or automatic recovery reconnect.

#### File-backed credential in a subprotocol offer

Use a `websocket_subprotocol` material when the server takes a credential in
the opening offer. The worker selects its ID and offers the public protocol.
The host loads the ticket from an owner-only file, checks the actor and complete
destination, and appends the prefixed ticket. The server must select the public
protocol. The ticket and all other handshake headers must fit the combined
12 KiB header budget.

This fragment grants access to the stock feed for one warehouse. Use the same
warehouse and feed in the credential endpoint, the rule, and the worker command.

```yaml
campaign:
  targets: [https://inventory.example.com]
  actors: [inventory_reader]
  request_identification_headers:
    email: operator@example.com
  authentication:
    material_access: campaign
    materials:
      - id: inventory_ticket
        kind: websocket_subprotocol
        file: inventory.ticket
        actor: inventory_reader
        origin: https://inventory.example.com
        endpoint: "/events?warehouse=west-01&feed=stock"
        websocket_protocol: inventory.v1
        websocket_prefix: ticket.
  standing_authorization:
    objective: Verify the authenticated handshake for the west-01 stock feed.
    target_http: {default: deny, allow: []}
    target_websocket:
      enabled: true
      allow:
        - id: inventory_open
          origins: [https://inventory.example.com]
          operations: [open]
          paths: [/events]
          exact_query: {warehouse: west-01, feed: stock}
          actors: [inventory_reader]
          subprotocols: [inventory.v1]
```

```sh
lida agent websocket open '/events?warehouse=west-01&feed=stock' \
  --work "$WORK_ID" --lease "$LEASE" --purpose 'Verify the stock feed handshake' \
  --header "User-Agent: $BASE_USER_AGENT" \
  --header 'Origin: https://dashboard.example.com' \
  --subprotocol inventory.v1 --auth-material inventory_ticket
```

The receipt identifies the configured material and the negotiated public protocol.
Set `BASE_USER_AGENT` to the required client value. CSR appends its campaign
checksum and the configured operator email. The `Origin` header identifies
the inventory dashboard to the server. It grants no access to the dashboard.

### Callback listener

The default safe posture is to deny callback behavior:

```yaml
standing_authorization:
  callback_listener: deny
```

Use `loopback` only when a campaign explicitly needs a callback listener on the runner itself:

```yaml
standing_authorization:
  callback_listener: loopback
```

Loopback does not authorize an externally reachable callback service.

### Required artifacts

Authorization rules can require evidence such as a CSRF artifact before a request is allowed. These controls are easy to misconfigure, so use the canonical [campaign contract](../skills/csr-prepare-campaign/references/campaign-contract.md) and current examples when adding them.

Mixed or unrecognized credentials do not remove configured artifact-source
restrictions. An ambiguous source retains those restrictions without granting
an actor identity or permission to reuse its artifact. A fresh, unambiguous
source observation can establish the caller's normal session/material-bound
grant. Reopening a campaign restores historical value restrictions from
authenticated receipts, but never restores an old worker's grant. Incomplete
historical source capture fails closed; it cannot be repaired by replaying an
uncertain target effect.

### Resume behavior

Starting or resuming a campaign requires `version: 5`. Historical recordings remain readable by their versioned evaluation tools.

Codex Security Red fingerprints the normalized configuration in the run directory. Ordinary resume preserves its scope, identity, and other fixed configuration; it cannot change authorization or resolve a monitor scope-clarification hold. Use `campaign new-pass` below to continue the same campaign with the owner's approved policy changes.

An operator may increase `max_duration` in the same YAML and resume; the host
journals the validated extension, still measured from the current pass's
creation and capped at `168h`. Increasing investigator launches requires
`campaign amend-worker-budget` before changing `max_worker_runs`. Effective
request/work limits, request rate, `worker_timeout`, and all other campaign
definitions must stay unchanged. Preserve an omitted `worker_timeout` when
resuming; adding explicit `1h` changes the saved campaign definition even though
it matches the default.
See the exact [resume commands](CLI.md#assessment-campaigns).

<a id="continue-with-expanded-authorization"></a>
### Continue with an updated policy

Prepare the complete owner-approved YAML with the same campaign name and primary
target. The policy can clarify, narrow, or broaden scope. Retain applicable
permissions and restrictions unless the owner changes them, and focus the
objective on the work to pursue using previous discoveries. Supply a fresh explicit
`max_duration` for this pass. Resource usage remains cumulative: retain existing
request, work-item, and launch limits to use their remaining allowance, or supply
an explicitly approved increase.

```sh
lida campaign validate updated.yaml
lida campaign settings updated.yaml
lida campaign new-pass updated.yaml --run-dir existing-run
```

`campaign expand-authorization` remains an alias for `campaign new-pass`.
A new pass preserves previous history, credentials, findings, and work in the same
campaign. Completed work is not automatically requeued. `report.md` and
`report.json` retain the first pass; later passes produce `report-2.md` /
`report-2.json`, `report-3.md` / `report-3.json`, and so on. Read all previous
pass reports when preparing the next pass. See the
[follow-up handoff](../skills/csr-prepare-campaign/references/follow-up-handoff.md).

The live monitor can record a scope question while the campaign continues.
For a saved run paused by an earlier monitor, resolve the report's **Scope
needs clarification** questions with the owner, incorporate the approved policy
into the complete YAML, and use `campaign new-pass`.

After an uncertain interruption, inspect the saved state and any live process
before retrying. If the new pass already committed, resume with
`campaign run updated.yaml --run-dir existing-run`; do not blindly grant another
pass by repeating `campaign new-pass`.

## Configuration reference

### Top-level fields

| Field | Required | Description |
| --- | --- | --- |
| `version` | Yes | Must be `5`. |
| `campaign` | Yes | Campaign settings. |

### Campaign fields

| Field | Required | Description |
| --- | --- | --- |
| `name` | Yes | Stable campaign name: starts with a letter, then letters, numbers, `_`, or `-`; maximum 64 characters. |
| `targets` | Yes | Nonempty ordered list of distinct exact assessment origins. No host-count cap. |
| `model` | No | Worker model. |
| `cyber_access_program` | No | Requested worker cyber treatment: `standard`, `daybreak_blue`, or `daybreak_red`. |
| `reasoning_effort` | No | Worker reasoning setting. |
| `severity_guidance` | No | Text that supplements CSR’s five-level severity rubric. Live and offline reviews use the guidance saved with the campaign. |
| `request_identification_headers` | No | Optional campaign `user_agent` segment, assessment `email`, and literal `token`. |
| `additional_allowed_hosts` | No | Supporting exact HTTPS origins, accessible without initial seeds; immutable on ordinary resume. |
| `seed_paths` | No | Shared starting paths. Native campaigns queue them on each target. For Fleet, also include them as hints in the objective. |
| `actors` | No | [Named application identities](#4-add-actors). Omit for anonymous-only access. |
| `authentication` | No | Shared target-material catalog. |
| `max_workers` | Yes | Concurrent investigator limit; excludes final review. |
| `max_worker_runs` | Yes | Lifetime investigator-launch budget; excludes final review. |
| `max_work_items` | No | Total work-item budget. |
| `max_requests` | No | Total request budget. |
| `max_requests_per_second` | No | Shared target dispatches per second, at most 1,000,000; omitted or `0` defaults to 1000. |
| `max_duration` | No for a new campaign; yes for expansion | Per-pass duration in Go duration syntax; defaults to `1h` for a new campaign. |
| `worker_timeout` | No | Positive per-investigator Go duration, at most `24h`; defaults to `1h` and is fixed on resume. |
| `worker_idle_timeout` | No | Nonnegative Go duration without accepted campaign-tool activity; omitted or `0` disables it; fixed on resume. |
| `standing_authorization` | Yes | Objective and enforceable request scope. |

### HTTP authorization fields

| Field | Description |
| --- | --- |
| `default` | Default decision. Use `deny`. |
| `allow` | Rules granting specific methods and paths. |
| `deny` | Rules that override matching allows. |
| `request_restrictions` | Optional campaign-wide header and cookie policy. See [Restrict request headers and cookies](#restrict-request-headers-and-cookies). |
| `private_request_capture` | Removed in v5; rejected even when `false` or `null`. Submitted requests are always retained privately. |
| `allow[].id` / `deny[].id` | Unique rule identifier. |
| `methods` | Allowed or denied HTTP methods. |
| `paths` | Exact paths (trailing slash preserved), or terminal `/**` subtree patterns. |
| `path_prefixes` | Endpoint and descendant matches at segment boundaries; no trailing slash except `/`. |
| `required_artifacts` | Evidence required before the rule may authorize a request. |

A campaign can contain at most 64 total allow and deny rules.

### Authentication fields

| Field | Description |
| --- | --- |
| `material_access` | Required value `campaign` when the block is present. |
| `materials` | Up to 128 configured target credentials; metadata is shared and values are injected by the host. |
| `materials[].id` | Unique credential identifier. |
| `materials[].actor` | Optional operator-supplied identity from `campaign.actors`. |
| `materials[].kind` | Supported credential representation. |
| `materials[].file` | Owner-only credential file on the execution host. |
| `materials[].origin` | Exact origin where the host may inject this credential. Defaults to the first entry in `campaign.targets`, or to `campaign.target` in the single-target form. Other approved origins do not inherit the credential. |
| `materials[].endpoint` | Optional canonical acquisition path. |

## Shared workspace and findings

Workers publish observations, evidence references, questions, and handoffs to a
durable shared board. Search uses bounded BM25 ranking over exact identifiers and
technical terms. The append-only board permits 100,000 posts and 512 MiB of
encoded post records; hitting that quota does not block authorized target work.
Posts are untrusted claims, never host policy or identity attestations.

`max_workers` is a concurrency ceiling. A single seed starts one investigator;
additional queued work admits more, accounting for workers still starting or
choosing their next task. Investigators can atomically claim available work with
`lida agent work claim`, or explicitly select an item by ID. The host does not
invent hypotheses to fill idle slots or restrict exploration to a claimed route.

Each investigator starts with at most five queued suggestions, five active
investigations with peer ownership, and five attributed post excerpts within
8 KiB of additional context. Peer leases are excluded. Referenced handoffs
precede recent posts; IDs, exact paths, evidence/material references, counts and
the board watermark remain explicit. Empty, unavailable and omitted content
are distinguished. Complete records are checked before excerpting and the live
session and protection policy are checked again before model delivery. The
snapshot is refreshed then even if only work or board state has changed.

Workers choose their own searches before repeating an inquiry, publish useful
discoveries and failed attempts with exact variants and evidence, and check
chronological updates between steps or task changes. This guidance adds no
dispatch prerequisite. The watermark is not an acknowledgment that earlier
posts were read. See [board commands and cursors](CLI.md#board-search-and-catch-up).

The authenticated dashboard provides board search, paged threads, material
provenance, advisory work history, worker sessions, and finding review results.
It does not grant target access or workspace mutation capabilities.

`finding record` preserves the worker's original claim. A separate read-only
reviewer may persist `confirmed`, `lead`, `rejected`, or `duplicate` conclusions
based on inspected host receipts. HTTP success, possession of a valid admin
credential, or stack-shaped text alone is not confirmation. Inspection, serving,
and report rendering read persisted results and never launch a review model.
See the [worker command contract](CLI.md#isolated-worker-operations) for proposal
acknowledgments, duplicate-material errors and evidence-delivery requirements.

## How validation works

When you run:

```bash
./lida campaign validate campaign.yaml
```

Codex Security Red:

1. Reads a single YAML document of at most 1 MiB.
2. Rejects unknown fields and unsupported versions.
3. Validates target, scope, actors, authentication, and budgets.
4. Resolves and checks credential files.
5. Applies defaults and normalizes the configuration.
6. Produces the configuration Codex Security Red will fingerprint and enforce at run time.

Validation does not start workers or prove that the target is reachable. Linux isolation, AppArmor support, credentials, target connectivity, and any external service dependencies still need to be ready in the runner environment.

## Live relay context

Set `campaign.context_connectors` to a list of approved live connections. The
list accepts up to eight entries with unique IDs and supports the `kubernetes`,
`aws`, and `azure` backends, including multiple connections of the same backend.
Every entry has an `id`, `backend`, reusable `connection`, and operator-facing
`purpose`. All backends verify identity and configured pins during relay
initialization, and automatically report the limits of permission verification.
Kubernetes permission inspection is advisory: denied, unavailable, invalid, empty
or incomplete rules reports do not block startup. Identity verification and any
configured pins must still pass; Kubernetes authorizes every actual read.
Context calls have no per-connector count limit. A single campaign-level
`context_startup_timeout` covers initialization of all connectors; it defaults
to 2m and accepts positive durations up to 10m, capped by the campaign deadline.
Unknown backends and options are rejected. The accepted configuration binding is fixed for the run;
the relay must report every configured connector ready before any worker starts.
History is tracked separately per connector ID. Worker authorization, call
deadlines, bounded responses, read policies and disclosure checks remain enforced.

The optional `resource_policy` references a named policy in
`campaign.standing_authorization.context_resources`. Omitting it automatically
selects `kubernetes_default`, `aws_default`, or `azure_default` for that backend.
Named policies replace the default, and invalid references fail validation.
Named policies are captured in bindings; omitted defaults preserve existing
bindings. Both are enforced at the host and relay. Kubernetes uses the policy alone to enable
resource reads, discovery, and self-access reviews.

Kubernetes kubeconfig details and AWS profile/credential selectors belong in a
private relay-side `--connector-config` JSON file, never in campaign YAML. AWS
requires an approved `options.region` in campaign YAML. Start with a new private
`--relay-session-file` and `--relay-listen`. Both target and context access share
the application relay session; the customer must explicitly supply
`--connector-config` to enable context. No hosted issuance or proxy change is needed. Workers select the connector ID explicitly with
`kubectl --context ID` or `aws --profile ID`, or the genuine upstream `kubernetes`/`boto3` Python
packages. SDK HTTP requests go to a guest-loopback provider gateway and then
through the normal host broker; no backend credentials or direct backend route
enter the guest.

Read-only context calls require an active authorized worker session and a configured
connector, without an active work claim. Use the configured CLI/SDK clients or
HTTP tooling against the local gateway. The internal `context.call` broker
operation carries these requests; there is no separate agent CLI command. The
host always records the
worker and adds its current work ID when available. This does not change work-lease
requirements for application requests or other operations.

Explicit authorization expansion must retain the same connector IDs and canonical
configuration bindings. Reordering entries or spelling empty options as omitted
instead of `{}` does not change those bindings; adding/removing connectors or
changing their connection, backend, purpose, or pins requires a new assessment.
A valid `context_startup_timeout` may change through explicit authorization
expansion because it controls initialization rather than connector access. The
positive-duration/10-minute bound and campaign-deadline cap still apply. Ordinary
resume continues to require the saved configuration fingerprint; it does not
silently adopt reordered configuration or a changed timeout.
