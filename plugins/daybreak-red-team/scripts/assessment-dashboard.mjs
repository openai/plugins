import { DashboardAccessError, DashboardMethodNotFoundError, DashboardParametersError, DashboardPreparingError, AssessmentAccessError, validateProjection } from './dashboard-projection.mjs';
import { annotateViewerError } from './viewer-diagnostics.mjs';
import { DashboardWatchEvents } from './dashboard-watch-events.mjs';
import { startupFailure } from './assessment-failure.mjs';

const count = value => Number.isSafeInteger(value) && value >= 0;
const denied = result => (!result?.stage || result.stage === 'api') && [401, 403, 404].includes(result?.httpStatus);
const settled = new Set(['completed', 'failed', 'cancelled']);

export class PreviewError extends Error {
  constructor(result, assessment) {
    super('Assessment preview is unavailable');
    this.sourceCode = result.error;
    this.result = result;
    if (result.error === 'no_native_run' && assessment?.phase === 'failed') {
      const { failureMessage, diagnostic } = startupFailure(result.failureMessage, assessment.failureMessage);
      this.result = { ...result, error: 'assessment_failed', failureMessage };
      this.diagnostic = diagnostic;
    }
  }
}

/** Owns source readiness, never response data. Only identity, cursors and lifecycle
 * counters survive a read. The frontend owns any retained presentation. */
export class AssessmentDashboard {
  constructor(live, { runId = live?.runId, status, prepareArchive, releaseLive = async () => {},
    journalSequence = 0, pollMs = 10000, watchMs = 10000, reportFailure = () => {} } = {}) {
    this.runId = runId;
    this.source = live;
    this.status = status;
    this.prepareArchive = prepareArchive;
    this.releaseLive = releaseLive;
    this.reportFailure = reportFailure;
    this.journalSequence = journalSequence;
    this.pollMs = pollMs;
    this.watchMs = watchMs;
    this.revision = 0;
    this.invalidation = 0;
    this.liveInvalidation = 0;
    this.epoch = 0;
    this.connected = true;
    this.state = 'live';
    this.retryAt = 0; this.failures = 0;
    this.waiters = new Set();
    this.events = new DashboardWatchEvents();
    this.lifetime = new AbortController();
  }

  start() {
    this.following = this.followLive(this.source);
    this.polling = this.poll();
    return this;
  }

  static fromDiagnostics(runId, receipt, assessment) {
    const dashboard = new AssessmentDashboard(undefined, { runId });
    dashboard.phase = assessment.phase;
    dashboard.failureMessage = assessment.failureMessage;
    dashboard.installArchive(receipt);
    return dashboard;
  }

  installArchive(archive) {
    const diagnosticsOnly = archive.error === 'no_native_run';
    this.epoch++; // Discard in-flight reads from the old source.
    this.source = archive.source;
    this.archive = archive;
    this.discarded = false;
    this.connected = !diagnosticsOnly;
    this.state = diagnosticsOnly ? 'no_native_run' : 'archive';
    this.changed(diagnosticsOnly);
  }

  changed(invalidate = false, events) {
    this.revision++;
    this.events.record(this.revision, events);
    if (invalidate) { this.invalidation++; this.epoch++; }
    for (const wake of [...this.waiters]) wake();
  }

  close() {
    if (this.lifetime.signal.aborted) return this.stopping;
    this.lifetime.abort();
    this.source?.close();
    this.changed(true);
    this.stopping = Promise.allSettled([this.archive?.close?.(), this.preparing]);
    return this.stopping;
  }

  checkAccess() {
    if (this.sourceFailure) throw this.sourceFailure;
    if (this.lifetime.signal.aborted) throw new DashboardAccessError();
    if (this.archive) this.archive.source?.checkAccess?.();
    else this.syncLiveInvalidation();
  }

