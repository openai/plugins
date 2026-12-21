# Professional Client Engagement and Assessment Intake

Use this guide to conduct a practical penetration-testing intake without
misrepresenting Codex Security Red's capabilities. Scale formality to the engagement: an
engineer testing their own disposable localhost fixture needs only relevant
authorization, scope, safety, and access details; a client-facing, shared,
production-adjacent, or remote assessment needs documented rules of engagement
and an operational communication plan.

Preparation and execution are separate. The preparation agent has no implied
access to the target, the execution host, its localhost, a Codex Security Red binary, local
credential files, or an operator's shell. It conducts intake and prepares a
portable configuration and executor instructions; it never performs runtime
preflight, target discovery, validation, or execution. The separate authorized
executor checks those prerequisites on the host where the campaign will run.

For hosted CSR, use [source-informed hosted preparation](hosted-preparation.md):
collect the source location with the target and environment, review the source,
and use the discovered roles and workflows to ask focused follow-ups. Do not ask
for worker/time configuration or treat source as an optional enhancement. The
hosted assessment skill performs authorized runtime checks after preparation.
Selected documents and attachments may supplement the required source review;
they do not replace full source or unblock missing source.

## How a senior assessor interacts with the client

Lead with the client's business risk, then shape the assessment through decisions
the client can understand and approve. Explain the reason for each sensitive
question, use the client's own names for applications and roles, summarize
agreements back to them, and distinguish confirmed facts from assumptions.

Ask for the minimum necessary in a small initial round. Follow up on actual
ambiguities; do not send an exhaustive compliance questionnaire to every
developer. Invite an application owner, security contact, identity specialist,
or operations lead only when their information or approval is needed. The
conversation should establish a shared, reviewable agreement, not pressure the
client to approve a preselected scan. For hosted Daybreak, propose the scope and effects for the user's
single campaign confirmation. Clarify concrete ambiguities that affect the plan.

Never ask a client to paste passwords, session cookies, bearer tokens, private
keys, real customer records, or confidential agreements into chat. Ask for
credential format and private host-side file paths, synthetic fixtures, role relationships, and
safe descriptions of sensitive data. Do not claim to have verified an
approver's identity, legal permission, target ownership, or third-party consent.

### Suggested first message

When only a target has been supplied, an opening could be:

> Let's choose a scope that can answer your security questions. Demonstrating
> some flaws may require creating an account, uploading a file, or changing
> test data.
>
> 1. What would you most like to learn, and is this a disposable test app, a
>    shared environment, or production?
> 2. What areas must stay out of scope?
> 3. May testing create or change test accounts and data to demonstrate a
>    flaw? What limits on effects or cleanup should we design around?

If the client already provided an answer, acknowledge it and ask only what
remains unresolved. For a developer-owned isolated localhost fixture, questions
about enterprise contacts, procurement, contractual attachments, and delivery
deadlines usually add no value.

### Develop a proposal from the answers

Help the client make the next decision. For a cross-user access concern, explain
that comparing two existing accounts can test reads, while proving unauthorized
changes may require creating objects for each account and attempting updates.
Recommend the activities that answer their question, explain relevant effects
and cleanup, and ask about any permission that remains open. A recommendation
or an unanswered question is not approval. If the client chooses a narrower
scope, describe the resulting coverage limit and honor that choice. Preserve
the full agreement when translating it into the objective. Necessary steps
within an approved workflow's effects do not need separate approval. Check
the basis and qualifiers of each restriction; an unapproved draft or suggested
precaution does not change the user's agreement. A setup-only instruction that
does not affect execution need not appear in the worker objective. If it does,
keep the setup purpose attached to the action so it cannot become a blanket
assessment restriction.

An in-scope feature or broad HTTP grant does not settle every effect it can
cause. An assistant's earlier summary is not additional approval, and a
restriction on production effects does not authorize its test variant by
contrast. Use the actual effects agreement, including broad approval that
covers reversible workflows, and keep genuinely undecided effects open.

Agree on application areas and effects in the client's language, then translate
them into HTTP methods and paths. The client need not know every endpoint before
discovery. An approved prefix can cover newly discovered endpoints for its
approved methods; exact-route permission is appropriate when the client chooses
that boundary. Clarify an uncertain mapping using supplied application details,
without probing the target during preparation or inventing routes. In particular,
POST may serve a search or query, while GET can change state: method names alone
do not establish the effects the client has authorized.

Summarize the proposed scope with its permitted activities, proof depth,
exclusions, test data, and cleanup. Ask only about consequential gaps, including
necessary access, evidence handling, or operating conditions. Keep unresolved
permission choices explicit; do not deliver a ready campaign with guessed
permissions or silently substitute a read-only assessment. Reuse approval already
given and move to the handoff once the relevant decisions are settled.

