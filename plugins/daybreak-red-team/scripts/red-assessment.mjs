import { assessmentFailureMessage, originMessages, startupFailure } from './assessment-failure.mjs';
import { projectStartConflict, projectValidation } from './campaign-validation.mjs';
import { assertLocalPath, checkLocalAccess, checkPathLocality } from './local-file-access.mjs';
import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { getHostedAuth, viewerPrincipal, InactiveChatGPTSessionError, IdentityEnvironmentMismatchError } from './codex-auth.mjs';
import { InvalidTargetCA, uploadInput, validInputSize } from './red-inputs.mjs';
import { resolveBackendSelection, hostedBase } from './red-backend.mjs';
import { request as nativeRequest } from './red-http.mjs';
import { assessmentBinding } from './viewer-bindings.mjs';
import { annotateViewerError, inheritViewerError, networkFailure } from './viewer-diagnostics.mjs';
import { saveResultArchive } from './result-archive.mjs';
import { integrity as validFindings, validGzipResult } from './result-gzip.mjs';
import { checkRelayDirectory, writeRelayFile } from './relay-file-access.mjs';

const phases = new Set(['draft', 'provisioning', 'waiting_for_relay', 'running', 'exporting', 'finalizing', 'completed', 'cancelled', 'failed']);
const terminalPhases = new Set(['completed', 'cancelled', 'failed']);
const relayRequiredPhases = new Set(['waiting_for_relay', 'running']);

function relayRequired(value) {
  if (value.relay_required !== undefined && typeof value.relay_required !== 'boolean') throw unavailable();
  return relayRequiredPhases.has(value.phase) && value.relay_required !== false;
}
const nativeOutcomes = new Set(['completed', 'failed', 'interrupted', 'not_started_cancelled', 'not_started_expired', 'unknown']);
const nativeReports = new Set(['complete', 'limited', 'blocked', 'unknown']);
const workerFailures = new Set(['worker_assignment_not_claimed', 'worker_startup_protection_conflict', 'model_unavailable', 'model_approval_incompatible',
  'model_capacity_exhausted', 'codex_authentication_required', 'unknown']);
const failureCategories = new Set(['user', 'system', 'unknown']);

function campaignStatus(value) {
  if (!value || !nativeOutcomes.has(value.outcome) || !nativeReports.has(value.report_status) ||
      !workerFailures.has(value.worker_failure_code)) return;
  let workerFailureCode = value.worker_failure_code;
  if (workerFailureCode === 'unknown' && value.access_program_rejected === true) {
    workerFailureCode = 'invalid_access_program';
  } else if (workerFailureCode === 'worker_assignment_not_claimed' && value.startup_protection_conflict === true) {
    workerFailureCode = 'worker_startup_protection_conflict';
  }
  return { outcome: value.outcome, reportStatus: value.report_status, workerFailureCode };
}
const unavailable = () => new Error('Assessment request unavailable. Check sign-in and network access.');
const credential = value => typeof value === 'string' && /^[A-Za-z0-9+/_=.-]{1,32768}$/.test(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export function isFleetCompute(value) {
  return value === 'hosted_fleet' || value === 'hosted_swarm';
}

// Only hosted_execution_id identifies the current execution as Fleet. Hosted
// findings support and native archives can both survive a change of runtime.
function fleetCampaign(value, transport) {
  if (value.hosted_execution_id == null) return;
  if (!id(value.hosted_execution_id)) throw unavailable();
  // Outputs ignores fragments when comparing links. Keep the raw assessment
  // ID in the client-side route and use a stable digest in the HTTP query.
  const cid = createHash('sha256').update(value.id).digest('hex').slice(0, 32);
  return { compute: 'hosted_fleet',
    hosted_findings_available: value.hosted_findings_support === 'hosted_v1',
    daybreak_campaign_url: `${transport.chatgptOrigin}/mcp-app/connector_openai_defense_factory/open_defense_factory?cid=${cid}#/assessments/${encodeURIComponent(value.id)}` };
}

// Shared by status, campaign discovery and the preflight for each Fleet read.
export function assessmentSummary(value, transport, assessmentId) {
  if (!value || !id(value.id) || (assessmentId && value.id !== assessmentId) || !phases.has(value.phase) ||
      typeof value.cancel_requested !== 'boolean') throw unavailable();
  return { id: value.id, phase: value.phase, cancel_requested: value.cancel_requested,
    terminal: terminalPhases.has(value.phase), ...fleetCampaign(value, transport) };
}

export async function acquireSession(acquire, transport, { signal, refreshToken = true } = {}) {
  const session = await acquire({ refreshToken, signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]),
    expectedEnvironment: transport.environment });
  if (session.kind === 'apiKey') {
    if (!credential(session.token)) throw unavailable();
    hostedBase(transport, session);
    return session;
  }
  if (!credential(session.token) || !/^[A-Za-z0-9_-]{1,128}$/.test(session.accountId ?? '')) throw unavailable();
  if (session.identityEnvironment !== transport.environment) throw new IdentityEnvironmentMismatchError();
  return session;
}

