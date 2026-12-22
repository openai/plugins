import { hash } from "node:crypto";
import { validate } from "./requests.mjs";

function scan({ scanId, ...row }) {
  return { ...row, id: scanId, kind: "local", phase: "reporting" };
}

function collection(read, request) {
  const {
    kind,
    query = "",
    status,
    mode,
    scanId,
    repositoryId,
    limit = 20,
    offset = 0,
    sort = "started_desc",
  } = request;
  const repositories = kind === "repositories";
  const records = repositories
    ? read({ view: "repositories", repositoryId })
    : read({ view: "scans", repositoryId }).map(scan);
  if (scanId && !records.some((row) => row.id === scanId)) throw new Error("Unknown scan");
  const name = (row) => (repositories ? row.name : row.repositoryName);
  const key = (row) =>
    sort.startsWith("name") ? name(row) : repositories ? row.latestScan.updatedAt : row.startedAt;
  const direction = sort.endsWith("_desc") ? -1 : 1;
  const search = query.trim().toLowerCase();
  const rows = records.filter(
    (row) =>
      (!scanId || row.id === scanId) &&
      (!status || row.status === status) &&
      (!mode || row.mode === mode) &&
      (name(row).toLowerCase().includes(search) || row.id.toLowerCase().includes(search)),
  );
  rows.sort((a, b) => direction * key(a).localeCompare(key(b)) || a.id.localeCompare(b.id));
  return {
    kind,
    sortable: true,
    filterable: true,
    rows: rows.slice(offset, offset + limit),
    total: rows.length,
    nextOffset: offset + limit < rows.length ? offset + limit : null,
  };
}

export function readView(read, request) {
  validate(request);
  if (request.view === "collection") return collection(read, request);
  const result = read(request);
  switch (request.view) {
    case "scans":
      return result.map(scan);
    case "report":
      return { ...result, codeEvidence: [] };
    case "findings":
      return {
        ...result,
        supportsFiltering: true,
        supportsRepositoryFilter: true,
        findings: result.findings.map(
          ({
            findingId,
            repositoryName,
            severity,
            locationPath,
            occurrenceId,
            scanId,
            ...row
          }) => ({
            ...row,
            id: findingId,
            repository: repositoryName,
            severity: severity.level,
            relativePath: locationPath,
            reportSource: hash("sha256", scanId + ":" + hash("sha256", occurrenceId)),
          }),
        ),
      };
    case "occurrences":
      return {
        ...result,
        supportsFiltering: true,
        supportsOccurrenceLookup: true,
        sortable: true,
        findings: result.findings.map(({ location, ...row }) => ({
          ...row,
          ...(location && {
            relativePath: location.path,
            lineRange: { startLine: location.startLine, endLine: location.endLine },
          }),
        })),
      };
    default:
      return result;
  }
}
