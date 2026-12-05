# Author campaign CEL grants

Campaign YAML remains version **5**. Add a sibling `campaign.grants` list beside
the existing settings and `standing_authorization`. Each entry has `id`, `kind`,
`when`, and an explicit `effect: allow` or `effect: deny`. Do not create a separate
policy file, schema CLI workflow, operation simulator, or permission preflight.

Read [cel/manifest.json](cel/manifest.json) first. It records the exact runtime
contract and indexes generated field tables, examples, function signatures,
limits, and provider references. Read only the references needed for the agreed
scope: [HTTP](cel/http.request.md), [customer relay](cel/connectors/customer_connector.md),
[Kubernetes](cel/connectors/kubernetes.md), [AWS](cel/connectors/aws.md),
or [Azure](cel/connectors/azure.md).
Filesystem installations read these local files; cloud skills use the normal
skill-resource reader. No runtime executable or target connection is needed.

For hosted CSR, continue using the existing opaque YAML submission and
validation path. No backend endpoint change is required. If the existing
`red_campaign_config({})` response advertises `permissions_contract`, use it:
require capability enabled and matching schema identity/digest and kinds. An
explicitly unsupported or mismatched contract must not be ignored. The plugin
passes this optional metadata through unchanged and never invents it.

When capability metadata is absent, author from the bundled references and
record the expected contract and unverified runtime support in the handoff.
The existing executor/hosted campaign validation remains authoritative; rejected
unknown fields or unsupported CEL require a compatible runtime or a reviewed
policy expressed using existing fields. Never silently remove grants or broaden
permissions to make validation pass. Standalone preparation follows the same
handoff rule and does not assume access to the executor. Do not fetch arbitrary
schema URLs or mix references from different releases. Campaign version 5 alone
does not establish CEL support.

One complete allow must match for each applicable kind, explicit denies win,
and all independent host checks must pass. Legacy allows and new allows are
alternatives: adding a narrow CEL allow does not narrow a broad legacy allow.
To replace an HTTP allow, remove that legacy allow; retain `target_http` with
`default: deny` and `allow: []`. Native connectors retain their default read
policies unless a named resource policy replaces them; use an explicit
deny-default policy with `allow: []` when CEL should be the only allow source.
Explicit legacy denies still win. New grants create no connector bindings,
credentials, origins, sessions, leases, budgets, RBAC, or IAM privileges.

HTTP through the customer relay needs an allow for both `http.request` and
`connector.use`. When legacy `target_http.allow` is empty, no legacy relay
compatibility grant is added: an HTTP grant alone is denied before dispatch.
Add a separate `connector.use` grant selecting `customer_connector` /
`target-relay`, the exact approved origin and approved methods. For an approved
read-only scope, restrict it to the permitted GET/HEAD/OPTIONS methods. Keep the
HTTP grant's approved paths or segment-bounded prefixes and other conditions; connector use does not authorize
an HTTP request on its own. Do not add a broad legacy HTTP allow to repair a
missing relay grant.

When writing either grant, use the canonical approved origin, including its
numeric port and no trailing slash. For a remote target, use the normalized DNS
hostname and the effective port (443 for HTTPS or 80 for HTTP when omitted).
For example, `https://app.example.com` and `https://app.example.com:443/`
both yield `https://app.example.com:443`. An explicitly approved
`https://app.example.com:8443` keeps `:8443`. Reuse that literal in both grants
for the same origin. CEL compares these strings exactly.

`http.request` covers both the destination and all header/credential
contributions. There is no `header.attach` kind. Prefer `all()` when restricting
headers; `exists()` alone leaves other contributions unconstrained. Values and
secret bytes are unavailable. Names, source categories, and material IDs are
host-derived. Use `has()` before optional provider fields. Kubernetes names,
namespaces, and AWS account IDs are open-ended values, not invented enumerations.
Scope Kubernetes collection reads, namespace, and subresource explicitly. Signing account is not resource ownership. Only existing native AWS read
operations are supported; S3 object reads are not part of this capability.

Example authoring and correction, all within the campaign YAML:

```yaml
version: 5
campaign:
  name: account-review
  targets: [https://app.example.com]
  actors: [member]
  seed_paths: [/accounts]
  standing_authorization:
    objective: Inspect the approved account read endpoint.
    callback_listener: deny
    target_http:
      default: deny
      allow: []
  grants:
    - id: account_reads
      kind: http.request
      effect: allow
      when: |
        request.origin == "https://app.example.com:443" &&
        request.method == "GET" &&
        request.path == "/accounts" &&
        request.header_contributions.all(h, h.name == "accept")
    - id: account_relay
      kind: connector.use
      effect: allow
      when: |
        connector.kind == "customer_connector" &&
        connector.id == "target-relay" &&
        request.origin == "https://app.example.com:443" &&
        request.method == "GET"
```

The relay grant allows only transport admission. This example still permits only
the GET `/accounts` request matched by its independent HTTP grant.

The executor supplies the normal complete campaign settings and materialized
inputs, then uses the existing `lida campaign validate campaign.yaml`. It
compiles and type-checks CEL; it neither sends operations nor predicts provider
authorization. Preparation still does not execute validation. If the expression
uses `request.headers`, validation reports the grant ID, YAML location, unknown
field, and the bundled reference. Correct it to `request.header_contributions`
and revalidate. Do not replace a failing expression with `true`.

During an authorized run, a request carrying an additional `X-Debug` header is
denied by this example before dispatch. The durable decision records the policy
digest and bounded grant evaluations without credential values. Correct the
operation by removing the unintended header, or obtain scope authorization for
an explicit YAML policy change. A denial does not itself authorize expansion.
Changed policies use the existing new-run/authorized-continuation lifecycle;
they do not mutate an in-flight permission decision. An allowed CEL decision
still cannot promise Kubernetes RBAC or AWS IAM success.

HTTP `request.path` excludes the query string and fragment. `/accounts?page=1`
and `/accounts?page=2` both expose `/accounts`. Do not use a path predicate to
claim a query-value restriction; HTTP query matching is outside this contract.

A deny uses the same sequence and vetoes every matching allow, including legacy
allows. For example:

```yaml
- id: deny-method-overrides
  kind: http.request
  effect: deny
  when: |
    request.header_contributions.exists(h,
      h.name in ["x-http-method-override", "x-method-override"])
```