export function redHeaders(session) {
  if (session.kind === 'apiKey') return { Authorization: `Bearer ${session.token}`, Accept: 'application/json' };
  return { Authorization: `Bearer ${session.token}`, 'ChatGPT-Account-ID': session.accountId, Accept: 'application/json' };
}

const identityMismatch = (error, environment) => error instanceof IdentityEnvironmentMismatchError ?
  { ok: false, environment, stage: 'session', error: 'identity_environment_mismatch' } : undefined;

/** Call the selected Codex Security Red API.
 * Authenticate at the public gateway with the current account for each call.
 * Keep the bearer in memory. Dependencies are injectable for offline tests.
 */
async function callAssessment(action, input, {
  acquire = getHostedAuth, requestImpl = nativeRequest, transport = resolveBackendSelection(), signal,
} = {}) {
  const assessmentId = input.assessmentId;
  const sha = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
  if (!['create', 'config'].includes(action) && !id(assessmentId)) throw new Error('Provide a valid assessment ID.');
  let body;
  if (action === 'create') {
    const { idempotencyKey, campaignYaml, previousAssessmentId } = input;
    if (typeof idempotencyKey !== 'string' || !idempotencyKey || Buffer.byteLength(idempotencyKey) > 256 ||
        typeof campaignYaml !== 'string' || !campaignYaml || Buffer.byteLength(campaignYaml) > 1048576 ||
        campaignYaml.includes('\0')) throw new Error('Provide nonempty campaign YAML of at most 1 MiB without NUL characters, and an idempotency key of 1 to 256 UTF-8 bytes.');
    if (previousAssessmentId !== undefined && !id(previousAssessmentId)) {
      throw new Error('Provide the previous assessment ID returned by Red.');
    }
    body = JSON.stringify({ idempotency_key: idempotencyKey, campaign_yaml: campaignYaml,
      ...(previousAssessmentId === undefined ? {} : { previous_assessment_id: previousAssessmentId }) });
  } else if (action === 'update') {
    if (typeof input.campaignYaml !== 'string' || !input.campaignYaml ||
        Buffer.byteLength(input.campaignYaml) > 1048576 || input.campaignYaml.includes('\0') ||
        typeof input.expectedRevision !== 'string' || !input.expectedRevision ||
        Buffer.byteLength(input.expectedRevision) > 4096) {
      throw new Error('Provide the current assessment revision and complete approved campaign YAML of at most 1 MiB without NUL characters.');
    }
    body = JSON.stringify({ expected_revision: input.expectedRevision, campaign_yaml: input.campaignYaml });
  } else if (action === 'start') {
    const source = input.sourceFile;
    if (!source || typeof source.path !== 'string' || source.path.length > 1024 ||
        !/\.(zip|tar|tar\.gz|tgz)$/.test(source.path) || source.path.startsWith('inputs/') ||
        source.path.split('/').some(part => !part || part === '.' || part === '..') ||
        /[\\:\x00-\x1f\x7f]/.test(source.path) || !sha(source.sha256) ||
        !Number.isSafeInteger(source.sizeBytes) || source.sizeBytes < 1) {
      return { ok: false, start_sent: false, error: 'source_required', recovery: 'prepare_source' };
    }
    if (typeof input.expectedRevision !== 'string' || !input.expectedRevision ||
        Buffer.byteLength(input.expectedRevision) > 4096 || !sha(input.campaignSha256)) {
      throw new Error('Provide the assessment’s current revision and the SHA-256 of its approved campaign YAML.');
    }
    body = JSON.stringify({ expected_revision: input.expectedRevision, campaign_sha256: input.campaignSha256 });
  }
  const environment = transport.environment;
  if (!transport.enabled) return { ok: false, environment, error: 'not_enabled' };
  let stage = 'session';
  const fetchAssessment = (url, options = {}) => fetch(url, { ...options,
    signal: AbortSignal.any([...(options.signal ? [options.signal] : []), ...(signal ? [signal] : [])]),
  });
  try {
    signal?.throwIfAborted();
    const session = await acquireSession(acquire, transport, { signal, refreshToken: action !== 'status' });
    const headers = redHeaders(session);
    if (action === 'start') {
      // Bind readiness and start to the same freshly acquired actor. The API
      // still checks expected_revision atomically when accepting the start.
      stage = 'inputs';
      const readiness = await requestImpl(`${hostedBase(transport, session)}/assessments/${assessmentId}/files`, headers, true, fetchAssessment);
      const blocked = { ok: false, environment, stage, httpStatus: readiness.status, start_sent: false };
      if (readiness.status !== 200) return { ...blocked, error: 'input_readiness_unavailable',
        recovery: readiness.status === 401 ? 'authenticate' : readiness.status === 403 ? 'check_access' : 'review_inputs' };
      const manifest = projectFileManifest(readiness.data);
      if (manifest.revision !== input.expectedRevision) return { ...blocked,
        error: 'input_revision_changed', recovery: 'review_inputs' };
      const source = manifest.files.find(file => file.path === input.sourceFile.path);
      if (!source || source.sha256 !== input.sourceFile.sha256 || source.sizeBytes !== input.sourceFile.sizeBytes) {
        return { ...blocked, error: 'source_mismatch', recovery: 'prepare_source' };
      }
      if (manifest.files.some(file => file.status !== 'ready')) return { ...blocked,
        error: 'inputs_not_ready', recovery: 'review_inputs' };
    }
    stage = 'api';
    const path = action === 'config' ? '/campaign-config' : action === 'create' ? '/assessments' :
      `/assessments/${assessmentId}${action === 'cancel' ? '/cancel' : action === 'start' ? '/start' : ''}`;
    const method = action === 'update' ? 'PATCH' : ['status', 'config'].includes(action) ? 'GET' : 'POST';
    const campaignMutation = ['create', 'update', 'start'].includes(action);
    const response = await requestImpl(`${hostedBase(transport, session)}${path}`, {
      ...headers,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    }, true, fetchAssessment, method, body, undefined, undefined, { readForbiddenValidation: campaignMutation });
    if (response.status !== 200 && !(action === 'start' && response.status === 202)) {
      const failure = { ok: false, environment, stage, httpStatus: response.status };
      if (response.status === 403 && campaignMutation &&
          response.data?.error === 'campaign_compute_operator_required' && response.data?.field === 'campaign.compute') {
        return { ...failure, ...projectValidation(response.data, [session.token, session.accountId].filter(Boolean)), recovery: 'check_access' };
      }
      if (response.status === 401 || response.status === 403) return { ...failure,
        error: response.status === 401 ? 'authentication_failed' : 'access_denied',
        recovery: response.status === 401 ? 'authenticate' : 'check_access' };
      if (campaignMutation && [400, 422].includes(response.status)) {
        const diagnostics = projectValidation(response.data, [session.token, session.accountId].filter(Boolean));
        if ((action === 'create' || action === 'update') && originMessages.has(diagnostics.error)) {
          return { ...failure, ...diagnostics, recovery: 'review_campaign_origins' };
        }
        if (action === 'create' && diagnostics.error === 'invalid_request_restrictions_id') {
          return { ...failure, ...diagnostics, recovery: 'review_restriction_id' };
        }
        return { ...failure, ...diagnostics, recovery: action === 'update' ?
          (diagnostics.diagnostics_incomplete ? 'inspect_rejection' : 'correct_rejected_update') : action === 'start' ? 'reconcile_assessment' :
          diagnostics.diagnostics_incomplete ? 'inspect_rejection' : 'correct_rejected_request' };
      }
      if (action === 'update' && response.status === 409 && response.data?.error === 'campaign_inputs_changed') {
        return { ...failure, error: 'campaign_inputs_changed', recovery: 'create_follow_up' };
      }
      if (response.status === 409) return { ...failure, error: 'conflict',
        ...(action === 'start' ? projectStartConflict(response.data) : {}),
        recovery: action === 'update' ? 'reconcile_campaign_update' : action === 'create' && input.previousAssessmentId !== undefined ? 'review_follow_up_conflict' :
          action === 'create' ? (response.data?.error === 'conflict' ?
          'resolve_payload_conflict' : 'reconcile_original_request') : 'reconcile_assessment' };
      return { ...failure, ...(['POST', 'PATCH'].includes(method) ? { error: 'outcome_uncertain',
        recovery: action === 'update' ? 'reconcile_campaign_update' : action === 'create' ? 'reconcile_original_request' : 'reconcile_assessment' } : { error: 'unavailable' }) };
    }
    if (action === 'config') {
      if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data)) throw unavailable();
      return { ok: true, environment, httpStatus: response.status, config: response.data };
    }
    const value = response.data;
    const summary = assessmentSummary(value, transport, assessmentId);
    const fleet = isFleetCompute(summary.compute);
    if (campaignMutation) {
      const campaign = value.campaign;
      if (typeof value.revision !== 'string' || !value.revision || value.revision.length > 4096 ||
          !campaign || !sha(campaign.sha256) || !Number.isSafeInteger(campaign.size_bytes) ||
          campaign.size_bytes < 1 || campaign.size_bytes > 1048576 ||
          (['create', 'update'].includes(action) && (campaign.sha256 !== createHash('sha256').update(input.campaignYaml).digest('hex') ||
            campaign.size_bytes !== Buffer.byteLength(input.campaignYaml))) ||
          (action === 'update' && value.phase !== 'draft' && !terminalPhases.has(value.phase)) ||
          (action === 'start' && campaign.sha256 !== input.campaignSha256)) throw unavailable();
      return { ok: true, environment, httpStatus: response.status,
        assessment: { ...summary, revision: value.revision, relay_required: relayRequired(value),
          campaign: { sha256: campaign.sha256, size_bytes: campaign.size_bytes } } };
    }
    const failureMessage = value.phase === 'failed' ? assessmentFailureMessage(value.failure) : undefined;
    const knownFailure = assessmentFailureMessage(value.failure);
    const failure = knownFailure ? { code: value.failure.code,
      category: failureCategories.has(value.failure.category) ? value.failure.category : 'unknown',
      ...(phases.has(value.failure.during) ? { during: value.failure.during } : {}) } : undefined;
    const native = campaignStatus(value.campaign_status);
    const hasStopStatus = (value.phase === 'completed' && value.stop_status === 'time_limit_reached') ||
      (value.phase === 'cancelled' && value.stop_status === 'stopped');
    // A later start uses the current opaque revision and approved campaign
    // digest. Project only the digest/size, never its private storage reference.
    const restart = {};
    if (value.revision !== undefined) {
      if (typeof value.revision !== 'string' || !value.revision || value.revision.length > 4096) throw unavailable();
      restart.revision = value.revision;
    }
    if (value.campaign != null) {
      if (!sha(value.campaign.sha256) || !Number.isSafeInteger(value.campaign.size_bytes) ||
          value.campaign.size_bytes < 1 || value.campaign.size_bytes > 1048576) throw unavailable();
      restart.campaign = { sha256: value.campaign.sha256, size_bytes: value.campaign.size_bytes };
    }
    const resultAvailable = input.includeResultAvailability && !fleet && terminalPhases.has(value.phase) && validGzipResult(value.result);
    // Project lifecycle and fixed failure guidance; never reflect raw bodies, errors, headers,
    // campaigns, result URLs, or relay credentials to the model or a web view.
    return { ok: true, environment, httpStatus: response.status,
      assessment: { ...summary, relay_required: relayRequired(value), ...restart,
        ...(hasStopStatus ? { stop_status: value.stop_status } : {}),
        ...(!fleet && validFindings(value.findings_archive) ? { findings_archive_available: true } : {}),
        ...(failureMessage ? { failureMessage } : {}),
        ...(failure ? { failure } : {}),
        ...(native ? { campaignStatus: native } : {}),
        // Red retains an earlier result throughout a restarted execution. Never
        // hand a live viewer back to that historical archive during export.
        ...(input.includeResultAvailability ? { result_available: resultAvailable } : {}),
        ...(resultAvailable ? { result_sha256: value.result.stored.sha256 } : {}) } };
  } catch (error) {
    const mismatch = identityMismatch(error, environment);
    if (mismatch) return mismatch;
    if (stage === 'inputs') return { ok: false, environment, stage, start_sent: false,
      error: 'input_readiness_unavailable', recovery: 'review_inputs', ...networkFailure(error) };
    const failure = { ok: false, environment, stage,
      error: !['status', 'config'].includes(action) && stage === 'api' ? 'outcome_uncertain' : 'unavailable',
      ...(!['status', 'config'].includes(action) && stage === 'api' ? { recovery: action === 'update' ?
        'reconcile_campaign_update' : action === 'create' ? 'reconcile_original_request' : 'reconcile_assessment' } : {}) };
    // Preserve safe transport classification for viewer startup without changing
    // the control API projection or retaining the underlying exception.
    return input.includeResultAvailability ? inheritViewerError(failure,
      annotateViewerError(error, { stage: 'assessment_status', upstreamStage: stage })) : { ...failure, ...networkFailure(error) };
  }
}

