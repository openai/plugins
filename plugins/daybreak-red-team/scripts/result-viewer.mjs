import { checkLocalAccess } from './local-file-access.mjs';
import { connectDashboard, DashboardAccessError, DashboardMethodNotFoundError, DashboardParametersError, DashboardPreparingError, AssessmentAccessError } from './dashboard-projection.mjs';
import { resolveBackendSelection } from './red-backend.mjs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { resolveViewer } from './install-viewer.mjs';
import { cancelAssessment, downloadResult, readAssessmentAvailability } from './red-assessment.mjs';
import { getHostedAuth, viewerPrincipal } from './codex-auth.mjs';
import { AssessmentCancellation } from './assessment-cancellation.mjs';
import { AssessmentDashboard } from './assessment-dashboard.mjs';
import { ResultCache } from './result-cache.mjs';
import { annotateViewerError, inheritViewerError, viewerStep } from './viewer-diagnostics.mjs';
import { summarizeFollowUpContext } from './follow-up-context.mjs';
export { summarizeFollowUpContext, projectFollowUpPage } from './follow-up-context.mjs';

const fail = message => new Error(message);
const validURL = value => /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/#access=[A-Za-z0-9_-]{43}$/.test(value) && Number(new URL(value).port) <= 65535;

/** Return only the bounded lifecycle and coverage facts needed after a run. */
export function summarizeDashboard(snapshot) {
  const campaign = snapshot?.campaign;
  const totals = snapshot?.totals;
  if (!campaign || !totals || typeof campaign.state !== 'string') throw fail('Invalid dashboard summary.');
  return {
    state: campaign.state,
    ...(campaign.reason ? { reason: campaign.reason } : {}),
    ...(campaign.termination_reason ? { terminationReason: campaign.termination_reason } : {}),
    ...(campaign.started_at ? { startedAt: campaign.started_at } : {}),
    ...(campaign.ended_at ? { endedAt: campaign.ended_at } : {}),
    elapsedMs: campaign.elapsed_ms,
    requests: totals.requests,
    findings: {
      confirmed: totals.confirmed_findings,
      candidates: totals.candidate_findings,
      rejected: totals.rejected_findings,
    },
    work: {
      queued: totals.queued_work,
      running: totals.running_work,
      completed: totals.completed_work,
      blocked: totals.blocked_work,
      interrupted: totals.interrupted_work,
    },
    workers: {
      active: campaign.active_workers,
      stopped: totals.stopped_workers,
    },
    unknownOutcomes: totals.unknown_outcomes,
    findingReview: {
      state: campaign.finding_review?.state ?? 'unavailable',
      candidates: campaign.finding_review?.candidates ?? 0,
      reviewed: campaign.finding_review?.reviewed ?? 0,
    },
    followUpContext: summarizeFollowUpContext(snapshot),
  };
}

// A read spanning a source replacement or a redaction cannot serve its original data.
export function guardProjection(projection) {
  if (!projection) throw new DashboardPreparingError();
  const { source, epoch, invalidation } = projection;
  const sourceInvalidation = source?.invalidation;
  return current => {
    if (current !== projection || current.source !== source || current.epoch !== epoch ||
        current.invalidation !== invalidation || source?.invalidation !== sourceInvalidation) throw new DashboardPreparingError();
  };
}

/** One local MCP process owns its viewer children. Never persist or log access URLs. */
export class ResultViewers {
  constructor({ binary = process.env.LIDA_VIEWER_PATH,
    download = downloadResult, status = readAssessmentAvailability, cancel = cancelAssessment, acquire = getHostedAuth,
    cache = new ResultCache(), onProgress = () => {}, reportFailure = () => {}, connect = connectDashboard, startTimeoutMs = 30000 } = {}) {
    this.binary = binary;
    this.download = download;
    this.status = status;
    this.cancel = cancel;
    this.acquire = acquire;
    this.cache = cache;
    this.onProgress = onProgress;
    this.reportFailure = reportFailure;
    this.connect = connect;
    this.startTimeoutMs = startTimeoutMs;
    this.sessions = new Map();
    this.closed = false;
  }

  async openSaved(runPath, options = {}) {
    return this.openSource({ ...options, runPath });
  }

