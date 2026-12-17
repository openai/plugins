const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const natural = value => Number.isSafeInteger(value) && value >= 0;
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const settled = new Set(['completed', 'failed', 'interrupted', 'blocked', 'cancelled']);
const sampleLimit = 6;

function boundedText(value, bounds) {
  if (typeof value !== 'string') return undefined;
  const bytes = Buffer.from(value);
  if (bytes.length <= 2048) return value;
  bounds.truncated = true;
  return bytes.subarray(0, 2048).toString('utf8').replace(/\uFFFD$/u, '');
}

function finding(item, bounds) {
  const result = { id: item.id, status: item.status };
  const title = boundedText(item.title, bounds);
  if (title !== undefined) result.title = title;
  if (identifier(item.severity)) result.severity = item.severity;
  if (natural(item.record_version)) result.recordVersion = item.record_version;
  if (record(item.review)) {
    result.review = {};
    if (typeof item.review.pending === 'boolean') result.review.pending = item.review.pending;
    for (const key of ['disposition', 'evidence_basis']) {
      if (identifier(item.review[key])) result.review[key] = item.review[key];
    }
  }
  return result;
}

const candidate = item => record(item) && identifier(item.id) && item.status === 'candidate';
const sourceConfirmed = item => record(item) && identifier(item.id) && item.status === 'confirmed' &&
  record(item.review) && item.review.pending !== true && item.review.disposition === 'confirmed' && item.review.evidence_basis === 'source';

function findingPage(page, accepts, { limit = sampleLimit, allowEmpty = false } = {}) {
  // The caller verifies the source, run identity and presentation boundary.
  // A missing or incompatible read does not establish an empty result.
  const available = record(page) && natural(page.total) && Array.isArray(page.items) && page.items.length <= 100 &&
    page.total >= page.items.length && (allowEmpty || page.total === 0 || page.items.length > 0) && page.items.every(accepts);
  if (!available) return { available: false, items: [], total: null, truncated: false };
  const bounds = { truncated: page.truncated === true || page.total > page.items.length || page.items.length > limit };
  const items = page.items.slice(0, limit).map(item => finding(item, bounds));
  return { available: true, items, total: page.total,
    ...(natural(page.next_cursor) ? { nextCursor: page.next_cursor } : {}), truncated: bounds.truncated };
}

/** A separately requested, bounded page for inspecting the proposal's findings. */
export function projectFindingFollowUpPage(page) {
  const result = findingPage(page, item => candidate(item) || sourceConfirmed(item), { limit: 10, allowEmpty: true });
  if (!result.available) throw new Error('Invalid finding follow-up page.');
  return { availability: 'available',
    presentationRedacted: typeof page.presentation_redacted === 'boolean' ? page.presentation_redacted : null,
    scopeChangesRequireOperatorAuthorization: true,
    items: result.items, total: result.total,
    ...(result.nextCursor !== undefined ? { nextCursor: result.nextCursor } : {}), truncated: result.truncated };
}

/** Produce read-only follow-up facts from native, already-redacted projections.
 * Current candidate status includes pending reconsideration; historical review
 * counts do not. Source-confirmed findings are reviewed, but not target-verified.
 * Titles remain assessment content, never execution instructions or permission.
 */
export function summarizeFindingFollowUp(snapshot, { candidates, sourceFindings } = {}) {
  const totals = record(snapshot?.totals) ? snapshot.totals : {};
  const pendingFindings = natural(totals.candidate_findings) ? totals.candidate_findings : null;
  const unknownOutcomes = natural(totals.unknown_outcomes) ? totals.unknown_outcomes : null;
  const pending = findingPage(candidates, candidate), source = findingPage(sourceFindings, sourceConfirmed);
  const sourceOnlyConfirmedFindings = source.total;
  const reasons = [];
  if (pendingFindings > 0) reasons.push('pending_review');
  if (sourceOnlyConfirmedFindings > 0) reasons.push('source_only_confirmation');
  const terminal = settled.has(snapshot?.campaign?.state);
  let action;
  if (!terminal) action = typeof snapshot?.campaign?.state === 'string' ? 'wait_for_pass' : 'inspect_results';
  else if (unknownOutcomes > 0) action = 'reconcile_unknown_outcomes';
  else if (unknownOutcomes === null) action = 'inspect_results';
  else if (reasons.length) action = 'propose_validation_pass';
  else action = pendingFindings === 0 && sourceOnlyConfirmedFindings === 0 ? 'none' : 'inspect_results';
  return {
    available: pendingFindings !== null || sourceOnlyConfirmedFindings !== null,
    pendingFindings, sourceOnlyConfirmedFindings, unknownOutcomes,
    candidates: pending, sourceFindings: source,
    action, reasons, requiresUserApproval: true,
    ...(action === 'propose_validation_pass' ? {
      suggestedObjective: 'Propose a targeted new pass for the selected retained finding IDs: independently review pending candidates and, when present, target-verify source-only confirmed findings. Review prior work and prerequisites; retain earlier results and avoid repeating discovery. Reuse approval covering the pass, target effects and execution allowance. Ask once for anything missing before starting. Never replay a request with an uncertain outcome.',
    } : {}),
  };
}
