import { originMessages } from './assessment-failure.mjs';

// Public diagnostics are constructed here, never copied from server messages.
// Fields are schema locations, not submitted paths. The HTTP layer bounds JSON.
export const restrictionIdMessage = 'Set id to a string of 1–64 ASCII letters, digits, underscores or hyphens, starting with a letter (for example, read-only).';
const modelFields = ['model', 'cyber_access_program', 'reasoning_effort'];
const limitFields = ['max_workers', 'max_worker_runs', 'max_work_items', 'max_requests'];
const targetProxyMessage = 'Use a boolean. Enable proxy mode only with explicit approval on native v5 or Fleet. Use one remote DNS target, no additional hosts and no callbacks. Supply the proxy URL only on the relay host.';
const invalidFieldMessages = new Map([
  ['capabilities.http.target_tls', 'For Fleet, bind up to eight distinct approved HTTPS origins to ca_file paths under inputs/ declared in materials.files. Each file must contain one public PEM CA certificate of at most 16 KiB.'],
  ['campaign.target_tls', 'Bind the single HTTPS proxy target on native v5 or up to eight distinct approved HTTPS origins on Fleet to declared ca_file inputs. Each file must contain one public PEM CA certificate of at most 16 KiB.'],
  ['campaign.target_proxy', targetProxyMessage],
  ['capabilities.http.target_proxy', targetProxyMessage],
]);
const inputSections = ['campaign', 'materials'];
const indexedFileFields = new Set(inputSections.flatMap(section =>
  ['path', 'size_bytes', 'sha256'].map(field => `${section}.files[].${field}`)));
const fields = new Set(['idempotency_key', 'id', 'previous_assessment_id', 'campaign_sha256', 'campaign_yaml', 'version',
  'campaign', 'campaign.compute', 'campaign.max_duration', 'campaign.worker_timeout', ...invalidFieldMessages.keys(),
  ...indexedFileFields, ...inputSections.flatMap(section =>
    ['files', 'source', 'source.archive', 'source.max_bytes', 'source.max_entries', 'source.max_metadata_bytes',
      'source.preparation_timeout'].map(field => `${section}.${field}`)),
  'campaign.standing_authorization.target_http.request_restrictions.id',
  'campaign.source.allow_private_key_material',
  ...[...modelFields, ...limitFields].map(field => `campaign.${field}`)]);
const messages = new Map(Object.entries({
  invalid_request: 'Check the request fields against the assessment API schema.',
  invalid_json: 'Send a valid JSON object as the request body.',
  invalid_request_fields: 'Include the required fields with their documented types and remove unknown fields.',
  json_required: 'Send the request with Content-Type: application/json.',
  request_too_large: 'Reduce the request body to the documented endpoint size limit.',
  invalid_idempotency_key: 'Use an idempotency key containing 1 to 256 UTF-8 bytes.',
  invalid_assessment_id: 'Use the assessment ID returned by create.',
  invalid_campaign_sha256: 'Use the campaign SHA-256 returned by create: 64 lowercase hexadecimal characters.',
  invalid_campaign_size: 'Provide a nonempty campaign YAML document no larger than 1 MiB in UTF-8.',
  invalid_request_restrictions_id: restrictionIdMessage,
  invalid_campaign_yaml: 'Provide one well-formed YAML document.',
  invalid_campaign_fields: 'Use a numeric version and a campaign mapping. Declare at most 32 files with path, unsigned size_bytes, and sha256. Check source option names and types; omit optional values instead of setting them to null.',
  invalid_campaign_duration: "Use a positive duration such as '1h' or '30m' within the returned limit.",
  invalid_campaign_compute: 'Set campaign.compute to hosted_fleet for Fleet. For the default runtime, omit the field or set it to local_orchestration. The legacy Fleet spelling hosted_swarm is also accepted.',
  campaign_compute_operator_required: 'Selecting Fleet compute requires CSR operator access.',
  campaign_model_override_not_allowed: 'Use expected_model_config for explicit campaign model settings. Different values require operator permission; cyber_access_program may be omitted for automatic selection. Do not silently replace a deliberate override or omission.',
  invalid_campaign_model_setting: 'Set model and reasoning_effort to nonempty strings. Omit cyber_access_program for automatic selection, or set it to a nonempty string. Use expected_model_config for the current service defaults; preserve deliberate omission.',
  campaign_resource_limit_exceeded: 'Use a positive integer within the current campaign limits. Keep smaller approved budgets; confirm any change to a deliberate setting.',
  explicit_campaign_request_budget_required: 'Set campaign.max_requests to the positive request budget authorized for this target. If no budget was approved, ask for it before resubmitting.',
  unsupported_campaign_version: 'Check which campaign versions Red supports. Preserve the approved version and report any incompatibility.',
  unsupported_yaml_structure: 'Remove YAML aliases, merge keys, duplicate mapping keys, and complex mapping keys.',
  invalid_file_path: 'Use a relative slash-separated file path without empty, dot, or parent segments, backslashes, colons, or control characters. Limit it to 1024 UTF-8 bytes and each segment to 255 bytes.',
  duplicate_file_path: 'Declare each input file path only once.',
  conflicting_file_paths: 'Do not declare a file path that is also a directory prefix of another file.',
  invalid_file_sha256: "Provide each file's SHA-256 as 64 lowercase hexadecimal characters.",
  file_size_exceeded: 'Reduce the size of the declared file identified by Red.',
  total_input_size_exceeded: 'Reduce the combined size of the declared inputs subject to Red’s aggregate limit.',
  invalid_source_archive: 'Select an archive under inputs/ with a .zip, .tar, .tar.gz, or .tgz extension.',
  source_file_not_declared: 'Add a matching campaign.files declaration with path, size_bytes, and sha256. Its path must match source.archive after removing the inputs/ prefix.',
  invalid_source_limits: 'Use positive source limits within Red’s hosted ceilings. Omit preparation_timeout or provide a nonempty value.',
}));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const number = value => Number.isSafeInteger(value) && value >= 0;