export const readCampaignConfig = dependencies => callAssessment('config', {}, dependencies);
export const readAssessment = (input, dependencies) => callAssessment('status', input, dependencies);
export const readAssessmentAvailability = (input, dependencies) => callAssessment('status', { ...input, includeResultAvailability: true }, dependencies);
export const cancelAssessment = (input, dependencies) => callAssessment('cancel', input, dependencies);
export const createAssessment = (input, dependencies) => callAssessment('create', input, dependencies);
export const updateCampaign = (input, dependencies) => callAssessment('update', input, dependencies);
export const startAssessment = (input, dependencies) => callAssessment('start', input, dependencies);

function projectFileManifest(manifest) {
  if (typeof manifest?.revision !== 'string' || !manifest.revision || manifest.revision.length > 4096 ||
      !Array.isArray(manifest.files) || manifest.files.length > 32) throw unavailable();
  const paths = new Set();
  const files = manifest.files.map(file => {
    if (typeof file?.path !== 'string' || !file.path || file.path.length > 1024 ||
        paths.has(file.path) || file.upload_id !== createHash('sha256').update(file.path).digest('hex') ||
        !validInputSize(file) ||
        !/^[0-9a-f]{64}$/.test(file.sha256) ||
        !['missing', 'uploading', 'pending', 'ready'].includes(file.status)) throw unavailable();
    paths.add(file.path);
    return { path: file.path, sizeBytes: file.size_bytes, sha256: file.sha256, status: file.status };
  });
  return { revision: manifest.revision, files };
}