  // The socket can receive a redaction before the background watch delivers it.
  syncLiveInvalidation(invalidation = this.source.invalidation) {
    if (this.discarded || this.archive) return false;
    if (this.source.revoked) {
      this.failSource(this.source.failure);
    } else if (invalidation > this.liveInvalidation) {
      this.liveInvalidation = invalidation;
      this.changed(true);
    } else return false;
    return true;
  }

  failSource(error) {
    if (this.lifetime.signal.aborted || this.discarded) return;
    if (this.archive) {
      this.sourceFailure = error;
      this.close();
    } else {
      // Discard invalid live data, but keep the existing assessment GET/archive
      // poll alive. Never reopen or retry the rejected source.
      this.discarded = true;
      this.connected = false;
      this.source.close();
      this.changed(true);
    }
    try { void Promise.resolve(this.reportFailure(annotateViewerError(error, {
      stage: 'live_source', category: 'source_unavailable', phase: this.phase,
    }))).catch(() => {}); } catch { /* Logging cannot block invalidation. */ }
  }

  async read(resource, parameters = {}, signal) {
    validateProjection(resource, parameters, this.runId);
    this.checkAccess();
    signal?.throwIfAborted();
    if (this.archive?.error === 'no_native_run') throw new PreviewError(this.archive, this);
    if (!this.connected) throw new DashboardPreparingError();
    const source = this.source, epoch = this.epoch;
    let data;
    try { data = await source.read(resource, parameters, signal); }
    catch (error) {
      // An old request cannot revoke or overwrite its replacement.
      if (source !== this.source || epoch !== this.epoch) throw new DashboardPreparingError();
      if (error instanceof DashboardAccessError) {
        this.failSource(error); throw this.archive ? error : new DashboardPreparingError();
      }
      if (this.archive || error instanceof DashboardParametersError || error instanceof DashboardMethodNotFoundError) throw error;
      throw new DashboardPreparingError();
    }
    this.checkAccess();
    signal?.throwIfAborted();
    if (source !== this.source || epoch !== this.epoch) throw new DashboardPreparingError();
    if (resource === 'snapshot') {
      if (data?.run_id !== this.runId || !count(data.sequence)) {
        this.failSource(annotateViewerError(new DashboardAccessError(), { reason: 'run_mismatch' }));
        throw this.archive ? this.sourceFailure : new DashboardPreparingError();
      }
      if (count(data.journal_sequence)) this.journalSequence = Math.max(this.journalSequence, data.journal_sequence);
    }
    return data;
  }

  async followLive(live) {
    let revision = 0;
    while (!this.lifetime.signal.aborted && this.source === live) {
      try {
        const update = await live.watch(revision, this.lifetime.signal);
        if (this.source !== live || this.lifetime.signal.aborted || this.discarded) return;
        this.connected = update.connected;
        this.state = this.preparing ? 'preparing' : update.connected ? 'live' : 'waiting';
        this.journalSequence = Math.max(this.journalSequence, live.journalSequence ?? 0);
        if ((update.revision !== revision || update.connected !== this.lastConnected) &&
            !this.syncLiveInvalidation(live.invalidation ?? update.invalidation)) {
          const events = update.invalidation === this.liveInvalidation && update.connected && this.lastConnected ? update.events : undefined;
          this.changed(false, events);
        }
        revision = update.revision;
        this.lastConnected = update.connected;
        await this.pause(250);
      } catch (error) {
        if (this.source !== live || this.lifetime.signal.aborted || this.discarded) return;
        if (error instanceof DashboardAccessError) { this.failSource(error); return; }
        this.connected = false; this.state = 'waiting'; this.changed();
        await this.pause(this.pollMs);
      }
    }
  }

