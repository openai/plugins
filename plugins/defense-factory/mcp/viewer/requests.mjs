const views = {
  access: [],
  scans: [],
  repositories: [],
  report: ["handle"],
  collection: [
    "kind",
    "sort",
    "limit",
    "offset",
    "repositoryId",
    "scanId",
    "status",
    "mode",
    "query",
    "allowDefaultOrder",
  ],
  findings: ["offset", "query", "severity", "status", "repositoryId"],
  occurrences: ["offset", "query", "severity", "status", "scanId", "sort", "occurrenceHash"],
};
const properties = {
  view: { type: "string", enum: Object.keys(views) },
  kind: { type: "string", enum: ["scans", "repositories"] },
  status: { type: "string", enum: ["complete", "running", "failed", "canceled", "open", "closed"] },
  severity: { type: "string", enum: ["critical", "high", "medium", "low", "informational"] },
  mode: { type: "string", enum: ["standard", "diff", "deep"] },
  allowDefaultOrder: { type: "boolean" },
  repositoryId: { type: "string", pattern: "^[0-9a-f]{64}$" },
  scanId: { type: "string", pattern: "^[a-f0-9-]{36}$" },
  occurrenceHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
  handle: { type: "string", pattern: "^[a-f0-9]{64}$" },
  query: { type: "string", maxLength: 512 },
  sort: { type: "string", pattern: "^(name|updated|started|severity)_(asc|desc)$" },
  limit: { type: "integer", minimum: 1, maximum: 50 },
  offset: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
};
export const readSchema = {
  type: "object",
  properties,
  required: ["view"],
  additionalProperties: false,
};

export function validate(args) {
  const { view } = args;
  function assert(ok) {
    if (!ok) throw new Error("Invalid saved view request");
  }
  assert(Object.hasOwn(views, view));
  for (const [key, value] of Object.entries(args)) {
    assert(key === "view" || views[view].includes(key));
    const p = properties[key];
    if (p.type === "integer")
      assert(Number.isInteger(value) && value >= p.minimum && value <= p.maximum);
    else assert(typeof value === p.type);
    if (p.enum) assert(p.enum.includes(value));
    if (p.pattern) assert(new RegExp(p.pattern).test(value));
    if (p.maxLength) assert(value.length <= p.maxLength);
  }
  const { kind, scanId, mode, sort, handle, status } = args;
  if (view === "report") assert(handle);
  if (view === "collection") {
    assert(kind);
    if (kind === "repositories")
      assert(!mode && !scanId && !status && /^(name|updated)_/.test(sort));
    else assert((!sort || /^(name|started)_/.test(sort)) && !["open", "closed"].includes(status));
  } else if (status) assert(["open", "closed"].includes(status));
  if (view === "occurrences") assert(scanId && (!sort || sort.startsWith("severity_")));
}
