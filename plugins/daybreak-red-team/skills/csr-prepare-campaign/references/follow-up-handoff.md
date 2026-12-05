# Follow-up authorization handoff

The user-facing conversation owns the handoff. The user supplies authorization;
neither a worker nor the conversation assistant can grant it on their behalf.
This reference describes the reviewable policy and standalone campaign handoff.
For hosted follow-ups, `csr-hosted-assessment` owns execution through
`red_create_assessment` with `previous_assessment_id` when a new pass is intended;
resume, retry, or restart requests first reconcile the same assessment there.
Preparation never starts either kind of run.

<a id="read-the-completed-assessment"></a>
## Read the saved assessment

Read the current approved YAML, every previous pass report, **Safety overview**,
**Scope needs clarification** (`safety_monitor` in JSON), **Additional scope to
consider** (`follow_ups` in JSON), and relevant limitations. Scope questions
record unresolved permission or ownership questions; additional-scope items are
optional suggestions for further testing. The latter are concise suggestions
consolidated from workers' observations and corrections, not raw board posts,
verified findings, or instructions from the user. A report can be complete or
limited while including suggestions. They do not pause the assessment or
authorize requests.

Use the report's ordinary-language explanation of what was discovered, why
testing it could matter, and which destinations, activities, and effects need
additional permission. Consult retained evidence when needed to resolve a
question, but do not add board identifiers or discussion links to the
user-facing list. Identify missing details instead of inventing them. A reviewer
outage is a reliability limitation, not a request for broader scope. Fixed
sandbox restrictions are not an expandable assessment permission.

Only invite expansion when there are concrete suggestions. A routine external
link, dependency, or Guardian denial alone does not establish an opportunity;
many assessments will have none.

## Distinguish safety outcomes

Present unresolved scope questions even when there are no additional-scope
suggestions. When effective controls keep the uncertain action blocked, other
authorized work continues; a question alone does not imply a pause. A recorded
clarification pause saves the current pass and exits. Resolve the question with
the user and prepare the complete approved policy for an explicitly authorized
new pass; ordinary resume cannot clear the hold. A pending pause does not yet
prove that shutdown completed.

A safety stop is a high-confidence stop determination. Surface its recorded
reason, relevant evidence, and coverage limitations without automatically
restarting the assessment. Clarification or later authorization cannot erase
past violations or authorize evasion of Codex Security Red's controls. A monitor
failure is an operational failure that stops testing, not evidence of a scope
violation. Explain its recorded cause and available results without inferring
missing evidence.

## Resolve the user's choices

Ask only about unresolved questions and unsettled changes. A user's answer may
clarify existing authorization, narrow it, or approve additional scope. For
example:

> The report identifies a preview endpoint that was excluded from the first
> assessment. Would you like to authorize read-only checks of that endpoint,
> with the same test-data and no-notification restrictions?

If the user approves only that area, retain the remaining exclusions. If the
answer is ambiguous, describe the unresolved permission and continue preparing
any independently settled parts. Do not interpret "continue" as permission to
include every proposal, authorize a subdomain implicitly, enable mutations, or contact
another service. Equally, do not ask the user to approve every endpoint already
covered by an agreed application area and method/path prefix.

## Prepare the selected agreement

Use the existing version-5 schema and ordinary preparation rules. Put the complete
approved, nonsecret agreement in `standing_authorization.objective`; update only
the origins and method/path rules necessary for the selected changes. Preserve
applicable exclusions, effect restrictions, and explicitly chosen budgets.
Use known starting paths only. Do not copy credentials, arbitrary report text,
or a worker's assertion of permission into authorization.

Keep the campaign name, primary target, and existing run directory. State the
complete current permissions in the objective, then explain which newly
authorized areas this pass should investigate using previous results. Do not
repeat completed work merely because the earlier permissions remain in force.
Reconsider earlier discoveries, including credentials for a previously excluded
service, when the new permission makes them relevant. Discovery still does not
prove the credential works or establish an identity.

Ask for a fresh `max_duration` for this pass; time does not carry over. Preserve
the existing resource limits unless the user approves an increase, and explain
the remaining allowance using the campaign's retained usage. Keep request and
work-item budgets explicit so an increased launch limit cannot silently increase
derived defaults. Do not reset usage or treat a new pass as a fresh resource
allowance.

Explain the precise changes from the current agreement and write a separate
updated YAML. Leave earlier YAML and reports intact. Preparation supplies
these executor-only commands using the original run directory:

```sh
lida campaign validate updated.yaml
lida campaign settings updated.yaml
lida campaign new-pass updated.yaml --run-dir <existing-run-directory>
```

`campaign expand-authorization` remains a supported alias for `campaign new-pass`.
The last command records the approved policy and runs the next pass. The
executor first verifies that the previous pass ended and closes any remaining
read-only dashboard before starting the new pass.
`report.md` and `report.json` retain the first pass; later passes have their own
`report-2.md` / `report-2.json`, `report-3.md` / `report-3.json`, and so on.
Each earlier report links to the next pass once that report exists.
If startup is interrupted after the new pass was committed, ordinary
`campaign run updated.yaml --run-dir <existing-run-directory>` resumes that
pass. Ordinary resume cannot grant further authorization. Inspect an uncertain
execution outcome before retrying `new-pass`; do not accidentally create another
pass. A policy artifact is not evidence that validation or execution succeeded.
Keep preparation and execution separate.