// Start conflicts expose only exact, static public guidance. Detailed admission
// reasons remain in service logs; never forward raw messages or private state.
const startConflictMessages = new Map([
  'This assessment has no accepted campaign. Review its configuration before starting.',
  'This assessment has changed. Refresh its status and review the current campaign before starting again.',
  'The assessment is not ready to start. Wait for the current execution, processing or cleanup to finish.',
  'Authorization for this assessment has changed. Check your access or contact support before restarting.',
  'Some assessment inputs are not ready. Check their uploads before starting again.',
  'A verified checkpoint is unavailable for this assessment. Contact support with the assessment ID before restarting.',
  'Saved assessment data required to start is unavailable. Contact support with the assessment ID.',
].map(message => [message, message]));
const legacyStartConflictMessages = new Map(Object.entries({
  draft_recreation_required: 'The assessment has no usable storage container. Investigate the original assessment before proposing an approved replacement.',
  input_retention_insufficient: 'An input or retained result does not have sufficient retention for this execution. Investigate required file retention before starting.',
  campaign_processing: 'The accepted campaign is still processing. Reconcile its readiness before another authorized start.',
  hosted_target_tls_runtime_required: 'Private target CAs require a runtime that advertises hosted_target_tls_v1.',
  hosted_target_proxy_runtime_required: 'Target proxy mode requires native_target_proxy_v1 for native v5 or hosted_target_proxy_v1 for Fleet.',
  retired_inference_mode: 'The selected inference mode is retired. Investigate runtime compatibility before starting.',
  runtime_selection_conflict: 'The selected runtime is incompatible with the prepared or retained execution. Investigate the runtime selection before starting.',
  assessment_stopped_by_operator: 'An operator stopped this assessment. Investigate the stop before proposing a separately authorized replacement.',
  unsupported_result_format: 'The retained result uses an unsupported archive format. Investigate result and runtime compatibility before starting.',
}));

export function projectStartConflict(value) {
  if (!record(value)) return {};
  const message = value.error === 'conflict' ? startConflictMessages.get(value.message)
    : legacyStartConflictMessages.get(value.error);
  return message ? { message } : {};
}

export function projectModelConfig(value, secrets = []) {
  if (!record(value) || !modelFields.every(field => typeof value[field] === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(value[field]) &&
      !secrets.some(secret => secret && value[field].includes(secret)))) return undefined;
  return Object.fromEntries(modelFields.map(field => [field, value[field]]));
}

// Only schema field names and a bounded, zero-based index can cross the
// API boundary. The service owns URL parsing and origin policy.
const originLists = new Set([
  'campaign.targets', 'campaign.additional_allowed_hosts', 'campaign.additional_origins',
  'capabilities.http.targets', 'capabilities.http.additional_allowed_hosts',
]);

function isOriginField(field) {
  if (typeof field !== 'string') return false;
  if (field === 'campaign.target' || field === 'campaign.allowed_remote_origins') return true;
  return originLists.has(field.replace(/\[(?:0|[1-9][0-9]{0,5})\]$/, ''));
}