  async openSource({ runPath, assessmentId, backend, managedDirectory, cached = false, signal, embedded = false, viewerId = randomUUID() } = {}) {
    if (this.closed) throw fail('Viewer service is closed.');
    const controller = new AbortController();
    this.pendingOpens ??= new Set();
    this.pendingOpens.add(controller);
    signal = AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]);
    let session, stage = 'viewer_validation';
    try {
      if ((!assessmentId && !runPath) || (runPath !== undefined && !isAbsolute(runPath)) || (this.binary !== undefined && !isAbsolute(this.binary ?? ''))) throw fail('Viewer paths must be absolute.');
      if (assessmentId && (!/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) || !backend?.enabled)) throw fail('Assessment identity and backend are required.');
      if (runPath) await checkLocalAccess(runPath, { directory: true });
      stage = 'executable_check';
      const binary = this.binary ?? await resolveViewer({ signal });
      await checkLocalAccess(binary, { executable: true });
      if (this.closed || signal?.aborted) throw fail('Viewer opening was cancelled.');
      const live = Boolean(assessmentId && !runPath);
      // Desktop production has no Nightly target name. Keep the viewer binding
      // unchanged, but give the native CLI the explicit backend it requires.
      const sourceArgs = assessmentId ? ['-assessment', assessmentId, '-backend', backend.name ?? backend.environment,
        '-red-api-base-url', backend.redApiBaseUrl,
        '-codex', process.env.CODEX_CLI_PATH || process.env.CODEX_BIN || 'codex', ...(runPath ? [runPath] : [])] : [runPath];
      stage = 'viewer_spawn';
      const child = spawn(binary, ['-exit-on-stdin-close', '-ui-address', '127.0.0.1:0', ...sourceArgs], {
        shell: false, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: live ? process.env : process.platform === 'win32'
          ? { SystemRoot: process.env.SystemRoot ?? process.env.SYSTEMROOT }
          : { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      });
      session = { id: viewerId, child, runPath, assessmentId, backend, managedDirectory, cached };
      session.exited = new Promise(resolve => {
        child.once('error', () => resolve());
        child.once('close', () => resolve());
      });
      // An early exit may close stdin before our shutdown request.
      child.stdin.on('error', () => {});
      this.sessions.set(session.id, session);
      stage = 'viewer_ready';
      const dashboardUrl = await new Promise((resolve, reject) => {
        let output = '';
        const finish = (error, value) => {
          clearTimeout(timer);
          child.stdout.off('data', onData);
          child.off('error', onError);
          child.off('exit', onExit);
          signal?.removeEventListener('abort', onAbort);
          child.stdout.resume();
          error ? reject(error) : resolve(value);
        };
        const onError = error => finish(inheritViewerError(fail('Could not launch the configured viewer.'),
          annotateViewerError(error, { stage: 'viewer_spawn' })));
        const onExit = (exitCode, signal) => finish(annotateViewerError(fail('Viewer rejected the saved run or exited before becoming ready.'), { category: 'process_exit', exitCode, signal }));
        const onAbort = () => finish(annotateViewerError(fail('Viewer opening was cancelled.'), { category: 'cancelled' }));
        const onData = chunk => {
          output += chunk.toString('utf8');
          if (output.length > 512) return finish(annotateViewerError(fail('Invalid viewer readiness response.'), { category: 'invalid_response' }));
          if (!output.includes('\n')) return;
          const value = output.trim();
          if (!validURL(value)) return finish(annotateViewerError(fail('Invalid viewer readiness response.'), { category: 'invalid_response' }));
          finish(null, value);
        };
        const timer = setTimeout(() => finish(annotateViewerError(fail('Viewer startup timed out.'), { category: 'timeout' })), this.startTimeoutMs);
        child.stdout.on('data', onData);
        child.once('error', onError);
        child.once('exit', onExit);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) onAbort();
      });
      if (this.closed) throw fail('Viewer opening was cancelled.');
      if (embedded) {
        stage = 'dashboard_connect';
        session.projection = await this.connect(dashboardUrl, { signal, live });
        stage = 'snapshot_read';
        const snapshot = await session.projection.read('snapshot', {}, signal);
        return { ok: true, viewerId: session.id, runId: session.projection.runId,
          ...(assessmentId ? { assessmentId } : {}), ...(live ? { updates: true } : { runPath }),
          summary: summarizeDashboard(snapshot) };
      }
      return { ok: true, viewerId: session.id, ...(assessmentId ? { assessmentId } : {}), ...(runPath ? { runPath } : {}), dashboardUrl };
    } catch (error) {
      error = annotateViewerError(error, { stage });
      if (session) await this.closeSession(session.id);
      // File-system errors can contain private paths; do not forward raw errors.
      if (error.code) {
        const safe = fail('Viewer executable or private saved run is unavailable. Check viewer installation or set LIDA_VIEWER_PATH.');
        // Preserve only the allowlisted metadata when replacing a path-bearing error.
        throw inheritViewerError(safe, error);
      }
      throw error;
    } finally { this.pendingOpens.delete(controller); }
  }

  // A previously bound tab can resume its watch without a native child.
  resumeDiagnostics({ assessmentId, runId }, receipt, assessment) {
    const viewerId = randomUUID();
    const projection = AssessmentDashboard.fromDiagnostics(runId, receipt, assessment);
    this.sessions.set(viewerId, { id: viewerId, assessmentId, projection });
    return { ok: true, viewerId, assessmentId, runId };
  }

  async openResult(assessmentId, { signal, embedded = false } = {}) {
    if (this.closed) throw fail('Viewer service is closed.');
    const backend = this.assessmentBackend(assessmentId);
    const receipt = await viewerStep('result_download', () => this.prepareResult(assessmentId, {}, signal));
    if (!receipt.ok) return receipt;
    try {
      this.onProgress('opening');
      const viewer = await this.openSource({ assessmentId, backend, runPath: receipt.runPath,
        managedDirectory: receipt.managedDirectory, cached: true, signal, embedded });
      return { ...receipt, ...viewer, assessmentId };
    } catch (error) {
      return inheritViewerError({ ok: false, error: 'preview_unavailable', archivePath: receipt.archivePath,
        sha256: receipt.sha256, sizeBytes: receipt.sizeBytes }, error);
    }
  }

  async prepareResult(assessmentId, dependencies, signal) {
    const receipt = await this.download({ assessmentId }, { ...dependencies, signal,
      prepareResult: input => this.cache.prepare(input, this.onProgress) });
    if (receipt.ok && receipt.previewAvailable !== true) {
      return { ...receipt, ok: false, error: receipt.previewAvailable === false ? 'no_native_run' : 'preview_unavailable' };
    }
    return receipt;
  }

  async readDashboard(viewerId, resource, parameters, signal) {
    const session = this.sessions.get(viewerId);
    if (!session?.projection || !session.managedHandoff && session.child && session.child.exitCode !== null) throw new DashboardAccessError();
    return { viewerId, runId: session.projection.runId,
      data: await session.projection.read(resource, parameters, signal) };
  }

  async readFollowUpContext(viewerId, parameters = {}, signal) {
    const session = this.sessions.get(viewerId), projection = session?.projection;
    if (!projection) throw new DashboardAccessError();
    const checkProjection = guardProjection(projection);
    const check = () => {
      if (this.closed || this.sessions.get(viewerId) !== session || !this.isAlive(viewerId)) throw new DashboardPreparingError();
      projection.checkAccess?.();
      checkProjection(session.projection);
      signal?.throwIfAborted();
    };
    const read = async (resource, filters = {}, optional = false) => {
      try {
        const result = await this.readDashboard(viewerId, resource, filters, signal);
        check();
        if (result.data?.run_id !== projection.runId || result.data?.version !== 1) throw new DashboardAccessError();
        return result.data;
      } catch (error) {
        check();
        if (optional && error instanceof DashboardMethodNotFoundError) return undefined;
        throw error;
      }
    };
    const initial = await read('snapshot');
    // Older authenticated runtimes include scope/work in the snapshot and lack
    // the scoped API envelopes. Keep that already redacted projection; never
    // accept an unbound legacy scope response as a scoped page.
    const expanded = Array.isArray(initial.work) && initial.scope !== null &&
      typeof initial.scope === 'object' && !Array.isArray(initial.scope);
    const findingPage = async filters => {
      try { return await read('findings', { ...filters, limit: '6' }, true); }
      catch (error) {
        if (error instanceof DashboardParametersError) return undefined;
        throw error;
      }
    };
    const [campaign, updates, scope, work, candidates, sourceFindings] = await Promise.all([
      expanded ? undefined : read('campaign', {}, true),
      expanded ? undefined : read('updates', {}, true),
      expanded ? undefined : read('scope', {}, true),
      expanded ? undefined : read('work', { limit: '8' }, true),
      findingPage({ status: 'candidate' }), findingPage({ status: 'confirmed', group_by: 'verification', verification: 'source' }),
    ]);
    // Recheck the authenticated archive reader as well as the live source guard;
    // a protection change may revoke a plain saved reader without a watch epoch.
    const snapshot = await read('snapshot');
    if (expanded && (!Array.isArray(snapshot.work) || !snapshot.scope)) throw new DashboardPreparingError();
    const resources = { candidates, sourceFindings, ...(expanded ? {} : { campaign, updates, scope, work }) };
    const context = summarizeFollowUpContext(snapshot, { ...parameters, resources });
    return { viewerId, runId: projection.runId, context,
      summary: { ...summarizeDashboard(snapshot), followUpContext: context } };
  }

  async openAssessment(assessmentId, { signal, embedded = true } = {}) {
    const backend = this.assessmentBackend(assessmentId);
    if (!embedded) return this.openSource({ assessmentId, backend, signal, embedded });
    let identity, revoked = false;
    const acquire = async options => {
      if (revoked) throw new AssessmentAccessError();
      const auth = await this.acquire({ ...options, refreshToken: false });
      let current;
      try { current = JSON.stringify(viewerPrincipal(auth)); }
      catch { revoked = true; throw new AssessmentAccessError(); }
      if (identity && identity !== current) { revoked = true; throw new AssessmentAccessError(); }
      identity = current;
      return auth;
    };
    await viewerStep('assessment_identity', () => acquire({ expectedEnvironment: backend.environment,
      signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]) }));
    const dependencies = { acquire: this.acquire, transport: backend };
    const controlDependencies = { acquire, transport: backend };
    const opened = await this.openSource({ assessmentId, backend, signal, embedded });
    const session = this.sessions.get(opened.viewerId);
    session.managedHandoff = true;
    session.projection = new AssessmentDashboard(session.projection, {
      journalSequence: session.projection.journalSequence ?? 0,
      status: () => this.status({ assessmentId }, dependencies),
      prepareArchive: signal => this.prepareHandoffArchive(assessmentId, backend, dependencies, signal),
      releaseLive: () => this.stopChild(session),
      reportFailure: error => this.reportFailure(error, { assessmentId }),
    }).start();
    session.cancellation = new AssessmentCancellation({
      assessmentId,
      checkAccess: () => {
        if (revoked || this.closed || this.sessions.get(session.id) !== session) throw new DashboardAccessError();
        session.projection.checkAccess();
      },
      isArchive: () => Boolean(session.projection.archive),
      status: () => this.status({ assessmentId }, controlDependencies),
      cancel: () => this.cancel({ assessmentId }, controlDependencies),
    });
    return { ...opened, cancellation: true };
  }

  async assessmentAction(viewerId, action) {
    const session = this.sessions.get(viewerId);
    if (!session?.cancellation) throw new DashboardAccessError();
    const data = action === 'cancel' ? await session.cancellation.request() : await session.cancellation.read();
    return { viewerId, runId: session.projection.runId, assessmentId: session.assessmentId, data };
  }

  async prepareHandoffArchive(assessmentId, backend, dependencies, signal) {
    const receipt = await this.prepareResult(assessmentId, dependencies, signal);
    signal.throwIfAborted();
    if (receipt.error === 'no_native_run') return receipt;
    if (!receipt.ok) throw fail('Result is not ready');
    const holder = new ResultViewers({ binary: this.binary, connect: this.connect, startTimeoutMs: this.startTimeoutMs });
    const close = () => holder.closeAll();
    try {
      this.onProgress('opening');
      const opened = await holder.openSource({ assessmentId, backend, runPath: receipt.runPath, signal, embedded: true });
      return { source: holder.sessions.get(opened.viewerId).projection, close,
        isAlive: () => holder.isAlive(opened.viewerId) };
    } catch (error) { await close(); throw error; }
  }

  assessmentBackend(assessmentId) {
    const backend = resolveBackendSelection();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId ?? '') || !backend.enabled) throw fail('Assessment unavailable.');
    return Object.freeze({ name: process.env.CODEX_NIGHTLY_BACKEND_TARGET, ...backend });
  }

  async watchDashboard(viewerId, after, signal) {
    const projection = this.sessions.get(viewerId)?.projection;
    if (!projection?.watch) throw new DashboardAccessError();
    return { viewerId, runId: projection.runId, ...await projection.watch(after, signal) };
  }

  isAlive(viewerId) {
    const session = this.sessions.get(viewerId);
    if (session?.projection?.archive) return session.projection.archive.isAlive?.() ?? true;
    return Boolean(session?.projection && session.child && session.child.exitCode === null && session.child.signalCode === null);
  }

  close(viewerId, options) {
    return this.closeSession(viewerId, options);
  }

  async closeSession(viewerId, { removeExtractedCopy = false } = {}) {
    const session = this.sessions.get(viewerId);
    if (!session) return { ok: false, error: 'unknown_viewer' };
    try { await session.projection?.close(); }
    finally {
      await this.stopChild(session);
      this.sessions.delete(viewerId);
    }
    if (!session.child) return { ok: true, stopped: true, extractedCopyRemoved: false };
    if (removeExtractedCopy && session.managedDirectory && !session.cached) {
      await rm(join(session.managedDirectory, 'run'), { recursive: true, force: true });
    }
    return { ok: true, stopped: true, extractedCopyRemoved: Boolean(removeExtractedCopy && session.managedDirectory && !session.cached),
      ...(session.managedDirectory ? { archivePath: join(session.managedDirectory, 'result.tar.gz') } : {}) };
  }

  async stopChild(session) {
    if (!session.child || session.child.exitCode !== null || session.child.signalCode !== null) return;
    session.child.stdin.end();
    if (process.platform !== 'win32') session.child.kill('SIGTERM');
    const timer = setTimeout(() => session.child.kill('SIGKILL'), 3000);
    try { await session.exited; } finally { clearTimeout(timer); }
  }

  async closeAll() {
    this.closed = true;
    for (const controller of this.pendingOpens ?? []) controller.abort();
    await Promise.all([...this.sessions.keys()].map(id => this.closeSession(id)));
  }
}
