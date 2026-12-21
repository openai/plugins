---
name: csr-prepare-campaign
description: Prepare a portable, authorized Daybreak Red Team assessment handoff against localhost or explicitly approved HTTPS origins, including professional client intake, rules of engagement, target constraints, actors, safe credentials, campaign YAML, and executor-only validation, execution, and inspection commands. Preparation never assumes access to the execution host, target, credentials, or Codex Security Red binary.
---

<a id="prepare-a-lida-security-campaign"></a>
# Prepare a Codex Security Red Security Campaign

Help the user design an authorized assessment, then produce a portable Codex Security Red **campaign handoff** using its supported campaign execution contract. Conduct a brief, adaptive scope interview like an experienced penetration tester: understand the security outcome, explain which activities would help establish it, and agree on the permitted effects and boundaries. Neither authorization nor a read-only scope is assumed. Reuse information already supplied and ask only questions that change the scope or handoff.

Read [references/client-engagement.md](references/client-engagement.md) when designing permissions with the user, collecting rules of engagement, or judging whether an assessment is safe to start. Read [references/campaign-contract.md](references/campaign-contract.md) before choosing YAML fields, shared authentication-material access, credential formats, budgets, CLI flags, or resume behavior. When a local Codex Security Red checkout is available, prefer its current `README.md`, `docs/CAMPAIGN_YAML.md`, `internal/campaign/config.go`, `internal/target/target.go`, and `cmd/lida/main.go` if they differ from the references. For standing-authorization boundaries, also read `internal/campaign/scope.go` and `internal/campaign/filesystem_scope.go`.

## Hosted CSR preparation

Default to v5 for new campaigns. For an explicitly requested or supplied v6
campaign, follow the [v6 contract](references/campaign-contract.md) and
[hosted input rules](references/hosted-preparation.md). Use
`capabilities.http.grants` for HTTP authorization and `campaign.objective`
for the agreed objective. The v5 field names and examples below apply only
to v5. Preserve the approved version, scope and input bindings.

When authoring v5 CEL permissions, read [CEL authoring](references/cel-authoring.md)
and its generated [contract manifest](references/cel/manifest.json). Keep version
5 and add the flat `campaign.grants` list alongside existing permissions. Use
hosted capability metadata when advertised; otherwise record runtime support as
unverified and rely on the existing validation handoff. Read the relevant provider reference, including **Kubernetes** spelled
out. Do not invent fields, run a schema CLI, or introduce a permission preflight.
The executor uses the existing campaign validator; preparation stays offline.

An authorized HTTP request or WebSocket open can use the approved target
relay. Omit a separate `connector.use` allow for `target-relay`, including
for v5 CEL-only HTTP with `target_http.allow: []`. Preserve explicit denies,
other connector policies and existing resume bindings. Put path, origin and
method restrictions in the HTTP policy. A narrower relay allow cannot
restrict HTTP access. Avoid duplicate HTTP allows because allows are additive.

For CEL HTTP grants, use the canonical origin including the effective port
(e.g. `https://app.example.com:443`). Preserve an approved nondefault port.
Match the approved paths or segment-bounded prefixes and methods, using only
the approved GET/HEAD/OPTIONS methods for read-only scope.

For a hosted CSR request, read [source-informed hosted preparation](references/hosted-preparation.md)
before writing YAML. Require the full application source, review its roles and
surfaces, propose seed paths, and choose bounded settings automatically. Missing
source or unresolved target/risk acceptance keeps preparation pending. Disclose
that hosted scanning requires uploading the reviewed source snapshot to OpenAI's
hosted CSR service and reuse explicit matching source-transfer authorization.
If it is missing, include it in the single campaign confirmation described in
that reference; generic scan or local-read permission alone is insufficient.
Carry the authorization or pending decision into the handoff.
Source is optional for standalone campaigns; do not apply the hosted requirement
to them.
The hosted `csr-hosted-assessment` skill owns authorized connectivity checks,
uploads, provisioning, and relay installation/launch. Preparation supplies its
reviewed artifacts and placement requirements; it does not perform those actions.

## Keep preparation separate from execution

This is a preparation skill, not an execution capability. The preparation environment, execution host, Codex Security Red installation, target, credential store, and operator can all be different. Target-assessment authorization does not grant access to any of them. `localhost:3000` always means port 3000 on the eventual executor's host, not the preparation agent's own localhost.

