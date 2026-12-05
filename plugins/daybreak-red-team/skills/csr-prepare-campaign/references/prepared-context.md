# Prepare source and optional context

Package reviewed application source under `code/`. When context is selected, add
its documents, linked attachments and generated `INDEX.md` under `context/`. Existing source requirements remain unchanged; context cannot replace
missing code. For the archive format and runtime behavior, see the
[prepared-context contract](../../../docs/PREPARED_CONTEXT.md).

## Prepare the package

1. Complete the existing source-review and export process. Do not narrow source
   coverage because documents are available. A nonempty directory is a structural
   check, not proof that the application source is complete.
2. Agree what additional context would help. Use existing provider plugins to
   export only selected documents, folders or search bounds. Preserve complete
   originals and linked attachments; disclose excerpts, transformations and gaps.
   Connected access does not select content or expand testing authority.
3. Stage the reviewed source and selected exports locally. Keep target credentials
   separate and exclude VCS state, host credentials and unrelated artifacts.
4. Write the local manifest below, create an owner-private output directory, and
   run the helper. Review the archive inventory, index and original bytes.
5. Use the existing source/input approval and transfer flow for the combined
   archive, disclosing the additional context as part of the selection.

```json
{
  "knowledge": "Use the role policy to understand intended document access.",
  "source": {
    "directory": "reviewed-app",
    "origin": "owned PocketDesk repository",
    "revision": "reviewed commit and local changes"
  },
  "context": [{
    "file": "exports/policy.html",
    "title": "Access policy",
    "summary": "Generated summary of expected document access.",
    "origin": "selected customer document",
    "collected_at": "2026-10-08T10:00:00Z",
    "revision": "document revision when available",
    "extent": "full document",
    "transformation": "HTML export",
    "gaps": "none reported",
    "attachments": [{"file": "exports/assets/roles.png"}]
  }]
}
```

```sh
node <plugin-root>/scripts/package-resources.mjs manifest.json resources.tar
```

Manifest file paths resolve beside the manifest. Context destinations preserve
that relative export tree beneath `context/`, so original links remain usable.
Select linked attachments explicitly in the document's `attachments` list. Each
attachment takes `file` and optional `path`; its relevance and provenance are
recorded with the parent document. Use a separate context item for independently
sourced material. For originals outside the manifest directory,
set an item's `path` relative to `context/`; preserve the export's internal paths.
The helper rejects unsafe paths, duplicate destinations, links and special files.
It preserves original bytes, emits a deterministic tar with its size and SHA-256,
and never overwrites a finished archive. It does not execute source or fetch
additional content. Preserve caller-owned originals and completed archives.


For source-only preparation, supply only the `source` object in the manifest. The
helper emits `code/` without an index or context directory. The source layout is
the same with or without context; no descriptor is generated.
