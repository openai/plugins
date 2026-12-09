import { summarizeFindingFollowUp, projectFindingFollowUpPage } from './finding-follow-up.mjs';

const fail = message => new Error(message);

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const natural = value => Number.isSafeInteger(value) && value >= 0;

// Inputs already passed the native presentation/redaction boundary. Copy only
// follow-up facts; configuration, credentials, leases and raw evidence stay out.
function followUpProjection() {
  const bounds = { truncated: false };
  bounds.text = (value, maximum = 2048) => {
    if (typeof value !== 'string') return undefined;
    const bytes = Buffer.from(value);
    if (bytes.length <= maximum) return value;
    bounds.truncated = true;
    return bytes.subarray(0, maximum).toString('utf8').replace(/\uFFFD$/u, '');
  };
  bounds.list = (value, project, limit = 8) => {
    if (!Array.isArray(value)) return [];
    if (value.length > limit) bounds.truncated = true;
    const selected = value.slice(0, limit).map(project).filter(value => value !== undefined);
    if (selected.length !== Math.min(value.length, limit)) bounds.truncated = true;
    return selected;
  };
  bounds.id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value) ? value : undefined;
  bounds.work = item => {
    if (!record(item) || !bounds.id(item.id)) return undefined;
    const value = {};
    for (const key of ['id', 'state', 'kind', 'outcome', 'blocked_reason', 'execution_phase', 'parent_id', 'handoff_id', 'resolved_by', 'continued_by']) {
      const field = bounds.id(item[key]);
      if (field !== undefined) value[key] = field;
    }
    for (const key of ['origin', 'path', 'hypothesis', 'reason', 'execution_reason']) {
      const field = bounds.text(item[key]);
      if (field !== undefined) value[key] = field;
    }
    if (natural(item.last_updated_pass)) value.last_updated_pass = item.last_updated_pass;
    const condition = item.reopen_condition;
    if (item.state === 'blocked' && record(condition) && ['source', 'authorization', 'worker_result', 'needs_planning'].includes(condition.kind)) {
      // The native 2 KiB admission limit applies before masking. Keep
      // the full public requirement or explicitly withhold oversized data.
      let requirement;
      if (typeof condition.requirement === 'string') {
        if (Buffer.byteLength(condition.requirement) <= 128 * 1024) requirement = condition.requirement;
        else bounds.truncated = true;
      }
      const dependency = bounds.id(condition.dependency_work_id);
      if (requirement && (condition.kind !== 'worker_result' || dependency)) {
        value.reopen_condition = { kind: condition.kind, requirement };
        if (condition.kind === 'worker_result') value.reopen_condition.dependency_work_id = dependency;
      }
    }
    if (typeof item.unknown_outcome === 'boolean') value.unknown_outcome = item.unknown_outcome;
    value.prerequisites = bounds.list(item.prerequisites, entry => {
      const workId = bounds.id(entry?.work_id);
      return workId ? { work_id: workId, ...(natural(entry.generation) ? { generation: entry.generation } : {}) } : undefined;
    });
    return value;
  };
  bounds.post = item => {
    if (!record(item) || !bounds.id(item.id)) return undefined;
    const value = {};
    for (const key of ['id', 'parent_id', 'thread_id']) {
      const field = bounds.id(item[key]);
      if (field !== undefined) value[key] = field;
    }
    for (const [key, maximum] of [['title', 4096], ['excerpt', 8192], ['body', 128 * 1024]]) {
      const field = bounds.text(item[key], maximum);
      if (field !== undefined) value[key] = field;
    }
    for (const key of ['sequence', 'offset', 'next_offset', 'total_body_bytes']) {
      if (natural(item[key])) value[key] = item[key];
    }
    if (typeof item.has_more === 'boolean') value.has_more = item.has_more;
    return value;
  };
  return bounds;
}