function projectIssue(value) {
  if (!record(value)) return undefined;
  if (originMessages.has(value.code)) {
    if (!isOriginField(value.field)) return undefined;
    return { code: value.code, field: value.field, message: originMessages.get(value.code) };
  }
  if (value.field !== undefined && !fields.has(value.field)) return undefined;
  let message = value.code === 'invalid_request_field' ? invalidFieldMessages.get(value.field) : messages.get(value.code);
  if (value.code === 'source_file_not_declared' && value.field === 'materials.source.archive') {
    message = 'Add a matching materials.files declaration with path, size_bytes, and sha256. Its path must match materials.source.archive after removing the inputs/ prefix.';
  }
  if (!message) return undefined;
  if (value.file_index !== undefined && (!number(value.file_index) || value.file_index > 31 ||
      !indexedFileFields.has(value.field))) return undefined;
  for (const name of ['requested_seconds', 'max_supported_seconds']) {
    if (value[name] !== undefined && (value.code !== 'invalid_campaign_duration' || !number(value[name]) ||
        (name === 'max_supported_seconds' && value[name] === 0))) return undefined;
  }
  const result = { code: value.code, message };
  for (const name of ['field', 'file_index', 'requested_seconds', 'max_supported_seconds']) {
    if (value[name] !== undefined) result[name] = value[name];
  }
  return result;
}

export function projectValidation(value, secrets = []) {
  if (!record(value)) return { error: 'validation_diagnostics_unavailable', diagnostics_incomplete: true };
  const first = projectIssue({ ...value, code: value.error });
  const result = first ? { error: first.code, ...Object.fromEntries(Object.entries(first).filter(([key]) => key !== 'code')) }
    : { error: 'validation_diagnostics_unavailable' };
  const expected = projectModelConfig(value.expected_model_config, secrets);
  // Defaults describe policy independently of the first error's category.
  if (expected) result.expected_model_config = expected;
  let incomplete = value.issues_truncated === true || !first || (value.expected_model_config !== undefined && !expected);
  const limits = value.expected_campaign_resource_limits;
  if (limits !== undefined) {
    if (record(limits) && limitFields.every(key => number(limits[key]) && limits[key] > 0)) {
      result.expected_campaign_resource_limits = Object.fromEntries(limitFields.map(key => [key, limits[key]]));
    } else incomplete = true;
  }
  if (value.issues !== undefined) {
    // Never silently cap a complete issue list. 256 exceeds the bounded 32-file contract.
    if (!Array.isArray(value.issues) || value.issues.length > 256) incomplete = true;
    else {
      result.issues = value.issues.map(projectIssue).filter(Boolean);
      incomplete ||= result.issues.length !== value.issues.length;
    }
  }
  if (incomplete) result.diagnostics_incomplete = true;
  return result;
}