// Reacquire identity for each API operation. A failed mutation is never replayed.
async function fileApi(path, method, body, { acquire, requestImpl, transport, signal, maxJsonBytes }) {
  const session = await acquireSession(acquire, transport, { signal });
  const fetchControl = signal ? (url, options) => fetch(url, { ...options,
    signal: AbortSignal.any([signal, options.signal]),
  }) : fetch;
  return requestImpl(`${hostedBase(transport, session)}${path}`, {
    ...redHeaders(session),
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
  }, true, fetchControl, method, body === undefined ? undefined : JSON.stringify(body), undefined, undefined,
  { maxJsonBytes });
}

/** Discover only the owned draft's declared inputs and their ready state. */
export async function listAssessmentFiles({ assessmentId }, {
  acquire = getHostedAuth, requestImpl = nativeRequest, transport = resolveBackendSelection(),
} = {}) {
  const environment = transport.environment;
  if (!transport.enabled) return { ok: false, environment, error: 'not_enabled' };
  if (typeof assessmentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId)) {
    return { ok: false, environment, error: 'invalid_input' };
  }
  try {
    const response = await fileApi(`/assessments/${assessmentId}/files`, 'GET', undefined,
      { acquire, requestImpl, transport });
    if (response.status !== 200) return { ok: false, environment, stage: 'files', httpStatus: response.status };
    return { ok: true, environment, assessmentId, ...projectFileManifest(response.data) };
  } catch (error) {
    return identityMismatch(error, environment) ??
      { ok: false, environment, stage: 'files', error: 'unavailable', ...networkFailure(error) };
  }
}

