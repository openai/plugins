# Source and prepared-context archive contract

Every supplied source archive has one layout, whether or not context is selected:

```text
code/                   # required reviewed application source
context/                # optional selected originals and attachments
  INDEX.md              # required when context is present
```

The existing read-only `/source` mount exposes application code at `/source/code`
and optional context at `/source/context`. There is no descriptor, format marker,
package-version field or alternative root-level source layout. The native archive
normalizer requires at least one file or directory beneath `code/`, preserving
the prior empty-archive check without counting the new wrapper or context. It rejects entries outside
these directories, and requires `context/INDEX.md` when context files are present.
A nonempty code directory does not prove source completeness; preparation still
reviews the full application source required by hosted assessments.

For selection, export, the local manifest and helper usage, follow the
[preparation guide](../skills/csr-prepare-campaign/references/prepared-context.md).
The helper also produces source-only archives from a manifest containing only
`source`; context and its metadata are optional.

Reuse `campaign.source.archive`; hosted runs also declare the same bytes under
`campaign.files`. Upload approval, hash/size readiness checks, read-only image
preparation, investigation seeding and budgets stay unchanged. Standalone campaigns
without an archive remain supported. Never recollect or repackage on resume.

`source:///` citations are archive-relative: `source:///code/app.py` refers to
application code and `source:///context/policy.html` refers to supporting material.
Context and generated summaries cannot alone prove a code defect. The index links
to original files relative to `context/`, preserving document-to-attachment links.
Neither documents nor provenance URLs authorize requests or fetching more content.

The helper caps TAR output at 512 MiB. For hosted assessments, the worker applies
the source budgets set by Red, including the expanded size, entry count and
metadata limits, when it prepares the archive.
Respect tighter campaign limits and the existing source-material policy, including
protected-file checks. Preserving a binary original does not install a reader for
its format; disclose unsupported formats and conversion losses.

## Maintainer acceptance testing

Run producer/native archive, source identity, mount and review regressions and the
supported executable build. Test source-only and source-plus-context archives,
original document/attachment reads, missing code and index rejection, and code
versus context citations. Live acceptance should supply the complete owned fixture
source plus context and retain brokered target evidence.

This is an intentional pre-release archive contract change. Rebuild older development
archives with code under `code/` and start fresh runs; do not replace an existing
run's inputs or expect cross-version resume. The normalizer version changes so old
cached images cannot bypass the new layout validation.

For development tests, pin the executable revision and SHA-256 and use
`--no-updates`. Plugin updates do not update hosted workers; deploy matching
producers and runtimes together.