- Never probe the target, check a port, make HTTP requests, inspect an assumed Codex Security Red installation, run `doctor`, validate YAML, launch a campaign, inspect executor files, or request host escalation as part of preparation.
- Read the user-provided application source to understand roles, routes, dependencies, and likely investigation areas. A Codex Security Red checkout describes the supported contract. Neither checkout establishes access to the eventual execution host or target.
- Ask for credential formats and paths as they will exist on the execution host. Never request secret bytes or claim those files already exist.
- Produce nonsecret YAML plus an explicit executor handoff with target authorization, supported budgets, effects, prerequisite checks, exact command templates, unresolved inputs, and approval gates. Treat every runtime check as unverified until the separate executor reports its actual result.
- Even if the user says "run," interpret that as the requested outcome for the separate execution phase; this skill itself only prepares the authorized instructions. Execution requires a distinct executor with its own verified host/binary access and the campaign approval from the handoff.

## Communicate like a professional assessor

Use concise, collaborative, non-alarmist language. Start with the client's objective and explain why each question changes the assessment. For hosted Daybreak, the signed-in user can request a scan. Their confirmation of the proposed campaign covers the listed target and activities. Skip separate ownership, ticket or permission questions. For standalone engagements, request owner approval or the engagement reference. Do not imply that Codex Security Red verifies ownership, contracts, third-party consent, or the approver's identity.

Separate three kinds of commitments:

1. **Host-enforced campaign boundaries:** an explicit approved origin set, declared application actors, live worker sessions and leases, allowed or denied HTTP methods and paths, optional source-bound CSRF artifacts, request/work/duration budgets, callback policy, shared target-material provenance, and evidenced cleanup obligations.
2. **Client or operator controls:** testing windows, approved contacts, monitoring coordination, environment isolation, downstream safeguards, credential provisioning, interrupting the running process, evidence retention, secure delivery, and completing any unresolved cleanup. Confirm who owns each applicable control; do not describe it as Codex Security Red-enforced.
3. **Unsupported requirements:** implicit or wildcard origin approval, private remote targets, protected host-file mounts, individual host-file access authorization or monitoring, exact request rates, guaranteed read-only application behavior, automatic time-window enforcement, or guaranteed downstream isolation. If a requirement is mandatory and no compatible external control exists, stop and explain the mismatch.

Carry through any required testing window, contacts and stop procedure. Clarify missing details only when they affect execution. The operator can stop the CLI with Ctrl-C or an appropriate process signal. While an assessment is starting or running, the default redesigned dashboard can change the campaign only through an authenticated, same-origin, one-way emergency stop. Legacy, `campaign serve`, and terminal dashboards are read-only. Do not turn a developer assessing an owned disposable localhost fixture into a procurement exercise. Never ask for secret values, live customer records, legal documents, or personally identifying details when a nonsensitive confirmation, reference, role, file path, or synthetic test fixture is sufficient.

## Establish whether a campaign is appropriate

Use `campaign.targets` for the exact origins selected for assessment and optional `campaign.additional_allowed_hosts` for explicitly approved supporting origins. An origin includes scheme, hostname, and port. A single localhost target may use HTTP or HTTPS with an explicit port; multiple origins require HTTPS and `callback_listener: deny`. Remote origins require DNS hostnames; direct access checks public DNS answers, the connected peer, and TLS. There is no one-plus-seven host limit. All origins share the method/path policy and budgets. Private direct destinations, metadata addresses, remote IP literals, wildcards, paths, queries, and fragments remain unsupported. Redirects and browser dependencies never approve another origin. Do not relabel a remote system as localhost through forwarding, aliases, or proxies.