## Map client answers to capabilities that actually exist

| Client question or requirement | What Codex Security Red actually does | How to apply the answer |
| --- | --- | --- |
| Exact application and approved origins | Enforces exact approved origins, with HTTPS throughout multi-origin campaigns. | List assessment origins in `targets` and supporting origins in `additional_allowed_hosts`. No host-count cap; shared method/path rules and budgets, denied callbacks for remote or multi-origin campaigns. Private direct hosts and implicit or wildcard approvals remain unsupported. |
| Approved and excluded application areas | Enforces the caller's live session and work lease, HTTP method, canonical exact path/prefix, deny override, and optional recognized CSRF artifact rules before dispatch. | Configure `standing_authorization.target_http.allow`, `deny`, `artifacts`, and `required_artifacts` only where appropriate. Query values, request-body fields, tenant semantics, data classification, and prose exclusions are not independently enforced. |
| Client's most important security outcome | Includes `standing_authorization.objective` and applicable scope rules in the worker prompt. | Write a concrete, nonsecret advisory objective. Do not put client contacts, private contractual details, credentials, or customer data in worker-visible persisted configuration; do not promise a custom checklist, exploit, or complete workflow coverage. |
| Known entry points | Native campaigns queue these paths; Fleet workers see the objective. | Set `seed_paths` across the approved areas. For Fleet, include the paths as hints in the objective too. Authorize routes and required assets independently. |
| User roles, tenant boundaries, and discovered identities | Shares target material and retained evidence across live campaign investigators; discovered material retains provenance and unverified identity claims. | Declare known actors and `authentication: {material_access: campaign, materials: [...]}`. Use known tenant relationships when planning cross-account tests; use separate campaigns when credential isolation is required. |
| Campaign model and reasoning | Standalone workers default to `gpt-6-cyber` with `xhigh` reasoning effort and request `daybreak_red` when `cyber_access_program` is omitted for either Cyber model; hosted policy is account/environment-specific. | Hosted CSR discovers all three model settings through `red_campaign_config` and preserves authorized overrides. Standalone preparation may omit model/effort unless explicitly requested. |
| Sensitive or state-changing workflows | Allows or denies supported HTTP methods and paths; records host-evidenced cleanup obligations and reports unresolved cleanup. | Agree on permitted effects and proof depth, then map them to methods and exact paths or prefixes, including necessary cleanup. Do not require individual endpoint approval inside an already approved area. Registering cleanup does not guarantee restoration, and GET-only rules do not guarantee harmless application behavior. |
| Concurrency, effort, and testing window | Enforces investigator concurrency and cumulative launch/work/request budgets, a shared target request rate, and target-access duration measured from the current pass's creation. Read-only review starts as candidates arrive, with separate execution capacity and a bounded active-time allowance. | Configure `max_workers`, `max_worker_runs`, `max_work_items`, `max_requests`, `max_requests_per_second`, `max_duration`, and `worker_timeout`; follow the [review timing contract](campaign-contract.md#independent-finding-review). An approved expansion starts a fresh timed pass without resetting consumed resource budgets. The operator must start/stop within the client's clock-based window and allow for queued review to finish. The request-rate limit spaces dispatches across workers; it does not guarantee target health. |
| Emergency stop and incident response | The executor's CLI handles `SIGINT`, `SIGTERM`, and `SIGHUP`; during an active run, the default redesigned dashboard can change the campaign only through an authenticated, same-origin, one-way emergency stop. Legacy, `campaign serve`, and terminal dashboards are read-only. | Assign an execution-host operator to stop the assessment from the CLI or live dashboard and contact the client. Do not imply the preparation agent can stop it; do not promise automatic health-based stopping or external notification. |
| Response-data collection | Stores decoded target response headers and bodies in owner-only host evidence, up to 8 MiB per response; redacted reports/dashboard are separate projections. | Include response retention in the campaign review. There is no metadata-only evidence mode, configurable retention, or blanket customer-data classifier. |
| Submitted-request retention | Retains submitted HTTP requests in private artifacts, with authenticated reviewer and dashboard access. | Include request retention in the campaign review. Suggest a deliberately prepared testing playground with synthetic accounts and data. |
| Reports, severity, and audit export | Produces `report.md`, `report.json`, evidenced coverage/limitations, host-confirmed critical/high/medium/low/informational impact severity, evidence confidence with rationale, observed exploit success rate, and optional `campaign export-ocsf`. | Promise those outputs only. Client-branded reports, predictive likelihood scores, alternative scoring systems, screenshots, secure delivery, retests, and deletion require separate operator work. |
| Protected host files or filesystem monitoring | Does not support protected host-file mounts, per-file authorization, or access monitoring. | Treat these requirements as incompatible; never configure `protected_filesystem`, expose host files, or promise filesystem visibility. |