  async poll() {
    while (!this.lifetime.signal.aborted && !this.archive) {
      try {
        const result = await this.status();
        if (this.lifetime.signal.aborted || this.archive) return;
        if (denied(result)) { this.sourceFailure = new AssessmentAccessError(); this.close(); return; }
        if (result?.ok) {
          const before = this.presentationState();
          const assessment = result.assessment;
          if (assessment?.phase === 'running' && !assessment.cancel_requested) {
            this.source.observeRunningRevision?.(assessment.revision);
          }
          this.phase = assessment?.phase;
          this.failureMessage = assessment?.failureMessage;
          // A previous execution may have a retained result while its restart runs.
          this.resultAvailable = settled.has(this.phase) ? assessment.result_available : undefined;
          if (this.resultAvailable && !this.preparing && Date.now() >= this.retryAt) {
            this.preparing = this.prepare().finally(() => { this.preparing = undefined; });
            this.state = 'preparing';
          }
          if (before !== this.presentationState()) this.changed();
        }
      } catch (error) {
        if (this.lifetime.signal.aborted || this.archive) return;
        if (error instanceof AssessmentAccessError) { this.sourceFailure = error; this.close(); return; }
      }
      await this.pause(this.pollMs);
    }
  }

  async prepare() {
    let archive;
    try {
      archive = await this.prepareArchive(this.lifetime.signal);
      this.checkAccess();
      if (archive.error !== 'no_native_run') {
        const snapshot = await archive.source.read('snapshot', {}, this.lifetime.signal);
        this.checkAccess();
        archive.source.checkAccess?.();
        if (archive.source.runId !== this.runId || snapshot.run_id !== this.runId ||
            snapshot.version !== 1 || !count(snapshot.sequence) || !count(snapshot.journal_sequence) ||
            snapshot.journal_sequence < Math.max(this.journalSequence, this.source.journalSequence ?? 0)) {
          throw new Error('Archive does not match the current presentation');
        }
        this.journalSequence = snapshot.journal_sequence;
      }
      const previous = this.source;
      this.installArchive(archive);
      previous.close();
      await this.releaseLive();
    } catch (error) {
      if (archive && this.archive !== archive) await archive.close?.();
      if (error instanceof DashboardAccessError) { this.sourceFailure = error; this.close(); }
      else if (!this.lifetime.signal.aborted && !this.archive) {
        this.retryAt = Date.now() + Math.min(this.pollMs * 2 ** Math.min(this.failures++, 4), 60000);
        this.state = 'retrying'; this.changed();
      }
    }
  }

  pause(ms, signal, wakeOnChange = false) {
    return new Promise(resolve => {
      const signals = [this.lifetime.signal, ...(signal ? [signal] : [])];
      const done = () => {
        clearTimeout(timer); this.waiters.delete(done);
        for (const item of signals) item.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms); timer.unref?.();
      for (const item of signals) item.addEventListener('abort', done, { once: true });
      if (wakeOnChange) this.waiters.add(done);
      if (signals.some(item => item.aborted)) done();
    });
  }

  async watch(after, signal) {
    this.checkAccess();
    if (!count(after) || after > this.revision || this.waiters.size >= 8) throw new Error('Invalid watch');
    if (after === this.revision) await this.pause(this.watchMs, signal, true);
    this.checkAccess(); signal?.throwIfAborted();
    return this.updateSince(after);
  }

  updateSince(after) {
    this.checkAccess();
    // Restored tabs already have a run identity. They follow this watch
    // instead of going through the first-run preparation error screen.
    const failureMessage = this.phase === 'failed' && this.archive?.error === 'no_native_run'
      ? startupFailure(this.archive.failureMessage, this.failureMessage).failureMessage : undefined;
    return { revision: this.revision, invalidation: this.invalidation, events: this.events.since(after),
      ...(failureMessage ? { failureMessage } : {}),
      connected: this.connected, state: this.presentationState() };
  }

  presentationState() {
    if (this.archive) return this.state;
    if (this.preparing || this.resultAvailable === true) return 'opening_results';
    if (this.resultAvailable === false) return 'results_unavailable';
    if (!this.connected && (this.phase === 'exporting' || this.phase === 'finalizing')) return 'exporting';
    return this.state;
  }
}