export function formatCampaignResult(result) {
  if (result.ok) return JSON.stringify(result);
  const lines = [];
  const issues = result.issues?.length ? result.issues : result.message ? [{ ...result, code: result.error }] : [];
  for (const issue of issues) {
    const location = [issue.field, issue.file_index === undefined ? undefined : `file index ${issue.file_index} (zero-based)`].filter(Boolean).join(', ');
    lines.push(`- ${location ? `${location}: ` : ''}${issue.message} [${issue.code}]`);
    if (issue.max_supported_seconds !== undefined) lines.push(`  Maximum: ${issue.max_supported_seconds} seconds.`);
    if (issue.requested_seconds !== undefined) lines.push(`  Requested: ${issue.requested_seconds} seconds.`);
  }
  if (result.expected_model_config) lines.push(`Expected model settings: ${JSON.stringify(result.expected_model_config)}`);
  if (result.expected_campaign_resource_limits) lines.push(`Hosted campaign ceilings: ${JSON.stringify(result.expected_campaign_resource_limits)}`);
  if (result.error === 'identity_environment_mismatch') lines.push('The active Codex login does not match the selected environment. Sign in to that environment; do not reuse another identity or guess model defaults.');
  if (result.diagnostics_incomplete) lines.push('Some validation error details could not be safely displayed. Check the assessment API schema before resubmitting.');
  const guidance = {
    review_campaign_origins: 'The service rejected the campaign. Keep proxy listeners out of the application origin list. Verify the approved URLs before correcting the YAML. Do not silently change schemes or scope. Reconcile any earlier uncertain request before editing.',
    prepare_source: 'Start was not sent. Review and bundle the full application source, match campaign.source.archive to campaign.files (v5) or materials.source.archive to materials.files (v6), and upload the matching bytes. Provide that reviewed source file path, size and SHA-256 when starting. Keep credentials in separate inputs. Campaign edits cannot change declared inputs or source archive selection. Check that the source file matches the approved campaign before taking further action.',
    review_inputs: 'Start was not sent. Read the same draft input manifest, verify the reviewed source and all required inputs are ready with matching sizes and SHA-256 hashes, and use its current revision. Preserve the approved campaign; do not blindly accept changed inputs.',
    review_restriction_id: 'For a fresh create, correct the ID and resubmit with the same key. If an earlier attempt may have created a draft, locate the existing assessment and edit it by ID. If its identity is uncertain, reconcile it before submitting changed YAML or using a new key.',
    correct_rejected_request: 'The request was rejected before a draft was created. Apply all authorized corrections, then resubmit once with the same rejected key. Explain denied overrides; do not silently replace deliberate settings.',
    correct_rejected_update: 'The campaign update was rejected. Apply only authorized corrections. Read the same assessment’s current status and review any changed revision or campaign digest before resubmitting. Declared inputs and source archive selection must remain unchanged. Editing does not authorize execution.',
    reconcile_original_request: 'Could not confirm whether the draft was created. Resubmit the exact original key and YAML bytes, preserving previous_assessment_id including its omission. Do not add or drop the predecessor, change the YAML, or create a new key.',
    reconcile_assessment: 'Read the same assessment’s status before taking further action. Verify its current campaign digest against the saved approved YAML before any authorized update or start.',
    reconcile_campaign_update: 'Read the same assessment’s status and compare the current campaign digest with the exact saved approved YAML. If the update took effect, use its accepted revision and digest for any separately authorized start. Otherwise review conflicts and settled runtime state before another update. Do not blindly replay the update, overwrite a competing edit, or start with an unconfirmed campaign.',
    create_follow_up: 'Campaign input declarations and source archive selection cannot be edited in place. Prepare a separate approved assessment with the required reviewed inputs. For a retained-context new pass, use previous_assessment_id only from a settled predecessor with a ready retained result. An unstarted draft has no result to reuse. Reconcile the original assessment before replacement; do not retry this edit or drop required source to bypass the conflict.',
    resolve_payload_conflict: 'This key was already accepted with different campaign YAML or a different predecessor. Retrieve the result using the original key and exact YAML bytes, preserving the original previous_assessment_id including its omission. The original request was accepted; do not correct it as a rejected request or create a replacement key.',
    review_follow_up_conflict: 'A follow-up conflict can mean that the predecessor is not settled or has no ready retained result, or that this key was already accepted with different YAML or predecessor. Read the predecessor status and retained result, and reconcile the saved original key, exact YAML and previous_assessment_id. Do not drop the predecessor, create an independent assessment, change the payload or mint a new key to bypass the conflict.',
    authenticate: 'Authentication failed. Restore sign-in for the selected environment; keep the saved request unchanged and do not switch identities as a workaround.',
    check_access: 'Access denied for the current account. Check its authorization; changing YAML cannot grant access.',
    inspect_rejection: 'The request was rejected, but complete error details are unavailable. Keep the saved request and investigate the error before resubmitting.',
  };
  if (result.recovery === 'correct_rejected_request' &&
      (result.error === 'invalid_idempotency_key' || result.issues?.some(issue => issue.code === 'invalid_idempotency_key'))) {
    lines.push('The request was rejected before a draft was created, and its key is invalid. Apply all authorized corrections and explicitly correct the invalid key before resubmitting once. This exception never applies to an uncertain request.');
  } else if (guidance[result.recovery]) lines.push(guidance[result.recovery]);
  if (result.httpStatus === 503) {
    lines.push('HTTP 503 may be temporary. Make up to three follow-up attempts after 5, 15, and 30 seconds within the remaining task deadline, using the same account and environment. Count status reads toward these three attempts. Handle routine recovery without asking the user to retry; report a temporary blocker only if it persists. Stop these retries when the response is no longer HTTP 503.');
    if (['reconcile_assessment', 'reconcile_campaign_update'].includes(result.recovery)) lines.push('Use these attempts to read the same assessment status; do not blindly replay the mutation. Continue from observed state if it already took effect.');
    else lines.push('Retry the same operation. To check draft creation, use the exact original key and YAML bytes, preserving previous_assessment_id including its omission. Do not guess model defaults.');
  }
  if (!lines.length) lines.push('Could not complete the campaign request. Check sign-in and the selected environment. Do not guess model defaults.');
  return lines.join('\n');
}