## Information a professional assessor requests

Use the topics below as a reference for the chosen assessment, not a questionnaire
to administer in full. Ask about a detail only when its answer changes the scope,
readiness, or deliverable; do not split the list into many successive rounds.

### 1. Scope and rules of engagement

- Standalone engagements only — actual application owner or delegated approver; written approval status,
  ticket/engagement reference, and person who can clarify or revoke permission.
- Exact application, environment, canonical origin, and scope start/end; state
  the time zone for any approved dates or testing windows.
- Hosting-provider, managed-service, customer-tenant, or other third-party
  authorization when their systems, records, or contractual rights could be
  affected. Ownership of an application account is not permission to assess
  another tenant or infrastructure provider.
- Explicit exclusions: destructive paths, production/admin workflows,
  regulated records, tenants, accounts, domains, integrations, payment rails,
  background jobs, or user-facing notifications.
- Allowed and prohibited techniques, approved exploitation depth, whether
  persistence or availability testing is excluded, and the person permitted to
  authorize a scope change.

List assessment origins in `targets` and approved supporting origins in
`additional_allowed_hosts`. A single loopback origin requires an explicit port;
remote origins require public DNS. Multiple origins require HTTPS and denied
callbacks. All share the same method/path policy and budgets. Remote private
addresses, wildcards, and implicit approval through a redirect, tunnel, or proxy
remain unsupported.
Route and method exclusions are enforced only when encoded in the mechanical
default-deny host policy. Matching uses the canonical path, not arbitrary query
values, submitted body fields, tenant semantics, or application data classes.
If tenant or customer isolation depends on those unsupported selectors, require
isolated synthetic accounts/data or another effective external control.
Approval documents and verbal assurances are not machine-enforced policy.

### 2. Business context and assessment priorities

- What the application does, who uses it, which deployment is under test, and
  whether it contains real, replicated, synthetic, or regulated data.
- Business-critical journeys and abuse cases: account recovery, invitation,
  tenant switching, sharing, object access, administration, secrets, file
  processing, billing, exports, or webhook configuration.
- Security outcomes that matter most: cross-tenant access, privilege
  escalation, account takeover, confidential data exposure, unauthorized
  changes, or another concrete client-defined impact.
- Recent architectural changes, incidents, known fragile features, previous
  findings, and confidence gaps, only when they help focus this assessment.
- Whether the expected deliverable is a targeted validation, broad bounded
  assessment, evidence-backed findings, a remediation retest, or an executive
  and technical report.

Place the agreed purpose in `standing_authorization.objective`; Codex Security Red includes
that objective in worker guidance, so a concrete client priority can
inform the investigation. It remains advisory: Codex Security Red does not turn free-form
vulnerability priorities, methodology names, or narrative exclusions into
enforceable worker permissions, scheduled test steps, or coverage guarantees.

### 3. Application map, entry paths, and infrastructure prerequisites

- Known same-origin entry routes, API prefixes, administration areas, relevant
  user workflows, and representative synthetic object identifiers.
- Whether `/` reaches the actual application or only a hosting gateway, login
  wall, maintenance page, reverse proxy, or unrelated service.
- Required infrastructure access, identity-aware gateways, IP allowlists, WAF
  coordination, rate sensitivity, bot mitigation, source attribution, or SOC
  notifications.
- Same-origin browser assets or APIs needed by approved pages, plus any
  third-party scripts, cross-origin APIs, SSO providers, or remote assets the
  application requires to function.
- Backup/readiness status and environment parity when testing mutations could
  affect a persistent service.

During execution, distinguish
suspected WAF/gateway responses from application responses and describe the
coverage they block; a blocked payload does not establish backend security.
Do not change allowlists or disable protection without owner authorization.

Encode known starting routes in ordered `seed_paths`; include `/` explicitly if
it should remain a seed. Encode approved exact paths or prefixes and allowed
methods in `standing_authorization.target_http`. Seed paths do not limit scope,
do not prove a route exists, and cannot bypass hosting-gateway access. Browser
requests may move among the explicitly approved HTTPS origins, including an
identity provider in `additional_allowed_hosts`, subject to the shared method/path
policy. An unapproved redirect or dependency remains blocked; its discovery
does not add permission or guarantee that a login flow can be completed.