Keep `target` as an origin. Put known or operator-supplied same-origin entry paths
in optional `seed_paths`, not in the target URL or an invented `steps` field.
[Compare seeds with in-scope workflows](references/hosted-preparation.md#choose-entry-paths)
before review. For Fleet, also include the paths as hints in the objective.
An explicit list replaces the native default `/`. Seeds neither grant permission
nor restrict discovery, and do not prove a route exists. Missing hosting-gateway
access remains an execution prerequisite.

For hosted CSR, require `campaign.source.archive` (v5) or `materials.source.archive` (v6) as described in the hosted preparation reference. For standalone source-guided testing, use optional `campaign.source.archive`
with a local ZIP/tar/tar.gz export approved for all workers. Follow the source
contract in the reference: regular files/directories only, bounded size and
preparation time, and a private executor cache that passes Codex Security Red's read-only
mount capability probe. Optional context uses `context/` with `context/INDEX.md`.
Code appears read-only at `/source/code` and does not
authorize additional targets or source-only findings. Keep archive access and storage compatibility unverified during
preparation; do not read an assumed executor-local archive.

Include the target, environment, testing window and intended effects in the proposal. Resolve concrete conflicts with stated exclusions or third-party boundaries. Workers can send state-changing requests, upload files, exercise login flows, and create target-side records. Either a local or remote application can contact external databases, email providers, payment processors, production systems, or other dependencies; Codex Security Red's origin restriction does not isolate those downstream effects.

For version 5, always include explicit host-enforced `standing_authorization`. Its actor-independent `target_http` policy restricts HTTP methods, exact paths or path prefixes, explicitly denied routes, and supported source-bound artifacts before target dispatch. All live investigation workers share configured and discovered target materials through `authentication.material_access: campaign`; HTTP rules never assign worker credentials. Campaign workers enable native Codex Guardian v2 with the assessment-specific policy. Codex Security Red does not provide a separate semantic review of each HTTP request. Derive allowed methods and paths from the permissions agreed in the interview, including authorized setup, exploitation, and cleanup. The policy's `default: deny` enforces those choices; it does not select a read-only assessment for the user. HTTP method restrictions do not prove the target or its downstream systems are side-effect-free: Codex Security Red cannot enforce a fixed request rate, semantic read-only application behavior, or guaranteed nonproduction dependencies. If one of those unenforceable restrictions is a condition of authorization, do not produce or run a supposedly compliant campaign until the application or environment supplies the missing containment.

Scope rules match canonical paths, not arbitrary query values, request-body fields, tenant semantics, data classifications, or downstream effects. A client prohibition such as "never touch tenant B" is mechanically enforceable only when the approved routes and target-side containment actually exclude tenant B; otherwise obtain isolated synthetic data or another real external control before proceeding.

Preserve exact endpoint spelling: `paths: [/file/]` permits `/file/`, not `/file`
or `/file/child`. Use `path_prefixes: [/file]` only when the approved scope includes
that endpoint and its subtree; prefer this explicit field over the equivalent
`paths: [/file/**]`. Prefixes have no trailing slash except `/` and match at
segment boundaries, so `/file` does not cover `/filename`. Seeds do not grant
permission. Never repair a rejected exact selector by trimming its slash or
replacing it with a prefix; an older runtime may require an update to represent
the approved exact endpoint. See the campaign contract's path-matching examples.

Explain evidence retention in the campaign review. Private host-owned receipts persist decoded target response headers and bodies, bounded to 8 MiB per response. Target credentials and target evidence are shared within a campaign and may appear in operator-local artifacts. Infrastructure secrets and reusable host-control capabilities remain protected. Private evidence is not a metadata-only or automatic customer-data-redaction store. If the client forbids sensitive response-body persistence, use synthetic/non-sensitive target data or suitable external containment; otherwise the assessment is blocked. Version 5 always retains submitted HTTP request bodies and headers in private artifacts, with authenticated reviewer and operator-dashboard access. `target_http.private_request_capture` is rejected even when false or null; never generate it or promise capture-off behavior. If that retention is forbidden, the assessment is blocked until suitable synthetic data or external containment is approved. `campaign.withhold_reviewer_screenshots` controls reviewer access to screenshot pixels only, not HTTP retention.

Creating YAML and showing a command does not authorize this preparation agent to execute an assessment. The executor reuses the campaign approval and checks any outstanding operational prerequisites. Codex Security Red does not schedule an approved window, monitor the client's production health, contact an emergency responder, or stop itself on client-defined incident conditions. Before the executor starts a maximum-budget campaign, it must obtain explicit approval for potential state-changing effects, 168-hour duration, one million target requests, and 10,000 investigator launches plus bounded final review.

## Describe authentication and knowledge separately

Use **test identity** for an application principal or role (`actor` in YAML),
**worker** for an isolated assessment agent, and **investigation** for a bounded
testing question. Authentication is unauthenticated or authenticated; supplied
knowledge is a separate attribute. Codex Security Red calls URL/scope-only input **black-box**
and testing with internal API/architecture/role information or supplied source
code **grey-box**. Source-assisted testing is grey-box testing. Credentials alone
do not change the knowledge label: authenticated black-box testing is possible.
Describe what was supplied; these labels do not add YAML fields or
source-ingestion capabilities.

A **recorded request** is a captured HTTP outcome, including errors; the internal
term `evidenced` does not mean a validated vulnerability. A confirmed version-5
finding requires independent review of retained evidence. Awaiting-review claims
and leads remain unvalidated; zero confirmed findings does not establish security
or complete coverage. Keep the existing YAML, event, and status identifiers.

## Design permissions through a short interview

Start from what the user has already told you. Propose settings from the request and available evidence. Ask only for missing information that changes the plan. Use their terminology and explain why a decision affects the assessment.

- Recap the objective, target, environment, exclusions, proof depth and intended side effects together.
- For hosted CSR, review source and its mapping to the deployed origins early,
  then propose workflows, permission boundaries and their required access using
  the [source-informed proposal](references/hosted-preparation.md#review-the-application-before-configuring-it).
  Invite corrections and customer concerns; ask only for missing access details.
- Use optional context when it helps answer a concrete question. Use available provider plugins only for explicitly selected documents or search bounds; reuse prior selections and allow proceeding without optional context. Context never replaces required source.
- Resolve identity, evidence, cleanup, and operational details only when they affect this assessment. Reuse settled permissions; never invent endpoints, actors, or approval.
- **Match the operator’s scope from the start.** For both initial assessments and follow-ups, build the policy from the full current agreement. Map each requested category of activity across the application independently. A named priority or narrow write permission leaves broader reads in scope. Carry every approved workflow through its entry page, startup reads, authorized operations, fixtures, and cleanup. Broad application approval covers newly discovered routes within those terms. Do not add smoke-test, GET-only, or exact-route limits that the operator did not choose. Seed pages are starting points unless the operator chose an exact list. Reuse settled approval without requesting it separately for each covered route, asset, fixture, or method.
- Honor explicit route and data limits. Apply an exclusion when clear evidence shows that a resource or action falls within it. Uncertainty or unfamiliarity alone does not expand an exclusion or narrow authorization. Report concrete scope conflicts and continue independent authorized work.
- When the operator expands an assessment, rebuild the policy from the complete updated agreement. Replace earlier smoke-test, GET-only, exact-route, or assistant-selected limits that the updated agreement supersedes.
- In a read-only area, allow GETs throughout the approved path prefix, including newly discovered routes and object IDs. Exclude known mutating GETs from that read-only area. For a full read-only assessment, inventory the deployed applications and include their relevant read workflows, including entry pages, schemas and options in applications that also perform writes. Carry forward working controls and trace their source dependencies when rebuilding the archive.
- For a validation follow-up, map each retained in-scope finding to the application entry point and requests its reproduction needs, even when the previous pass discovered it only in source. Include the corresponding pages, client code, fixture operations and controls. Reuse existing approval and resolve only a concrete missing prerequisite or an action outside the agreed scope.
- **Check that approved pages can load.** Follow redirects, shared and release-versioned assets, and startup API calls. Check their deployed URLs against both the HTTP rules and CEL grants. Include each in-scope dependency.
- Include the same-origin frontend assets and startup reads needed by an approved application workflow unless the operator excluded them. Use stable asset path prefixes instead of individual release hashes unless the operator selected exact files. Use source and build metadata during preparation. Have authorized execution check the deployed redirects, assets, and startup requests, and reconcile deployment changes within the approved scope.
- If a release identifier precedes the application path on a shared asset host, use the existing CEL path matching support to vary the release segment while matching the approved application's static tree. Check a different release and an excluded sibling against the combined HTTP and relay policy.
- **Explain any gap.** If a required endpoint also exposes out-of-scope data or effects and the rules cannot separate them, exclude it. Name the endpoint and what the investigator will be unable to test.
- For unenforceable permission conditions, require effective external controls for the affected tests or leave those tests pending. Keep the whole handoff pending only when the missing control is a condition of the whole assessment. Do not assume read-only permission or repeat approval once the scope is settled. Use [client-engagement guidance](references/client-engagement.md) for relevant intake details.

Write the complete, nonsecret assessment agreement in `standing_authorization.objective`.
Workers and native Guardian read it. Preserve the purpose, proof depth, permitted
effects, exclusions, cleanup and any downstream restrictions. Summarize within
the objective size limit. Flag any agreement that cannot fit without losing terms.

Derive the agreement from the user's instructions, accepted proposals and actual
applicable policy. Preserve the full breadth of approved workflows and effects,
including necessary setup, fixtures, validation and cleanup. Approval for a
workflow covers its necessary steps within those terms. Do not require separate
approval for each covered operation.

Distinguish an in-scope feature from an agreed effect. Transport grants, a
feature inventory or an assistant's earlier scope summary do not establish
that the operator approved a particular effect. A ban on production grants or
live recipients does not by itself authorize the test variant. Preserve broad
affirmative approval when it covers the effect, such as permission for every
reversible workflow in a designated disposable project. Otherwise keep only
the unresolved effect open and continue the rest of the agreed assessment.

Before finalizing the objective, check that every restriction has a specific
basis in that agreement or policy. Preserve its qualifiers. An unapproved
assistant draft, suggested precaution, missing credential or incomplete
technical knowledge does not establish a new restriction. Keep setup
instructions separate: “don't contact another team for an account” does not
prohibit testing an approved messaging workflow. Leave setup-only instructions
out of the worker objective when they do not affect execution. If one must
persist, state its purpose with the action: “Obtain additional accounts without
Slack outreach or another team's help.” Do not shorten it to a standalone ban
on Slack, contacting teams, application messages or access grants. Describe
technical limitations as coverage gaps affecting the specific tests they
prevent. Ask only about a concrete effect outside the agreement or a genuinely
unresolved decision, and continue independent authorized work. Silence does not
grant permission.

Encode supported method and path restrictions in `target_http`. Preserve explicit
exclusions. Avoid repeating built-in controls such as origin checks unless they
help explain the agreement. Explain any necessary external controls. The
objective cannot override enforced scope or guarantee downstream containment.

For hosted CSR, use the [hosted settings guidance](references/hosted-preparation.md#choose-settings): use the defaults and policy returned by `red_campaign_config` with `{}` as the baseline, preserve the allotted duration, and include relevant seed paths. Keep seed paths separate from standing authorization. Propose technical settings yourself and review the resulting load with scope; preserve explicit user limits.

For standalone preparation, use the [default campaign budgets](references/campaign-contract.md#default-and-explicitly-reduced-budgets). If the user has supplied the target, authorization, actor details, acceptable side effects, and any necessary operational coordination, do not require a separate budget interview. Preserve explicit limits and propose a lower shared request rate when the target has a tighter traffic limit.

Standalone workers default to `gpt-6-cyber` with `xhigh` reasoning effort and request `daybreak_red` when `cyber_access_program` is omitted for either Cyber model. Use the maximum cumulative budget profile only when the user deliberately requests and approves its effects. Codex Security Red has no unbounded mode. A duration cap does not enforce a future start time, a clock-based end time, or an approved time zone. The campaign CLI already defaults to a live dashboard on `127.0.0.1:8787` and a one-hour connected-viewer linger. Include `--ui-address` or `--ui-linger` in generated commands only when the user explicitly requests nondefault values.

For a requested standalone `quick`, `standard`, or `deep` assessment, use the [bounded preparation presets](references/campaign-contract.md#bounded-preparation-presets) to choose YAML values while preserving tighter approved limits and the complete scope. Do not emit preset or output flags for `campaign settings`; it only previews the prepared YAML.

## Choose authentication material that can complete the assessment

Version 5 has one shared target-material catalog. Set `authentication.material_access: campaign` when the block is present. Omitting the block starts an empty catalog that may receive discoveries. Preserve material IDs, kinds, optional known actor metadata and acquisition provenance. Investigators can select configured credentials by ID and read discovered target values, including unidentified material. The host applies configured values without exposing them to workers. Do not emit `worker_policies`, `all_materials`, `use_discovered_material`, actor grants or placeholder instructions.

Use the existing campaign YAML and private material-file references for access
setup. Match each credential to the actual login/API workflow and expected
session lifetime; follow [credential delivery and session lifetime](references/campaign-contract.md#credential-delivery-and-session-lifetime).

When preparing a credential mapped to the `Cookie` header, check the role of each
cookie against the target's authentication source, documentation, or operator
instructions. Put the exact names of confirmed public fields in
`public_cookie_names` on that material. Leave session tokens and uncertain
fields unlisted. A short value or a successful login alone cannot establish
which fields are public. Keep all cookie values in the private file.

Recommend access for all identified in-scope roles, explaining which cross-user,
privilege and, where applicable, cross-tenant comparisons it enables. Offer help
with supported credential setup or account-provisioning instructions when access
is missing. Carry agreed credential IDs, role/tenant relationships, expected
access boundaries and coverage gaps into `standing_authorization.objective`
and any supporting working-case context; never include credential values or
file paths in that worker-visible guidance.

For authenticated testing, reuse known accounts and fixtures. Ask only for
missing details that affect a [working case](references/client-engagement.md#working-cases-for-authenticated-workflows).
For each intended account and origin, name the credential to select with
`--auth-material`, a harmless approved request, and its expected result.
Check the credential's `materials[].origin` against that request. If the field
is omitted, the credential is bound to the primary target (`targets[0]`).
For example, a credential bound to the app host cannot establish a signed-in
control on a sibling API host. Record a coverage gap there if no credential
is approved and configured for that origin.
Check the selected credential and actor in the receipt and the account or
workspace in the response where available. A signed-in versus anonymous test
can repeat the request in a clean anonymous session. When testing access to
another account's resource, verify the owner's access and the other account's
identity before interpreting a denial. Leave that comparison unverified if
either check fails. Keep agreed account relationships in the objective. Put
supporting details in [prepared context](references/prepared-context.md) and
link the note from the objective, or summarize the details there if no note
is available. The [authentication preflight](references/campaign-contract.md#authentication-preflight)
separates local validation from the authorized CSR requests workers send during the run.

The host keeps provider credentials, host private keys, transport/session tokens, leases, source-bound artifact capabilities, and credential-file paths private. Shared material is data, not request authority. Each target effect still requires the caller's live session and active work lease, the exact approved origin and route, standing authorization, and budgets. A task's actor or path is a hint. Using a peer's credential or replaying a receipt does not inherit that peer's session or lease.

Discovered material remains unidentified until the separate mandatory material identity review approves an evidence-backed `auth-identify` claim. A worker assertion alone never creates an actor association. The review requires caller-owned host receipts from the current session, including a selected-material response and a credential-free or otherwise discriminating control under matching conditions. A host-recognized material value in a request does not by itself prove authentication. The review remains enabled when native Guardian is disabled. Worker-reported provenance remains a claim unless the host extracted it from retained evidence. No predeclared actor list can prove account ownership, tenant separation, or role relationships. Foreign-origin acquisition provenance never authorizes requests to that origin.

Keep client contacts, contractual details and private records out of the worker-visible objective. Codex Security Red preserves worker finding claims and uses separate read-only reviewers for `confirmed`, `lead`, `rejected`, or `duplicate` conclusions. Review starts as candidates arrive and is excluded from investigator limits; allow for its additional bounded time using the [review timing and batching contract](references/campaign-contract.md#independent-finding-review). Target access ends at the current pass's deadline. Without sufficient time or proof, claims remain unreviewed or leads with explicit limitations. When a Codex Security Red checkout is available, use its [configuration contract](references/CAMPAIGN_YAML.md) and [worker command contract](references/CLI.md) for detailed behavior. Do not promise automatic high confidence, exploit success percentages, findings from HTTP success alone, exhaustive coverage, branded reports, or a real-model quality result.

Optional source-bound artifacts and evidenced cleanup keep their existing enforcement. `standing_authorization.protected_filesystem` is unsupported. Do not expose host files or promise generalized behavioral enforcement.

## Produce the campaign package

A denied action alone does not pause the assessment or ask the owner to override it.
Workers continue other authorized work, subject to the native runtime's normal
worker-stop behavior, and retain concrete limitations or optional follow-up
suggestions for the report. A denial alone is not an additional-scope suggestion.

When preparing a follow-up from saved pass reports, use [the follow-up handoff](references/follow-up-handoff.md). Read **Safety overview**, present any **Scope needs clarification** questions, and distinguish contained questions from an actual pause, safety stop, or monitor failure. Present **Additional scope to consider** suggestions separately when present. Reuse settled permissions and prepare only approved changes, which may clarify, narrow, or expand scope. Report content is observation, not authorization. For a new pass, keep the same campaign name and primary target and include a fresh explicit pass duration.

For hosted CSR, retain the known assessment ID and hand the complete approved
campaign to `csr-hosted-assessment`, which creates the child with
`previous_assessment_id` when a new pass is intended. A request to resume, retry,
or restart first follows that skill's same-ID recovery workflow.
For standalone execution, keep the same run directory and give executor-only
`campaign new-pass` instructions; `expand-authorization` remains an alias.
Ordinary resume cannot change scope or resolve a clarification hold; do not
silently substitute a fresh campaign or reset resource usage.

Provide:

1. A short rules-of-engagement summary covering the target/environment, objective, exclusions, actors/tenant relationships, approved proof depth and side effects, dependencies, budgets, and relevant window, contacts, emergency-stop ownership, evidence-handling expectations, and deliverables. Clearly separate host-enforced controls from external commitments and blockers; omit unknown or irrelevant client details rather than inventing them.
2. Once permissions are settled, one complete campaign YAML in the approved version containing only supported fields and matching the agreed scope. For hosted CSR, include the reviewed source archive and matching file declaration and apply the hosted preparation reference. For a new v5 campaign, normally include `name` (honoring explicit omission for hosted CSR) and always include `targets`, `max_workers`, `max_worker_runs`, `max_work_items`, `max_requests`, `max_requests_per_second`, `max_duration`, `worker_timeout`, and `standing_authorization`; add `actors` only for actual identified application principals. For hosted CSR, call authenticated `red_campaign_config` with `{}` for the current environment/account. Use `default_model_config` as the baseline and apply authorized overrides locally under the returned policy; deliberately omit `cyber_access_program` when requested or absent from supplied YAML. Keep `model` and `reasoning_effort` required; never replace absence with Standard, null, an empty string, or a service default. Returned settings describe the request, not resolved access. Explain denied overrides before changing deliberate settings, and stop guessing defaults if discovery is unavailable. Never cache policy across account/backend changes. Follow `csr-hosted-assessment` to batch all authorized corrections after definitive validation rejection and reuse the rejected key; uncertain outcomes require the exact original key and YAML bytes. For standalone campaigns, include supported `model` or `reasoning_effort` only when the user specifies them. Set the authorization's nonempty `objective`, `callback_listener: deny`, and actor-independent `target_http` scope with `default: deny` and explicit method/path allow rules (use `allow: []` for a WebSocket-only campaign with an enabled open grant); never include `policy_id` or rule-level `actors`. Use `authentication.material_access: campaign` for the shared catalog and explain any external account/tenant containment the assessment requires. Use `callback_listener: loopback` only when the user explicitly authorizes bounded localhost callback witnesses for a single-origin localhost target; never enable callbacks for a remote or multi-origin target or claim that callback URLs authenticate their sending process. Put every selected assessment origin in `targets`, and supporting origins in `additional_allowed_hosts`. Every target receives the shared `seed_paths`, defaulting to `/`; supporting hosts are not seeded. There is no host-count cap, but all initial seeds must fit the shared work budget. Per-domain HTTP verbs remain unsupported. Ensure every intended seed, browser asset, login, identity check, follow-up request, and cleanup operation is actually authorized. Do not invent application-specific endpoints or silently add or remove permitted activities.
3. For authenticated actors, use `authentication.materials` with a safe identifier, supported credential `kind`, owner-only host `file`, and optional known `actor`, observed `origin`, or acquisition `endpoint`. Explain that investigators select configured credentials by ID and the host applies them. Never use `token_files`, `actor_headers`, `principal_verification`, actor wildcards, `--actor-cookie`, or `--actor-header`. For every Basic credential (native `basic_auth` or a Basic value mapped to `Authorization`), always write `username_protected` explicitly: `false` for an ordinary public account name, `true` when the username contains an API key, token, or other secret. Determine its role from application source, authentication documentation, or operator instructions; use `true` when uncertain. An empty password does not establish whether the username is public. Check every Basic material for this explicit choice before handing off the YAML. Keep credential provisioning out of YAML, command lines, chat and source control; explain that target responses and private assessment artifacts can retain those values. Explain that private credential files must already exist before `campaign validate`, because validation opens them.
4. Exact **executor-only** commands for `./lida doctor`, `./lida campaign validate CAMPAIGN_YAML`, and the intended operation: `./lida campaign run CAMPAIGN_YAML --run-dir RUN_DIR` for a new campaign or ordinary resume, or `./lida campaign new-pass UPDATED_YAML --run-dir EXISTING_RUN_DIR` for an approved new pass. Include useful post-run `inspect`, `replay`, `serve`, `export-ocsf`, or report-reading commands. Label all commands as instructions for the separate execution host; do not run them during preparation. Adjust YAML `campaign.worker_timeout` when an explicitly approved new assessment requires it. Rely on the built-in `127.0.0.1:8787` dashboard address and one-hour linger instead of adding UI flags. Add `--ui-address`, `--ui-linger`, or `--no-ui` only when the user explicitly requests a nondefault behavior. Use an executor-provided absolute binary path only when the executor supplies it; never assume the preparer's checkout or binary is available there.
5. A precise handoff and readiness statement. Mark host access, binary availability, runtime prerequisites, target reachability, executor-local credential files, and configuration validation as **unverified by preparation**. If owner authorization, third-party consent, an applicable testing window or escalation path, credentials, private response-body persistence, or required downstream containment is unresolved, identify the relevant blocking condition. Do not block an owned disposable localhost fixture on enterprise-only formality. Executor-side configuration validation makes no target requests; a remote origin's DNS, reachability, and TLS are checked at request time, not proven by `campaign validate`.

Save the YAML as described in [Campaign YAML in Outputs](#campaign-yaml-in-outputs). If the user explicitly asks for a reviewed source archive, include the selected context and create it at the authorized location. Explain how the separate executor should transfer the files securely. Never assume permission to create files on the execution host or in its credential store. Do not create invented production tokens. Always provide `campaign validate` as an executor-only command; never claim it passed until the executor actually verifies it.

For an ordinary resume, reuse the supplied campaign YAML and the same run directory. Keep the origin keys as supplied and preserve the order of any origin lists. Preserve the complete original definition, including ordered `seed_paths`, actor order, authentication-material definitions and shared access mode, model, reasoning effort, `worker_timeout`, `max_requests_per_second`, objective, and standing HTTP authorization. Preserve an omitted `worker_timeout`; adding an explicit `1h` changes the campaign definition. Omitted/empty seeds retain the default; changing to an explicit list, including `[/]`, changes the campaign definition. An operator may explicitly extend the duration or approve a strictly larger worker-run budget through `amend-worker-budget`; effective request/work limits and all scope must remain unchanged. The executor must confirm resumed work remains within the externally approved window and rules of engagement. Refresh only the contents of the same owner-only host credential files when necessary. Runs containing legacy authentication-identity attestations also require a fresh directory.

Known starting routes can be represented by `seed_paths`; mechanically authorized methods and routes belong in `standing_authorization.target_http`, while shared target materials belong in `authentication`. Retain nonsecret identity relationships, application-side effects, external-dependency restrictions, and other agreed conditions in the YAML objective as well as the assessment summary. Distinguish semantic Guardian review from deterministic enforcement.


## Campaign YAML in Outputs

When you create or revise a campaign, provide the complete secret-free YAML.
Skip this step for inspection or an unchanged resume. If the user requests
inline-only delivery, show the YAML in chat and omit the output file, link
and citation. Hosted submissions still require separate private records.

For file delivery, save an owner-private file outside the source archive.
Honor an explicit path. Otherwise, use the chat's designated output directory
whenever provided. Only fall back to the preparation workspace when no output
directory is specified. Avoid `.codex_scratch/` and the `work/` directory
reserved for drafts in projectless chats. Give each campaign or pass a distinct
path under the chosen directory, such as `<campaign>/pass-2/campaign.yaml`.

For an output file, put this citation on its own line in the handoff or final
reply with the verified absolute path, without backticks. If a requested path
falls outside the designated output directory, link the file directly and
explain that Codex may omit it from **Outputs**.

`:codex-file-citation{path="/absolute/path/to/campaign.yaml" purpose="output"}`

Keep source archives, private inputs, credentials, relay sessions and
idempotency keys out of campaign Outputs.

## Additional prepared context

Follow [prepared assessment resources](references/prepared-context.md) to append
selected documents and linked attachments to the reviewed source export. Preserve
originals, provenance and disclosed gaps. Existing source requirements still
apply: hosted preparation requires full application source; documents cannot
replace missing source or narrow its required coverage. The package helper
requires a nonempty source tree. Standalone campaigns without an archive retain
their existing behavior; this feature adds no context-only package mode.
Review the combined archive through the existing source/input approval flow,
including the selected context in transfer disclosure. Keep credentials separate.
Reuse the archive reference and hosted file manifest for the approved version
with measured hashes and sizes. Never repackage on resume. Preparation does not execute a campaign.

## Target WebSocket scope

Leave `standing_authorization.target_websocket` absent or `enabled: false` unless
the user's authorized target assessment includes WebSockets. Use the current
[configuration reference](references/CAMPAIGN_YAML.md#target-websockets) for the exact
schema. Configure `open` for bounded observation and add `send` only for authorized
application writes; one rule may grant both. An origin wildcard intersects the
finite approved target list. Disabling retains validated grants. Never infer
WebSocket sends from HTTP authorization or put wildcard subprotocols on the wire.
Explain fixed observation deadlines, capture/storage limits, explicit assessment
of retained cuts, and that continuous server pushes cannot keep a campaign open.