/** Upload one campaign-declared input, then confirm Red's authoritative ready state. */
export async function uploadFile({ assessmentId, path, localPath, expectedRevision, targetCA }, {
  acquire = getHostedAuth, requestImpl = nativeRequest, transport = resolveBackendSelection(), fetchImpl = fetch, signal,
} = {}) {
  const environment = transport.environment;
  if (!transport.enabled) return { ok: false, environment, error: 'not_enabled' };
  if (typeof assessmentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ||
      typeof path !== 'string' || !path || path.length > 1024 ||
      typeof localPath !== 'string' || !isAbsolute(localPath) ||
      typeof expectedRevision !== 'string' || !expectedRevision || typeof targetCA !== 'boolean') {
    return { ok: false, environment, error: 'invalid_input' };
  }
  const endpoint = `/assessments/${assessmentId}/files`;
  let mutationSent = false;
  try {
    let initial;
    const active = acquire;
    const changed = new AbortController();
    acquire = async options => {
      changed.signal.throwIfAborted();
      let session;
      try {
        session = await active(options);
      } catch (error) {
        if (error instanceof InactiveChatGPTSessionError || error instanceof IdentityEnvironmentMismatchError) changed.abort();
        throw error;
      }
      initial ??= session;
      if (session.kind !== initial.kind || (initial.kind === 'apiKey' && session.token !== initial.token)) {
        changed.abort();
        throw unavailable();
      }
      return session;
    };
    const listed = await fileApi(endpoint, 'GET', undefined, { acquire, requestImpl, transport });
    if (listed.status !== 200) return { ok: false, environment, stage: 'files', httpStatus: listed.status };
    const manifest = listed.data;
    const declared = manifest?.files?.find(file => file.path === path);
    if (!Array.isArray(manifest?.files) || manifest.files.length > 32 ||
        manifest.files.filter(file => file.path === path).length !== 1 ||
        typeof manifest.revision !== 'string' || !manifest.revision || manifest.revision.length > 4096 ||
        !declared || declared.upload_id !== createHash('sha256').update(path).digest('hex') ||
        !validInputSize(declared) ||
        !/^[0-9a-f]{64}$/.test(declared.sha256) ||
        !['missing', 'uploading', 'pending', 'ready'].includes(declared.status)) {
      return { ok: false, environment, stage: 'files', error: 'invalid_manifest' };
    }
    // The campaign can change CA bindings without changing the file manifest.
    if (manifest.revision !== expectedRevision) {
      return { ok: false, environment, stage: 'files', error: 'campaign_revision_changed' };
    }
    if (declared.status === 'ready') return { ok: true, environment, assessmentId, path,
      revision: manifest.revision, ready: true };
    if (declared.status === 'pending') return { ok: false, environment, stage: 'files', error: 'allocation_pending' };
    let revision = manifest.revision;
    const binding = `${endpoint}/${declared.upload_id}`;
    const uploadSignal = AbortSignal.any([changed.signal, AbortSignal.timeout(14300_000), ...(signal ? [signal] : [])]);
    const operation = (path, fields, options = {}) => {
      mutationSent = true;
      return fileApi(path, 'POST', { expected_revision: revision, ...fields }, { acquire, requestImpl, transport, ...options });
    };
    const grant = async (path, fields, options) => {
      const prepared = await operation(path, fields, options);
      if (prepared.status !== 200 || prepared.data?.upload_id !== declared.upload_id ||
          typeof prepared.data.revision !== 'string' || !prepared.data.revision ||
          prepared.data.revision.length > 4096) throw unavailable();
      revision = prepared.data.revision;
      return prepared.data;
    };
    const transfer = (refresh = false, resume = false) => uploadInput(localPath, { ...declared, targetCA }, async () => {
      const prepared = await grant(refresh ? `${binding}/refresh` : endpoint, refresh ? {} : { path });
      if (resume && prepared.multipart_session_id === undefined) throw unavailable();
      return prepared;
    }, fetchImpl, {
      apiBaseUrl: hostedBase(transport, initial), signal: uploadSignal,
      refresh: fields => grant(`${binding}/refresh`, fields, { signal: uploadSignal, maxJsonBytes: 512 * 1024 }),
      complete: fields => operation(`${binding}/complete`, fields, { signal: uploadSignal }),
      authorize: async () => {
        const session = await acquireSession(acquire, transport, { signal: uploadSignal });
        const { Accept, ...credentials } = redHeaders(session);
        return credentials;
      },
    });
    const complete = () => operation(`${binding}/complete`, {});
    let uploaded = declared.status === 'missing' ? await transfer() : undefined;
    // Reconcile first: a previous finish may have committed despite a lost
    // response. An uploading binding alone does not prove that PUT succeeded.
    let completed = uploaded?.completed ?? (uploaded?.pending ? undefined : await complete());
    if (declared.status === 'uploading' && completed?.status === 422 &&
        completed.data?.error === 'invalid_request_fields') {
      // Multipart requires a session and receipts. Prepare resumes the bound
      // session, and its response selects the transfer contract again.
      uploaded = await transfer(false, true);
      completed = uploaded.completed;
    } else if (declared.status === 'uploading' && completed?.status === 503) {
      // A failed PUT leaves the same binding uploading. Only the server's
      // refresh contract authorizes another transfer; it rejects finalized
      // files, stale revisions, and lost access. Never infer overwrite safety
      // from the completion error itself or reuse an old upload capability.
      await transfer(true);
      completed = await complete();
    }
    if (uploaded?.pending) {
      const listed = await fileApi(endpoint, 'GET', undefined, { acquire, requestImpl, transport });
      const ready = listed.data?.files?.find(file => file.path === path);
      if (listed.status === 200 && ready?.upload_id === declared.upload_id && ready?.sha256 === declared.sha256 &&
          ready?.size_bytes === declared.size_bytes && ready?.status === 'ready') {
        return { ok: true, environment, assessmentId, path, revision: listed.data.revision, ready: true };
      }
      return { ok: false, environment, assessmentId, path, stage: 'files', error: 'multipart_completion_pending' };
    }
    if (completed.status !== 200 || completed.data?.id !== assessmentId ||
        completed.data.phase !== 'draft' || typeof completed.data.revision !== 'string' ||
        !completed.data.revision || completed.data.revision.length > 4096) throw unavailable();
    const verified = await fileApi(endpoint, 'GET', undefined, { acquire, requestImpl, transport });
    const ready = verified.data?.files?.find(file => file.path === path);
    if (verified.status !== 200 || verified.data?.revision !== completed.data.revision ||
        ready?.upload_id !== declared.upload_id || ready?.sha256 !== declared.sha256 ||
        ready?.size_bytes !== declared.size_bytes || ready?.status !== 'ready') throw unavailable();
    return { ok: true, environment, assessmentId, path,
      revision: verified.data.revision, ready: true };
  } catch (error) {
    if (error instanceof InvalidTargetCA) {
      return { ok: false, environment, stage: 'files', error: 'invalid_target_ca', message: error.message };
    }
    const mismatch = identityMismatch(error, environment);
    if (mismatch && !mutationSent) return mismatch;
    return { ok: false, environment, stage: 'files',
      error: mutationSent ? 'outcome_uncertain_reconcile_files' : 'unavailable', ...networkFailure(error) };
  }
}

