import { isAbsolute } from 'node:path';
import { checkLocalAccess } from './local-file-access.mjs';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ResultViewers, guardProjection, summarizeDashboard } from './result-viewer.mjs';
import { IdentityEnvironmentMismatchError, InactiveChatGPTSessionError, viewerPrincipal } from './codex-auth.mjs';
import { DashboardAccessError, DashboardPreparingError, AssessmentAccessError } from './dashboard-projection.mjs';
import { isFleetCompute } from './red-assessment.mjs';
import { AssessmentCancellation } from './assessment-cancellation.mjs';
import { PreviewError } from './assessment-dashboard.mjs';
import { ViewerBindings, assessmentBinding, assessmentViewerId, digest } from './viewer-bindings.mjs';
import { annotateViewerError, inheritViewerError, viewerStep } from './viewer-diagnostics.mjs';

export class ViewerClosedError extends Error {}
export class AssessmentPendingError extends DashboardPreparingError {
  constructor(state) { super('Assessment source is not ready'); this.state = state; }
}
const denied = result => (!result?.stage || result.stage === 'api') && [401, 403, 404].includes(result?.httpStatus);
const isFleet = result => result?.ok && isFleetCompute(result.assessment?.compute);
export const fleetViewInstructions = 'For Fleet, call open_defense_factory with { view: "red_team.campaign", params: { assessment_id: assessment.id } } to open Daybreak inline in the same workspace and environment. '
  + 'If missing, explain that inline viewing requires the separate Daybreak (Defense Factory) plugin. Offer guidance in Plugins to install or enable Daybreak in this workspace, then retry. Never auto-install. '
  + 'If the view is unsupported or shows another page, suggest updating or reopening Daybreak and retry. Only claim success for the requested campaign. Report access denials. On failure share the exact daybreak_campaign_url in chat without launching a browser.';
const fleetCampaign = assessment => ({
  ok: false, error: 'fleet_campaign', daybreak_campaign_url: assessment.daybreak_campaign_url,
  message: `No native viewer or archive is available for Fleet. ${fleetViewInstructions}`,
});
const projectionFor = entry => entry.manager.sessions.get(entry.opened.viewerId)?.projection;
const startupRetryDelays = [5000, 10000, 20000, 30000, 30000, 30000];
const startupRetryBudgetMs = 180000;
const viewerIdleMs = 5 * 60_000;

const waitForStartupRetry = (ms, signal) => delay(ms, undefined, { signal, ref: false });