### 4. Identity, authorization matrix, and credentials

- Distinct test-owned accounts and their intended roles: anonymous, ordinary
  user, second user, tenant administrator, application administrator, service
  account, or another client-defined principal.
- Which accounts belong to the same tenant, different tenants, different
  organizations, or distinct administrative boundaries.
- What each role should and should not access; use synthetic records or objects
  owned by each test account to demonstrate horizontal/vertical authorization.
- Login prerequisites, MFA, SSO, session duration, account-lockout thresholds,
  CAPTCHA, CSRF, IP restrictions, credential refresh, and who can recover or
  disable the test accounts. Ask whether approved mutations require Codex Security Red's
  supported source-bound CSRF artifact checks; do not assume an arbitrary
  token shape or cross-origin login flow is supported.
- Supported authentication-material kind and existing owner-only host-side
  credential-file location for each configured credential. Ask who provisions
  the files and when they expire; never request credential contents.
  Match browser, API and gateway access separately, including a supported path
  for sessions that may expire; see [credential delivery and session lifetime](campaign-contract.md#credential-delivery-and-session-lifetime).
- Whether the engagement permits configured and discovered target credentials
  and retained target evidence to be shared across live campaign investigators.
  Use separate campaigns or identify the incompatibility if credentials must be
  isolated; no task hint acts as a per-worker credential policy.
- Which approved same-origin requests may produce evidence identifying an
  unknown credential. Record the evidence and keep actor claims unverified;
  no predeclared actor name, configured identity endpoint, or special
  principal-verifier field is required.

Declare only actors already known to the client. Configure credentials under
`authentication.materials` using private files outside source control, with
`material_access: campaign`. Every live investigator can select configured
credentials by ID and read discovered target values. Configured values,
provider credentials and reusable host-control capabilities remain protected.
Preserve provenance and separate worker claims
from configured actor associations. Confirm approved same-origin login requests,
useful control/effect evidence and account relationships; neither possession of a
credential nor a valid administrator 200 response proves a vulnerability.
Use the central [sharing contract](CAMPAIGN_YAML.md#5-add-shared-target-credentials)
and [worker commands](CLI.md#isolated-worker-operations) for exact
behavior; do not introduce per-worker credential grants in an engagement plan.

#### Working cases for authenticated workflows

Group workflows that share an origin, account permissions, credentials and test
data. For each group, use the source or operator's instructions to name an
approved request and the response detail that demonstrates the expected access.
Record the test accounts, their workspaces or roles, and the credential IDs the
route requires. Check that the execution build can apply the required
combination. For example, if the bearer and signed user header are both
host-only credentials that must be injected into the same request, a build
that can inject only one cannot test that route with those credentials.

Match the check to the question. For signed-in versus anonymous access, one
test account and an approved request with distinguishable responses can be
enough. For cross-account access to a resource, use a representative synthetic
record with known ownership and sharing. Ask only for missing details that
change what workers can test, such as which approved request identifies the
other account in its expected workspace.

For a source package with approved context, put supporting test details in
a supporting note indexed by `/source/context/INDEX.md` and point to the note
in the objective. Without context, put the same case briefly in the objective.
Use roles and credential IDs from the campaign. Keep credential values and
file locations out of both.

Give workers the expected evidence. For example, A's read of `/documents/a-17`
should return the private synthetic document `a-17`. Check each authenticated
receipt for the selected credential and actor. For B, an account response
identifying B and the expected workspace can establish identity without
another private document.
Only then interpret an application denial on the same read as evidence that B
lacks access. If B's check returns an empty list that an anonymous caller could
also receive, leave the comparison unverified.

In the same worker-visible case note or archive-free objective, name each
known missing prerequisite and the specific tests workers must leave unverified.
In the private executor handoff, name who can supply a missing fixture, enable the relevant
feature, or renew credentials that may expire during the window. Mark
unconfirmed prerequisites as unverified and known missing prerequisites as
blockers for the affected tests.

### 5. Operational safety, downstream effects, and stop conditions

- Whether testing may create, edit, delete, upload, register, authenticate,
  invite, reset passwords, trigger emails, submit jobs, issue notifications,
  spend money, call webhooks, or interact with real users.
- Dependencies that may remain production-connected even in a staging or local
  application: identity systems, queues, analytics, object storage, email,
  SMS, payment providers, customer support, webhooks, and shared databases.
- Permitted activities and their supporting methods, application routes or
  prefixes, and cleanup; excluded destructive or irreversible effects. Ask for
  individual routes only when needed to implement the client's chosen limits.
- Service fragility, acceptable concurrent workers, total request/work limits,
  maximum runtime, deployment freezes, and operator-controlled testing window.
- Client technical owner, security/SOC or incident contact, preferred urgent
  communication channel, escalation threshold, and who must stop the campaign
  if instability, accidental exposure, or unexpected effects occur.
- Cleanup ownership, synthetic-data markers, credential revocation, and what to
  do if an uncertain request outcome cannot safely be retried. Codex Security Red supports
  registering restoring obligations, accepting successful cleanup only with
  matching host evidence, and reporting any obligations left unresolved; it
  does not guarantee every worker completes restoration.

Codex Security Red enforces aggregate request/work/duration budgets, worker concurrency, and
a shared target request rate. It does not enforce endpoint-specific rates,
target-health thresholds, future start time, wall-clock testing windows,
client notifications, or automatic
incident response. The assigned operator can interrupt the running CLI with
Ctrl-C or `SIGTERM`, or use the live redesigned dashboard's authenticated,
same-origin emergency stop. Legacy, `campaign serve`, and terminal dashboards remain
read-only.
HTTP `GET` is not proof of harmless application behavior. Target-origin
isolation does not isolate the target's downstream dependencies. If an
endpoint-specific rate, guaranteed read-only behavior, strict window, or downstream containment
is a condition of permission, the client or operator must provide a compatible
external control before the affected tests proceed. Keep other authorized
tests moving unless that control is a condition of the entire assessment.

### 6. Evidence, privacy, communication, and reporting

- Sensitive-data categories, whether real customer records exist, forbidden
  collection, approved proof-of-impact depth, and data-minimization rules.
- Acceptable evidence: redacted report metadata, bounded excerpts, synthetic
  object identifiers, request receipts, or reproduction steps. Ask whether
  the mandatory private response-body store itself is permitted; screenshots
  are not an automatic campaign-report deliverable.
- Whether mandatory private submitted-request and response retention is
  authorized.
- Private run-directory location, who may access host-owned artifacts, any
  required storage boundaries, retention/deletion owner, and secure report
  transfer process.
- Who receives critical findings immediately, expected status cadence, desired
  executive and technical audiences, severity methodology if prescribed, and
  retest/remediation expectations.
- Whether the client wants the built-in Markdown or JSON report, independently reviewed
  severity and limitations, inspection/replay artifacts, or checksum-verified
  OCSF export. Any custom scoring or branded executive deliverable
  requires additional operator work.

Live investigators can use configured credentials by ID and read discovered
values. Assessment artifacts can contain credentials returned by the target.
Infrastructure secrets, host private keys and host-control capabilities remain private.
Owner-only evidence
receipts still persist decoded target response headers and bodies, bounded to
8 MiB per response. Infrastructure redaction does not remove arbitrary
customer data returned by the target. There is no
metadata-only evidence mode, automatic deletion policy, or general sensitive-
data classifier. A successful configuration check does not prove a client's
privacy, retention, contractual, or secure-delivery requirements are met.
Never promise a finding, exhaustive coverage, a certification, a specific
compliance outcome, or proof beyond the evidence actually collected.

## Summarize the agreement before preparing a run

Return a concise, client-reviewable rules-of-engagement summary using only
confirmed information. This example represents one client's agreed terms;
its permissions, exclusions, and outstanding prerequisites are not defaults:

```text
Target: https://app.example.com; staging environment; no other origin approved.
Objective: assess cross-tenant object access and privileged account controls.
Actors: anonymous; tenant A test user; tenant B test user; test administrator.
Allowed: same-origin reads and explicitly approved synthetic-record mutations.
Excluded: real customer records, billing, invitations, and production webhooks.
Window: 2026-09-01 09:00–11:00 UTC; operator starts/stops within this window.
Escalation: client security contact and service owner via the agreed channel.
Limits: four workers, 40 launches, 160 work items, 1,200 requests, 1,000 requests/s,
        one hour total and per worker.
Evidence: private response-body storage approved; client owns retention/sharing.
External dependencies: staging email/payment providers must be disabled first.
Status: blocked until dependency isolation and test credential files are ready.
```

This is a human-facing summary, not additional YAML schema. Copy the complete approved nonsecret assessment terms, including downstream-effect restrictions, into the existing `standing_authorization.objective` so the worker and native Guardian receive them. Encode only supported
mechanical controls in the campaign configuration. Never invent client approval,
routes, contacts, isolation, token files, test accounts, proof permissions, or
readiness. Preparation must not validate a configuration, contact the target,
or launch an assessment. Hand the nonsecret configuration and exact commands
to a separate authorized executor, which independently verifies prerequisites,
reuses the campaign approval, and reports what actually happened.