/** Save a verified, owner-private assessment archive. Never return its bytes to MCP. */
export async function downloadResult({ assessmentId, outputPath, artifact = 'result' }, {
  acquire = getHostedAuth, requestImpl = nativeRequest, transport = resolveBackendSelection(), signal, prepareResult,
} = {}) {
  const fetchResult = (url, options) => fetch(url, { ...options,
    signal: AbortSignal.any([...(options.signal ? [options.signal] : []), ...(signal ? [signal] : [])]),
  });
  const environment = transport.environment;
  if (!transport.enabled) return { ok: false, environment, error: 'not_enabled' };
  const findings = artifact === 'findings';
  if ((artifact !== 'result' && !findings) || (findings && prepareResult)) {
    return { ok: false, environment, error: 'invalid_input' };
  }
  if (typeof assessmentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ||
      (!prepareResult && !isAbsolute(outputPath ?? ''))) return { ok: false, environment, error: 'invalid_input' };
  try {
    if (!prepareResult) {
      assertLocalPath(outputPath);
      await checkLocalAccess(dirname(outputPath), { directory: true });
      try { await lstat(outputPath); return { ok: false, environment, error: 'output_exists' }; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  } catch { return { ok: false, environment, error: 'invalid_output' }; }
  let stage = 'session';
  try {
    const session = await acquireSession(acquire, transport, { signal, refreshToken: false });
    const headers = redHeaders(session);
    stage = 'api';
    const status = await requestImpl(`${hostedBase(transport, session)}/assessments/${assessmentId}`, headers, true, fetchResult);
    if (status.status !== 200) return { ok: false, environment, stage, httpStatus: status.status };
    const fleet = status.data?.id === assessmentId && fleetCampaign(status.data, transport);
    if (fleet) return { ok: false, environment, stage, error: 'fleet_campaign', ...fleet,
      message: 'Fleet campaigns have no result or findings archive. Review the campaign in Daybreak Red Team.' };
    const rawMetadata = findings ? status.data?.findings_archive : status.data?.result;
    if (status.data?.id !== assessmentId || !(findings ? validFindings(rawMetadata) : validGzipResult(rawMetadata))) {
      return { ok: false, environment, stage, error: findings ? 'findings_unavailable' : 'result_unavailable' };
    }
    const integrity = value => ({ size_bytes: value.size_bytes, sha256: value.sha256 });
    const metadata = findings ? { format: 'zip', stored: integrity(rawMetadata) }
      : { format: 'gzip', stored: integrity(rawMetadata.stored), uncompressed: integrity(rawMetadata.uncompressed) };
    const resource = findings ? 'findings-archive' : 'result';
    const mime = findings ? 'application/zip' : 'application/gzip';
    const download = async writeChunk => {
      const archive = await requestImpl(`${hostedBase(transport, session)}/assessments/${assessmentId}/${resource}`,
        { ...headers, Accept: mime }, true, fetchResult, 'GET', undefined, writeChunk, metadata.stored.size_bytes);
      if (archive.status !== 200) throw Object.assign(unavailable(), { httpStatus: archive.status });
      if (archive.headers.get('content-type')?.split(';')[0].trim() !== mime) throw unavailable();
    };
    if (prepareResult) {
      const binding = assessmentBinding({ ...transport, name: process.env.CODEX_NIGHTLY_BACKEND_TARGET },
        ...viewerPrincipal(session));
      return { ok: true, environment, ...await prepareResult({ assessmentId, binding, metadata, download, signal }) };
    }
    let failure;
    try {
      const archiveMessage = await saveResultArchive(outputPath, download, metadata,
        { signal, findings, inspectFailure: status.data.phase === 'failed' });
      if (archiveMessage) {
        const { diagnostic, failureMessage } = startupFailure(archiveMessage, assessmentFailureMessage(status.data.failure));
        failure = diagnostic ? { diagnostic } : { message: failureMessage };
      }
    } catch (error) {
      if (error.code === 'RESULT_INTEGRITY') return { ok: false, environment, stage, error: 'integrity_failed' };
      throw error;
    }
    return { ok: true, environment, httpStatus: 200, outputPath, ...failure,
      format: metadata.format, sizeBytes: metadata.stored.size_bytes, sha256: metadata.stored.sha256, metadata };
  } catch (error) {
    return identityMismatch(error, environment) ??
      { ok: false, environment, stage, error: 'unavailable', ...networkFailure(error),
        ...(Number.isInteger(error.httpStatus) && error.httpStatus >= 100 && error.httpStatus <= 599 ? { httpStatus: error.httpStatus } : {}) };
  }
}

/** Save the short-lived relay capability for the target machine without exposing it to MCP. */
export async function prepareRelay({ assessmentId, campaignSha256, sessionPath }, {
  acquire = getHostedAuth, requestImpl = nativeRequest, transport = resolveBackendSelection(),
} = {}) {
  const environment = transport.environment;
  if (!transport.enabled) return { ok: false, environment, error: 'not_enabled' };
  if (typeof assessmentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ||
      typeof campaignSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(campaignSha256) ||
      !isAbsolute(sessionPath ?? '')) return { ok: false, environment, error: 'invalid_input' };
  try {
    assertLocalPath(sessionPath);
    await checkRelayDirectory(dirname(sessionPath));
    try { await lstat(sessionPath); return { ok: false, environment, error: 'output_exists' }; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  } catch { return { ok: false, environment, error: 'invalid_output' }; }
  let stage = 'session';
  try {
    const current = await acquireSession(acquire, transport);
    const headers = redHeaders(current);
    stage = 'api';
    const status = await requestImpl(`${hostedBase(transport, current)}/assessments/${assessmentId}`, headers, true, fetch);
    if (status.status !== 200) return { ok: false, environment, stage, httpStatus: status.status };
    if (status.data?.id !== assessmentId || status.data?.cancel_requested !== false ||
        !['provisioning', 'waiting_for_relay', 'running'].includes(status.data?.phase) ||
        status.data?.campaign?.sha256 !== campaignSha256) {
      return { ok: false, environment, stage, error: 'assessment_not_ready' };
    }
    if (relayRequiredPhases.has(status.data.phase) && !relayRequired(status.data)) {
      return { ok: false, environment, stage, error: 'relay_no_longer_required' };
    }
    const relay = await requestImpl(`${hostedBase(transport, current)}/assessments/${assessmentId}/relay-session`, headers, true, fetch);
    if (relay.status !== 200) return { ok: false, environment, stage, httpStatus: relay.status };
    const value = relay.data;
    if (current.kind === 'apiKey' && (!value?.relay || !Object.keys(value.relay).length ||
        !Object.entries(value.relay).every(([platform, pin]) =>
          /^[a-z0-9-]{1,48}$/.test(platform) && /^[a-f0-9]{64}$/.test(pin?.sha256) &&
          pin.release_url === `/backend-api/codex-red/project/assessments/${assessmentId}/relay/${platform}`))) {
      return { ok: false, environment, stage, error: 'invalid_relay_session' };
    }
    const listener = new URL(value?.listener_url);
    const session = value?.session;
    const serializedSession = JSON.stringify(session);
    if (listener.protocol !== 'wss:' || listener.hostname !== transport.relayHostname ||
        listener.pathname !== '/backend-api/codex-red/relay' ||
        listener.port || listener.username || listener.password || listener.hash ||
        !session || Array.isArray(session) || typeof session !== 'object' ||
        typeof serializedSession !== 'string' || Buffer.byteLength(serializedSession) > 4096 ||
        typeof session?.expires_at !== 'string' || !Number.isFinite(Date.parse(session.expires_at)) ||
        Date.parse(session.expires_at) <= Date.now()) {
      return { ok: false, environment, stage, error: 'invalid_relay_session' };
    }
    await writeRelayFile(sessionPath, `${JSON.stringify({ assessment_id: assessmentId, listener_url: listener.href,
      campaign_sha256: campaignSha256, session, relay: value.relay })}\n`);
    return { ok: true, environment, httpStatus: 200,
      sessionPath, expiresAt: session.expires_at };
  } catch (error) {
    return identityMismatch(error, environment) ??
      { ok: false, environment, stage, error: 'unavailable', ...networkFailure(error) };
  }
}