// A request may time out without cancelling startup shared with another tab call.
function waitFor(promise, signal) {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** MCP requests attach to a durable assessment identity, not a child PID.
 * Only ordinary reads are replayable. Explicit cancellation delegates to the
 * bound host control; restoration never replays that mutation.
 * Local saved-run tools retain their existing process-local ownership. */
export class AssessmentViewers extends ResultViewers {
  constructor({ bindings = new ViewerBindings(), reportFailure = () => {},
    startupRetryClock = () => performance.now(), startupRetryWait = waitForStartupRetry,
    idleMs = viewerIdleMs, idleClock = () => performance.now(), ...options } = {}) {
    super(options);
    this.bindings = bindings;
    this.reportFailure = reportFailure;
    this.startupRetryClock = startupRetryClock;
    this.startupRetryWait = startupRetryWait;
    this.options = options;
    this.assessments = new Map();
    this.opening = new Map();
    this.restoring = new Map();
    this.restorations = new Set();
    this.restoreEpochs = new Map();
    this.preparation = new Map();
    this.authentication = new Map();
    this.closing = new Set();
    this.lifetime = new AbortController();
    this.savedViewers = new Map();
    this.activity = new Map();
    this.retiring = new Map();
    this.retiredRejections = new Map();
    this.idleMs = idleMs;
    this.idleClock = idleClock;
  }

  touch(viewerId) {
    let activity = this.activity.get(viewerId);
    if (!activity) {
      activity = { calls: 0 };
      this.activity.set(viewerId, activity);
      this.idleTimer ??= setInterval(() => { void this.reapIdleViewers(); }, this.idleMs / 4).unref();
    }
    activity.lastUsed = this.idleClock();
    return activity;
  }

  async withActivity(viewerId, operation) {
    if (this.closed) throw new ViewerClosedError();
    const activity = this.touch(viewerId);
    activity.calls++;
    try { return await operation(); }
    finally {
      activity.calls--;
      activity.lastUsed = this.idleClock();
    }
  }

  async reapIdleViewers() {
    if (this.closed) return;
    const now = this.idleClock();
    const pending = [];
    for (const [viewerId, { calls, lastUsed }] of this.activity) {
      if (calls || now - lastUsed < this.idleMs || this.closing.has(viewerId) ||
          this.restoring.has(viewerId) || this.savedViewers.get(viewerId)?.opening) continue;
      this.activity.delete(viewerId);
      const entry = this.assessments.get(viewerId);
      const projection = entry ? projectionFor(entry) : this.sessions.get(viewerId)?.projection;
      // Idle cleanup must not turn a rejected source into an authorized one.
      let failure;
      try { projection?.checkAccess?.(); }
      catch (error) { failure = error instanceof DashboardAccessError ? error : new DashboardAccessError(); }
      if (failure || projection?.discarded) this.retiredRejections.set(viewerId, { failure, discarded: projection?.discarded });
      this.assessments.delete(viewerId);
      this.preparation.delete(viewerId);
      // Detach synchronously. A fresh request waits for this child to exit
      // before reopening, and the saved run or assessment binding stays valid.
      const closing = (entry ? entry.manager.closeAll() : this.closeSession(viewerId))
        .catch(error => this.reportFailure(error, { viewerId, assessmentId: entry?.record.assessmentId }))
        .finally(() => this.retiring.delete(viewerId));
      this.retiring.set(viewerId, closing);
      pending.push(closing);
    }
    await Promise.allSettled(pending);
  }

  async identity(assessmentId, refreshToken = false, timeoutMs = 20000) {
    const backend = this.assessmentBackend(assessmentId);
    const key = digest([backend, refreshToken]);
    const previous = this.authentication.get(key);
    if (previous && !previous.started) return previous.result;

    // Callers can share a sample only if they arrived before credential acquisition.
    // Queue arrivals during a lookup together for the next sample.
    const sample = { started: false };
    const start = () => {
      sample.started = true;
      return viewerStep('assessment_identity', async () => {
        const auth = await this.acquire({ expectedEnvironment: backend.environment, refreshToken,
          signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(timeoutMs)]) });
        let principal;
        try { principal = viewerPrincipal(auth); }
        catch { throw new AssessmentAccessError(); }
        return { backend, binding: assessmentBinding(backend, ...principal), auth };
      });
    };
    sample.result = (previous ? previous.result.then(start, start) : Promise.resolve().then(start)).finally(() => {
      if (this.authentication.get(key) === sample) this.authentication.delete(key);
    });
    this.authentication.set(key, sample);
    return sample.result;
  }

  async boundAuth(record, { signal, refreshToken, timeoutMs } = {}) {
    signal?.throwIfAborted();
    try {
      const { binding, auth } = await waitFor(this.identity(record.assessmentId, refreshToken, timeoutMs), signal);
      if (binding !== record.binding) throw new AssessmentAccessError();
      return auth;
    } catch (error) {
      if (error instanceof IdentityEnvironmentMismatchError || error instanceof InactiveChatGPTSessionError) throw new AssessmentAccessError();
      // A failed local lookup must not turn an authoritative denial into a retry.
      const entry = this.assessments.get(record.viewerId);
      const denial = this.retiredRejections.get(record.viewerId)?.failure ?? (entry && projectionFor(entry)?.sourceFailure);
      if (denial instanceof AssessmentAccessError) throw denial;
      throw error;
    }
  }

  // Decide where to open the assessment before creating a native tab. Concurrent
  // opens share the status read, but each caller can cancel its own wait.
  async beginAssessment(assessmentId, { signal } = {}) {
    if (this.closed) throw new ViewerClosedError();
    const deadline = this.startupRetryClock() + startupRetryBudgetMs;
    const { binding } = await waitFor(this.identity(assessmentId, false, startupRetryBudgetMs), signal);
    const viewerId = assessmentViewerId(binding, assessmentId);
    const record = { version: 1, viewerId, assessmentId, binding };
    return waitFor(this.shareStartup(this.opening, viewerId, startup => this.selectViewer(record, startup, deadline)), signal);
  }

  async selectViewer(record, startup, deadline) {
    const { viewerId, assessmentId } = record;
    const backend = this.assessmentBackend(assessmentId);
    const availability = await this.readStartupStatus(record, backend, startup, { deadline });
    startup.checkCurrent();
    if (isFleet(availability) || denied(availability)) {
      // Another process may have restarted this assessment while its native tab was open.
      if (this.assessments.has(viewerId) || this.restoring.has(viewerId) || this.preparation.has(viewerId)) {
        await this.discardNativeSession(viewerId);
      }
      if (isFleet(availability)) return fleetCampaign(availability.assessment);
      throw new AssessmentAccessError();
    }
    if (!availability?.ok) {
      return { ok: false, error: 'temporarily_unavailable',
        message: 'Could not determine how to open this assessment. Retry the open tool when status is available.' };
    }

    // Only the native App needs a binding. Reuse the status read and let the
    // App poll for the first snapshot without waiting here for a download.
    const existing = await this.bindings.get(viewerId);
    startup.checkCurrent();
    if (!existing) await this.bindings.save(record);
    startup.checkCurrent();
    this.startPreparation(existing ?? record, { availability, backend, deadline });
    return { ok: true, viewerId, assessmentId, preparing: true };
  }

  startPreparation(record, initial) {
    if (this.restoring.has(record.viewerId)) return;
    const epoch = this.restoreEpochs.get(record.viewerId) ?? 0;
    const current = () => !this.closed && !this.closing.has(record.viewerId) &&
      (this.restoreEpochs.get(record.viewerId) ?? 0) === epoch;
    if (!this.preparation.has(record.viewerId) || ['error', 'ready'].includes(this.preparation.get(record.viewerId).state)) {
      this.preparation.set(record.viewerId, { state: 'connecting' });
    }
    // Errors are retained as bounded states, not unhandled background rejections.
    void this.ensure(record, initial).then(({ fleet }) => {
      if (!current()) return;
      // An existing native tab has no source when a later status read finds Fleet.
      this.preparation.set(record.viewerId, fleet ? { state: 'error', code: 'viewer_closed' } : { state: 'ready' });
    }, error => {
      if (!current()) return;
      if (error instanceof AssessmentPendingError) {
        this.preparation.set(record.viewerId, { state: error.state });
        return;
      }
      this.reportFailure(error, { viewerId: record.viewerId, assessmentId: record.assessmentId });
      this.preparation.set(record.viewerId, { state: 'error',
        ...(error instanceof PreviewError && error.result.error === 'assessment_failed' && error.result.failureMessage
          ? { failureMessage: error.result.failureMessage } : {}), code:
        error instanceof AssessmentAccessError ? 'access_denied' :
        error instanceof ViewerClosedError ? 'viewer_closed' :
        error instanceof PreviewError && ['no_native_run', 'assessment_failed', 'assessment_cancelled', 'no_results'].includes(error.result.error) ? error.result.error : 'temporarily_unavailable' });
    });
  }

  async prepareDashboard(viewerId, { retry = false, signal, localOnly = false } = {}) {
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    const saved = this.savedViewers.get(viewerId);
    if (saved) {
      if (this.retiredRejections.has(viewerId)) throw new DashboardAccessError();
      if (saved.failure && !retry) return { ok: false, viewerId, code: 'temporarily_unavailable' };
      if (!saved.opening && !this.sessions.has(viewerId)) this.startSaved(viewerId, saved);
      if (saved.opening) return { ok: true, viewerId, state: 'opening' };
      this.sessions.get(viewerId).projection.checkAccess?.();
      this.touch(viewerId);
      return { ok: true, state: 'ready', viewerId, runId: saved.runId, generation: saved.generation };
    }
    if (localOnly) throw new ViewerClosedError();
    const record = await viewerStep('viewer_binding', () => this.bindings.get(viewerId));
    if (!record) throw new ViewerClosedError();
    await this.boundAuth(record, { signal });
    const entry = this.assessments.get(viewerId);
    if (entry && entry.manager.isAlive(entry.opened.viewerId)) {
      projectionFor(entry).checkAccess?.();
      this.touch(viewerId);
      return { ok: true, state: 'ready', viewerId, assessmentId: record.assessmentId,
        runId: entry.opened.runId, generation: entry.generation, updates: true,
        control: true,
        cancellation: entry.opened.cancellation === true };
    }
    const previous = this.preparation.get(viewerId);
    if (previous?.state === 'error' && !retry) {
      return { ok: false, viewerId, ...previous };
    }
    if (!this.restoring.has(viewerId)) this.startPreparation(record);
    return { ok: true, viewerId, ...this.preparation.get(viewerId) };
  }

  async openAssessment(assessmentId, { signal, embedded = true } = {}) {
    if (!embedded) return super.openAssessment(assessmentId, { signal, embedded });
    return this.openOwned(assessmentId, signal);
  }

  // Give the embedded app its handle before downloading or starting the viewer.
  // Only a verified snapshot supplies a run ID. Local paths stay in this process.
  async openSaved(runPath, options) {
    if (options?.prepare) {
      if (!isAbsolute(runPath)) throw new DashboardAccessError();
      await checkLocalAccess(runPath, { directory: true });
      options.signal?.throwIfAborted();
      if (this.closed) throw new ViewerClosedError();
      const viewerId = randomUUID();
      const saved = { runPath };
      this.savedViewers.set(viewerId, saved);
      this.startSaved(viewerId, saved);
      return { ok: true, viewerId, preparing: true };
    }
    const opened = await super.openSaved(runPath, options);
    if (options?.embedded && !this.closed) {
      const generation = randomUUID();
      this.savedViewers.set(opened.viewerId, { runPath, runId: opened.runId, generation });
      this.touch(opened.viewerId);
      return { ...opened, generation };
    }
    return opened;
  }

  startSaved(viewerId, saved) {
    saved.failure = undefined;
    saved.controller = new AbortController();
    saved.opening = this.reopenSaved(viewerId, saved).catch(error => {
      saved.failure = error;
      if (!saved.controller.signal.aborted && !this.closed) this.reportFailure(error, { viewerId });
    }).finally(() => { saved.opening = undefined; });
  }

  async withSavedViewer(viewerId, signal, operation) {
    signal?.throwIfAborted();
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    const saved = this.savedViewers.get(viewerId);
    if (!saved) throw new ViewerClosedError();
    const failure = this.retiredRejections.get(viewerId)?.failure;
    if (failure) throw failure;
    if (saved.opening || this.retiring.has(viewerId) || !this.sessions.has(viewerId)) {
      if (saved.failure) throw saved.failure;
      if (!saved.opening) this.startSaved(viewerId, saved);
      await waitFor(saved.opening, signal);
      if (saved.failure) throw saved.failure;
    }
    if (this.closed || this.closing.has(viewerId) || this.savedViewers.get(viewerId) !== saved) throw new ViewerClosedError();
    const { generation } = saved;
    return this.withActivity(viewerId, async () => ({ ...await operation(), generation }));
  }

  async reopenSaved(viewerId, saved) {
    await this.retiring.get(viewerId);
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    await this.closeSession(viewerId);
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    const signal = AbortSignal.any([this.lifetime.signal, saved.controller.signal]);
    const opened = await super.openSaved(saved.runPath, { viewerId, embedded: true, signal });
    if (saved.runId !== undefined && opened.runId !== saved.runId) {
      await this.closeSession(viewerId);
      throw new DashboardAccessError();
    }
    saved.runId = opened.runId;
    saved.generation = randomUUID();
    if (!this.closed && !this.closing.has(viewerId)) this.touch(viewerId);
  }

  async openResult(assessmentId, { signal, embedded = false } = {}) {
    if (!embedded) return super.openResult(assessmentId, { signal, embedded });
    return this.openOwned(assessmentId, signal);
  }

  async openOwned(assessmentId, signal) {
    if (this.closed) throw new ViewerClosedError();
    const { binding } = await waitFor(this.identity(assessmentId), signal);
    const viewerId = assessmentViewerId(binding, assessmentId);
    const record = await this.bindings.get(viewerId) ?? { version: 1, viewerId, assessmentId, binding };
    let entry;
    try {
      const result = await waitFor(this.ensure(record), signal);
      if (result.fleet) return result.fleet;
      entry = result.entry;
      return await this.withActivity(viewerId, async () => {
        const checkProjection = guardProjection(projectionFor(entry));
        // Reads return current coverage without allocating another session.
        try {
          const snapshot = await entry.manager.readDashboard(entry.opened.viewerId, 'snapshot', {}, signal);
          return { ...entry.opened, viewerId, generation: entry.generation, updates: true, control: true,
            summary: summarizeDashboard(snapshot.data) };
        } finally { await this.checkEntry(viewerId, entry, signal, checkProjection); }
      });
    } catch (error) {
      if (error instanceof PreviewError) return error.result;
      throw error;
    } finally {
      if (!entry) await this.boundAuth(record, { signal });
    }
  }

  async getOrRestoreViewer(viewerId, signal) {
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    const record = await this.bindings.get(viewerId);
    if (!record) throw new ViewerClosedError();
    await this.boundAuth(record, { signal });
    try {
      const { entry } = await waitFor(this.ensure(record), signal);
      if (!entry) throw new ViewerClosedError();
      return entry;
    } catch (error) {
      // Restoration errors may carry the assessment phase or failure details.
      await this.boundAuth(record, { signal });
      throw error;
    }
  }

  // A confirmed start can resume the same assessment from a checkpoint. Keep
  // its durable tab identity, but discard the previous execution's archive and
  // in-flight reads. Ordinary reads then prepare the newly authorized source.
  async refreshAssessment(assessmentId) {
    if (this.closed) throw new ViewerClosedError();
    const { binding } = await this.identity(assessmentId);
    const viewerId = assessmentViewerId(binding, assessmentId);
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    await this.discardNativeSession(viewerId);
  }

  // Live polling and cancellation preflight can discover a restart before another
  // open. An old poll that completes after replacement cannot retire the new tab.
  async readNativeStatus(record, dependencies, current) {
    const result = await this.status({ assessmentId: record.assessmentId }, dependencies);
    if (isFleet(result) && current()) await this.discardNativeSession(record.viewerId, fleetCampaign(result.assessment));
    return result;
  }

  async discardNativeSession(viewerId, fleet) {
    this.invalidateRestoration(viewerId, fleet);
    this.activity.delete(viewerId);
    this.retiredRejections.delete(viewerId);
    const entry = this.assessments.get(viewerId);
    if (!entry) return;
    this.assessments.delete(viewerId);
    await entry.manager.closeAll();
  }

  invalidateRestoration(viewerId, fleet) {
    this.restoreEpochs.set(viewerId, (this.restoreEpochs.get(viewerId) ?? 0) + 1);
    for (const restoration of this.restorations) {
      if (restoration.viewerId === viewerId) {
        // A live poll can learn the destination while an explicit open is waiting for status.
        if (fleet) restoration.routeToFleet?.(fleet);
        restoration.controller.abort(new DashboardPreparingError());
      }
    }
    this.opening.delete(viewerId);
    this.restoring.delete(viewerId);
    this.preparation.delete(viewerId);
  }

  // Both the initial status lookup and the longer native restore belong to the
  // assessment. A restart invalidates both, even if an old read is still pending.
  shareStartup(pending, id, start) {
    if (this.closed || this.closing.has(id)) return Promise.reject(new ViewerClosedError());
    if (!pending.has(id)) {
      const restoration = { viewerId: id, controller: new AbortController() };
      const epoch = this.restoreEpochs.get(id) ?? 0;
      const signal = AbortSignal.any([this.lifetime.signal, restoration.controller.signal]);
      const checkCurrent = () => {
        signal.throwIfAborted();
        if (this.closed || this.closing.has(id)) throw new ViewerClosedError();
        if ((this.restoreEpochs.get(id) ?? 0) !== epoch) throw new DashboardPreparingError();
      };
      const work = start({ signal, checkCurrent, epoch });
      const result = pending === this.opening
        ? Promise.race([work, new Promise(resolve => { restoration.routeToFleet = resolve; })])
        : work;
      const promise = result.finally(() => {
        if (pending.get(id) === promise) pending.delete(id);
        this.restorations.delete(restoration);
      });
      restoration.promise = promise;
      this.restorations.add(restoration);
      pending.set(id, promise);
    }
    return pending.get(id);
  }

  ensure(record, initial) {
    return this.shareStartup(this.restoring, record.viewerId, startup => this.restore(record, startup, initial));
  }

  async readStatusOnce(record, backend, { signal, checkCurrent }, deadline, retry = false) {
    checkCurrent();
    const remaining = deadline - this.startupRetryClock();
    if (remaining <= 0) return;
    const readSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(remaining))]);
    const checkIdentity = async ({ refreshToken } = {}) => {
      const auth = await this.boundAuth(record, { signal: readSignal, refreshToken, timeoutMs: Math.ceil(remaining) });
      checkCurrent();
      return auth;
    };
    if (retry) await checkIdentity();
    const result = await viewerStep('assessment_status', () => this.status({ assessmentId: record.assessmentId }, {
      transport: backend, acquire: checkIdentity, signal: readSignal,
    }));
    checkCurrent();
    readSignal.throwIfAborted();
    if (retry && result?.ok) await checkIdentity();
    return result;
  }

  // A deployment 503 on this read can recover without changing the viewer or
  // replaying an assessment mutation. Keep the shared restoration pending so
  // the App continues its ordinary preparation polling in the existing tab.
  async readStartupStatus(record, backend, startup, initial) {
    const deadline = initial?.deadline ?? this.startupRetryClock() + startupRetryBudgetMs;
    let availability = initial?.availability ?? await this.readStatusOnce(record, backend, startup, deadline);
    for (const delay of startupRetryDelays) {
      if (availability?.ok || availability?.httpStatus !== 503) break;
      if (delay >= deadline - this.startupRetryClock()) return availability;
      this.reportFailure(annotateViewerError(new DashboardPreparingError(), {
        stage: 'assessment_status', upstreamStage: availability.stage, httpStatus: 503, category: 'remote_response',
      }), { viewerId: record.viewerId, assessmentId: record.assessmentId });
      await this.startupRetryWait(delay, startup.signal);
      const next = await this.readStatusOnce(record, backend, startup, deadline, true);
      if (!next) break;
      availability = next;
    }
    return availability;
  }

  async restore(record, startup, initial) {
    const { signal, checkCurrent, epoch } = startup;
    checkCurrent();
    const retiring = this.retiring.get(record.viewerId);
    if (retiring) {
      await retiring;
      checkCurrent();
    }
    const rejection = this.retiredRejections.get(record.viewerId);
    if (rejection?.failure) throw rejection.failure;
    const backend = initial?.backend ?? this.assessmentBackend(record.assessmentId);
    let availability;
    let entry = this.assessments.get(record.viewerId);
    if (entry && entry.manager.isAlive(entry.opened.viewerId)) {
      // A revoked projection must never become a reason to reopen it.
      const projection = projectionFor(entry);
      projection.checkAccess?.();
      this.touch(record.viewerId);
      if (projection.archive?.error !== 'no_native_run' && !denied(initial?.availability)) return { entry };
      // Another MCP process can restart this assessment between watches.
      // The digest also detects a replacement when we miss the running phase.
      availability = await this.readStartupStatus(record, backend, startup, initial);
      checkCurrent();
      if (!availability?.ok && !denied(availability)) return { entry };
      const assessment = availability?.assessment;
      if (availability.ok && !isFleet(availability) && assessment?.result_available && assessment.phase === projection.phase &&
          (!assessment.result_sha256 || assessment.result_sha256 === projection.archive.sha256)) {
        // A retry can fail before replacing the archive. Refresh the current
        // failure even when both the phase and the retained digest match.
        if (assessment.failureMessage !== projection.failureMessage) {
          projection.failureMessage = assessment.failureMessage;
          projection.changed();
        }
        return { entry };
      }
    }
    if (entry) {
      await entry.manager.closeAll();
      checkCurrent();
      this.assessments.delete(record.viewerId);
    }
    const acquire = options => this.boundAuth(record, options);
    // Assessment GET decides ownership; the live endpoint only supplies data.
    availability ??= await this.readStartupStatus(record, backend, startup, initial);
    checkCurrent();
    const statusDetails = { stage: 'assessment_status', upstreamStage: availability?.stage, httpStatus: availability?.httpStatus };
    if (denied(availability)) throw annotateViewerError(new AssessmentAccessError(), { ...statusDetails, category: 'access_denied' });
    if (!availability?.ok) throw inheritViewerError(annotateViewerError(new DashboardPreparingError(), {
      ...statusDetails, category: 'remote_response',
    }), availability ?? {});
    if (isFleet(availability)) return { fleet: fleetCampaign(availability.assessment) };
    const phase = availability.assessment?.phase;
    // A previous execution's result remains retained while a restart runs.
    // It cannot substitute for this execution's live or pending presentation.
    const resultAvailable = ['failed', 'cancelled', 'completed'].includes(phase) && availability.assessment?.result_available;
    if (!resultAvailable) {
      if (['draft', 'provisioning', 'waiting_for_relay', 'exporting', 'finalizing'].includes(phase)) {
        throw new AssessmentPendingError(phase === 'draft' ? 'waiting_for_start' : phase);
      }
      if (['failed', 'cancelled', 'completed'].includes(phase)) {
        throw new PreviewError({ ok: false, error: phase === 'failed' ? 'assessment_failed' :
          phase === 'cancelled' ? 'assessment_cancelled' : 'no_results',
          ...(phase === 'failed' && availability.assessment.failureMessage ? { failureMessage: availability.assessment.failureMessage } : {}) });
      }
      if (phase !== 'running') throw annotateViewerError(new DashboardPreparingError(), { stage: 'assessment_status', category: 'invalid_response' });
      if (rejection?.discarded) throw new AssessmentPendingError('waiting_for_live');
      this.preparation.set(record.viewerId, { state: 'waiting_for_live' });
    }
    checkCurrent();
    const manager = new ResultViewers({ ...this.options, acquire, cache: this.cache,
      reportFailure: (error, context) => this.reportFailure(error, { ...context, viewerId: record.viewerId }),
      onProgress: state => {
        if (!signal.aborted && (this.restoreEpochs.get(record.viewerId) ?? 0) === epoch) {
          this.preparation.set(record.viewerId, { state });
        }
      },
      status: (_input, dependencies) => this.readNativeStatus(record, dependencies, () => !signal.aborted && !manager.closed),
      download: (input, dependencies) => this.download(input, { ...dependencies, acquire, transport: backend }),
    });
    try {
      let opened = resultAvailable
        ? await manager.openResult(record.assessmentId, { embedded: true, signal })
        : await manager.openAssessment(record.assessmentId, { signal });
      checkCurrent();
      if (opened.error === 'no_native_run') {
        if (!record.runId) throw new PreviewError(opened, availability.assessment);
        opened = manager.resumeDiagnostics(record, opened, availability.assessment);
      }
      if (!opened.ok) {
        const openDetails = { stage: 'result_download', upstreamStage: opened.stage, httpStatus: opened.httpStatus };
        throw inheritViewerError(annotateViewerError(new PreviewError(opened), { ...openDetails, category: 'remote_response' }), opened);
      }
      if (record.runId && record.runId !== opened.runId) throw new DashboardAccessError();
      checkCurrent();
      await this.bindings.save({ ...record, runId: opened.runId });
      checkCurrent();
      entry = { record, manager, opened, generation: randomUUID(), watches: 0 };
      this.assessments.set(record.viewerId, entry);
      this.retiredRejections.delete(record.viewerId);
      this.touch(record.viewerId);
      return { entry };
    } catch (error) { await manager.closeAll(); throw error; }
  }

  async assessmentAction(viewerId, action) {
    if (this.sessions.has(viewerId)) return super.assessmentAction(viewerId, action);
    if (this.closed || this.closing.has(viewerId)) throw new ViewerClosedError();
    const record = await this.bindings.get(viewerId);
    if (!record) throw new ViewerClosedError();
    await this.boundAuth(record);
    // Status may restore the read-only viewer. A cancellation request never
    // triggers restoration or retries a mutation after a process failure.
    const entry = this.assessments.get(viewerId) ??
      (action === 'status' ? await this.getOrRestoreViewer(viewerId) : undefined);
    if (!entry) throw new DashboardPreparingError();
    return this.withActivity(viewerId, () => this.runAssessmentAction(viewerId, action, record, entry));
  }

  async runAssessmentAction(viewerId, action, record, entry) {
    const check = () => {
      if (this.closed || this.closing.has(viewerId) || entry.closed) throw new ViewerClosedError();
      if (this.assessments.get(viewerId) !== entry) throw new DashboardPreparingError();
      projectionFor(entry)?.checkAccess?.();
    };
    check();
    // Control-plane status remains available through Live-source gaps, so this
    // check intentionally does not require the read-only child to be alive.
    try {
      const session = entry.manager.sessions.get(entry.opened.viewerId);
      let result;
      if (action === 'status' && !session?.cancellation) {
        // A retained archive can predate the latest failed execution. Read its
        // authoritative lifecycle while preserving archive mutation denial.
        const backend = this.assessmentBackend(record.assessmentId);
        const status = new AssessmentCancellation({
          assessmentId: record.assessmentId,
          checkAccess: check,
          isArchive: () => true,
          status: () => this.readNativeStatus(record, {
            transport: backend,
            acquire: async options => {
              check();
              const auth = await this.boundAuth(record, options);
              check();
              return auth;
            },
          }, () => this.assessments.get(viewerId) === entry),
          cancel: () => { throw new DashboardAccessError(); },
        });
        result = { runId: entry.opened.runId, assessmentId: record.assessmentId, data: await status.read() };
      } else {
        result = await entry.manager.assessmentAction(entry.opened.viewerId, action);
      }
      return { ...result, viewerId };
    } finally {
      await this.boundAuth(record);
      check();
    }
  }

  async readDashboard(viewerId, resource, parameters, signal) {
    if (this.savedViewers.has(viewerId)) {
      return this.withSavedViewer(viewerId, signal, () => super.readDashboard(viewerId, resource, parameters, signal));
    }
    if (this.sessions.has(viewerId)) return super.readDashboard(viewerId, resource, parameters, signal);
    const entry = await this.getOrRestoreViewer(viewerId, signal);
    return this.withActivity(viewerId, async () => {
      const checkProjection = guardProjection(projectionFor(entry));
      try {
        const response = await entry.manager.readDashboard(entry.opened.viewerId, resource, parameters, signal);
        return { ...response, viewerId, generation: entry.generation, control: true,
          cancellation: entry.opened.cancellation === true };
      } finally { await this.checkEntry(viewerId, entry, signal, checkProjection); }
    });
  }

  async readFollowUpContext(viewerId, parameters, signal) {
    if (this.savedViewers.has(viewerId)) {
      return this.withSavedViewer(viewerId, signal, () => super.readFollowUpContext(viewerId, parameters, signal));
    }
    if (this.sessions.has(viewerId)) return super.readFollowUpContext(viewerId, parameters, signal);
    const entry = await this.getOrRestoreViewer(viewerId, signal);
    return this.withActivity(viewerId, async () => {
      const checkProjection = guardProjection(projectionFor(entry));
      try {
        const result = await entry.manager.readFollowUpContext(entry.opened.viewerId, parameters, signal);
        return { ...result, viewerId, generation: entry.generation };
      } finally { await this.checkEntry(viewerId, entry, signal, checkProjection); }
    });
  }

  async checkEntry(viewerId, entry, signal, checkProjection) {
    // A read or long poll may finish after Codex switches account or workspace.
    await this.boundAuth(entry.record, { signal });
    if (entry.closed) throw new ViewerClosedError();
    // Process loss during an in-flight call is recoverable, even if the old
    // projection reports a lost authenticated socket as an access error.
    if (this.closed || this.assessments.get(viewerId) !== entry || !entry.manager.isAlive(entry.opened.viewerId)) throw new DashboardPreparingError();
    const projection = projectionFor(entry);
    projection.checkAccess?.();
    checkProjection?.(projection);
  }

  async watchDashboard(viewerId, after, signal, generation) {
    if (this.savedViewers.has(viewerId)) {
      return this.withSavedViewer(viewerId, signal, () => super.watchDashboard(viewerId, after, signal));
    }
    if (this.sessions.has(viewerId)) return super.watchDashboard(viewerId, after, signal);
    const entry = await this.getOrRestoreViewer(viewerId, signal);
    return this.withActivity(viewerId, () => this.watchAssessment(viewerId, after, signal, generation, entry));
  }

  async watchAssessment(viewerId, after, signal, generation, entry) {
    const projection = entry.manager.sessions.get(entry.opened.viewerId).projection;
    // Old process cursors have no meaning in the new generation. Reply immediately
    // so the app invalidates its queries and refetches from the replacement.
    let update;
    try {
      update = generation !== entry.generation
        ? { revision: 0, invalidation: 0, connected: true }
        : projection.watch
          ? await projection.watch(after, signal)
          : await this.watchArchive(entry, signal);
    } finally { await this.checkEntry(viewerId, entry, signal); }
    // Source events may have been redacted while the final identity sample ran.
    if (generation !== entry.generation && projection.archive?.error === 'no_native_run') {
      update = projection.updateSince(0);
    } else if (generation === entry.generation && projection.updateSince) {
      update = projection.updateSince(after);
    }
    return { viewerId, runId: entry.opened.runId, generation: entry.generation, control: true,
      cancellation: entry.opened.cancellation === true, ...update };
  }

  async watchArchive(entry, signal) {
    if (entry.watches >= 8) throw new Error('Too many watches');
    entry.watches++;
    const lifetime = AbortSignal.any([this.lifetime.signal, ...(signal ? [signal] : [])]);
    try {
      await new Promise(resolve => {
        const done = () => { clearTimeout(timer); lifetime.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, 10000); timer.unref?.();
        lifetime.addEventListener('abort', done, { once: true });
        if (lifetime.aborted) done();
      });
      lifetime.throwIfAborted();
      return { revision: 0, invalidation: 0, connected: true };
    } finally { entry.watches--; }
  }

  async close(viewerId, options) {
    const saved = this.savedViewers.get(viewerId);
    if (saved) {
      if (this.closing.has(viewerId)) throw new ViewerClosedError();
      this.closing.add(viewerId);
      try {
        saved.controller?.abort();
        await Promise.allSettled([saved.opening, this.retiring.get(viewerId)]);
        if (this.sessions.has(viewerId)) return await this.closeSession(viewerId, options);
        return { ok: true, stopped: true, extractedCopyRemoved: false };
      } finally {
        this.activity.delete(viewerId);
        this.savedViewers.delete(viewerId);
        this.retiredRejections.delete(viewerId);
        this.closing.delete(viewerId);
      }
    }
    if (this.sessions.has(viewerId)) return super.close(viewerId, options);
    const record = await this.bindings.get(viewerId) ?? this.assessments.get(viewerId)?.record;
    if (!record) return { ok: false, stopped: false, extractedCopyRemoved: false };
    await this.boundAuth(record);
    this.closing.add(viewerId);
    try {
      this.invalidateRestoration(viewerId);
      await this.retiring.get(viewerId);
      await Promise.allSettled([...this.restorations].filter(item => item.viewerId === viewerId).map(item => item.promise));
      const entry = this.assessments.get(viewerId);
      if (entry) entry.closed = true;
      const result = entry ? await entry.manager.close(entry.opened.viewerId, options)
        : { ok: true, stopped: true, extractedCopyRemoved: false };
      await entry?.manager.closeAll();
      this.assessments.delete(viewerId);
      this.activity.delete(viewerId);
      this.retiredRejections.delete(viewerId);
      await this.bindings.remove(viewerId);
      this.preparation.delete(viewerId);
      try { await this.boundAuth(record); }
      catch (error) {
        if (!result.ok) throw error;
        // Cleanup has completed. The archive path still requires the opening identity.
        return { ok: true, stopped: result.stopped, extractedCopyRemoved: result.extractedCopyRemoved };
      }
      return result;
    } finally { this.closing.delete(viewerId); }
  }

  async closeAll() {
    this.closed = true;
    this.lifetime.abort();
    clearInterval(this.idleTimer);
    await Promise.allSettled([...this.retiring.values(), ...[...this.savedViewers.values()].map(saved => saved.opening)]);
    await Promise.allSettled([...this.restorations].map(item => item.promise));
    await Promise.all([...this.assessments.values()].map(entry => entry.manager.closeAll()));
    this.assessments.clear();
    this.savedViewers.clear();
    this.activity.clear();
    this.retiredRejections.clear();
    // Shutdown stops children but preserves bindings for the restored tab.
    await super.closeAll();
  }
}