export function summarizeFollowUpContext(snapshot, { offset = 0, limit = 6, resources = {} } = {}) {
  if (!record(snapshot?.campaign) || !record(snapshot?.totals) || !natural(offset) || !natural(limit) || limit < 1 || limit > 10) throw fail('Invalid follow-up context.');
  const bounds = followUpProjection(), campaign = snapshot.campaign;
  const metadata = resources.campaign?.campaign ?? campaign;
  const monitor = Object.hasOwn(resources, 'updates') ? resources.updates?.safety_monitor : snapshot.safety_monitor;
  const scope = Object.hasOwn(resources, 'scope') ? resources.scope : snapshot.scope;
  const work = Object.hasOwn(resources, 'work') ? resources.work?.items : snapshot.work;
  const questions = monitor?.scope_questions, suggestions = resources.campaign ? metadata.follow_ups ?? [] : metadata.follow_ups;
  const origins = scope?.approved_origins;
  const page = (values, maximum) => bounds.list(Array.isArray(values) ? values.slice(offset) : undefined, value => bounds.text(value, maximum), limit);
  const context = {
    presentationRedacted: typeof campaign.presentation_redacted === 'boolean' ? campaign.presentation_redacted : null,
    scopeChangesRequireOperatorAuthorization: true,
    ...(natural(campaign.pass) && campaign.pass > 0 ? { nativePass: campaign.pass } : {}),
    ...(typeof campaign.report_label === 'string' ? { reportLabel: bounds.text(campaign.report_label, 128) } : {}),
    scope: {
      approvedOriginsAvailable: Array.isArray(origins),
      approvedOrigins: page(origins, 1024),
      approvedOriginCount: Array.isArray(origins) ? origins.length : null,
      monitorAvailability: campaign.safety_monitor_disabled === true ? 'disabled' : monitor ? 'available' : 'unavailable',
      questionsAvailable: Array.isArray(questions),
      questions: page(questions, 8192),
      questionCount: Array.isArray(questions) ? questions.length : null,
      ...(monitor?.intervention ? { intervention: bounds.text(monitor.intervention, 128) } : {}),
      ...(monitor?.reason ? { reason: bounds.text(monitor.reason) } : {}),
    },
    followUpsAvailable: Array.isArray(suggestions),
    followUps: page(suggestions, 4096),
    followUpCount: Array.isArray(suggestions) ? suggestions.length : null,
    workDetailsAvailable: Array.isArray(work),
    // Historical states and later resolutions are supplied together. A blocked
    // or interrupted row alone does not establish a current authorization hold.
    attentionWork: bounds.list(Array.isArray(work) ? work.filter(item =>
      (!natural(campaign.pass) || !natural(item.last_updated_pass) || item.last_updated_pass === campaign.pass) &&
      !item.continued_by && (['blocked', 'interrupted'].includes(item.state) || item.prerequisites?.length || item.resolved_by)) : undefined, bounds.work),
    heldWorkDetailsAvailable: false, // The current native WorkView omits holds.
    validation: summarizeFindingFollowUp(snapshot, { candidates: resources.candidates, sourceFindings: resources.sourceFindings }),
    budgets: { available: campaign.budgets?.available === true },
    security: { available: record(snapshot.security) },
  };
  if (typeof snapshot.security?.isolation_status === 'string') context.security.isolation_status = bounds.text(snapshot.security.isolation_status, 128);
  for (const key of ['worker_isolation_failures', 'campaign_isolation_failures']) {
    if (natural(snapshot.security?.[key])) context.security[key] = snapshot.security[key];
  }
  if (typeof snapshot.security?.audit_budget_exhausted === 'boolean') context.security.audit_budget_exhausted = snapshot.security.audit_budget_exhausted;
  if (natural(snapshot.security?.isolation_failures)) context.security.isolation_failures = snapshot.security.isolation_failures;
  if (typeof scope?.audit_budget_exhausted === 'boolean') context.security.audit_budget_exhausted = scope.audit_budget_exhausted;
  for (const key of ['max_requests', 'admitted_requests', 'max_work_items', 'work_items', 'campaign_duration_ms', 'lifetime_remaining_ms']) {
    if (natural(campaign.budgets?.[key])) context.budgets[key] = campaign.budgets[key];
  }
  if (typeof campaign.budgets?.duration_running === 'boolean') context.budgets.duration_running = campaign.budgets.duration_running;
  if (natural(metadata.max_worker_runs)) context.budgets.max_worker_runs = metadata.max_worker_runs;
  const workerCounts = ['starting_workers', 'running_workers', 'stopped_workers'].map(key => snapshot.totals[key]);
  if (workerCounts.every(natural)) context.budgets.worker_launches = workerCounts.reduce((total, count) => total + count, 0);
  const next = offset + limit;
  if ([origins, questions, suggestions].some(values => Array.isArray(values) && values.length > next)) context.nextOffset = next;
  if (natural(resources.work?.next_cursor)) context.workNextCursor = resources.work.next_cursor;
  if (natural(resources.work?.total)) context.workCount = resources.work.total;
  context.truncated = bounds.truncated || snapshot.truncated === true || resources.work?.truncated === true;
  return context;
}

export function projectFollowUpPage(resource, page) {
  if (resource === 'findings') return projectFindingFollowUpPage(page);
  if (!['work', 'board'].includes(resource) || !record(page) || !Array.isArray(page.items)) throw fail('Invalid follow-up page.');
  const bounds = followUpProjection();
  const result = { availability: 'available', presentationRedacted: typeof page.presentation_redacted === 'boolean' ? page.presentation_redacted : null,
    scopeChangesRequireOperatorAuthorization: true,
    items: bounds.list(page.items, resource === 'work' ? bounds.work : bounds.post, 10) };
  for (const key of ['sequence', 'total', 'next_cursor', 'next_sequence', 'next_rank', 'indexed_through']) {
    if (natural(page[key])) result[key] = page[key];
  }
  if (typeof page.has_more === 'boolean') result.has_more = page.has_more;
  result.truncated = bounds.truncated || page.truncated === true;
  return result;
}

