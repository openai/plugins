import { DashboardAccessError, validateProjection, MAX_HTTP_RPC_BYTES, rejectProjectionRead, projectionReplyLimit } from './dashboard-projection.mjs';
import { annotateViewerError } from './viewer-diagnostics.mjs';
import { DashboardWatchEvents } from './dashboard-watch-events.mjs';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const unavailable = () => new Error('Live assessment data is temporarily unavailable');
export const MAX_LIVE_BYTES = 6 * 1024 * 1024;
const LIVE_RETIRED = 4410;

const updateFields = new Set(['version', 'run_id', 'sequence', 'journal_sequence', 'kind', 'durable', 'finding_id', 'worker_id']);

// Only the native compact wire contract crosses into an MCP App. Older native
// frames may contain full records. Those still wake the app for a full refresh.
function compactUpdate(data) {
  return count(data.journal_sequence) && identifier(data.kind) && typeof data.durable === 'boolean' &&
    (data.finding_id === undefined || identifier(data.finding_id)) &&
    (data.worker_id === undefined || identifier(data.worker_id)) &&
    Object.keys(data).every(key => updateFields.has(key));
}

/** Embedded-app adapter for the local native stream. Red credentials and source
 * selection belong to the viewer executable. No URLs or raw errors leave it.
 * Events invalidate projections; they are not a second client-side data store.
 */
export class LiveDashboard {
  constructor(runId, { openSocket, now = Date.now, heartbeatMs = 45000, retryMs = 1000, watchMs = 10000 } = {}) {
    if (!identifier(runId) || typeof openSocket !== 'function') throw unavailable();
    this.runId = runId;
    Object.assign(this, { openSocket, now, heartbeatMs, retryMs, watchMs });
    this.lifetime = new AbortController();
    this.pending = new Map();
    this.waiters = new Set();
    this.events = new DashboardWatchEvents();
    this.revision = 0;
    this.invalidation = 0;
    this.cursor = 0;
    this.journalSequence = 0;
    this.requestID = 0;
    this.unconfirmedAttempts = 0;
    this.retryAt = 0;
  }

  change(invalidate = false, events) {
    this.revision++;
    this.events.record(this.revision, events);
    if (invalidate) this.invalidation++;
    for (const wake of [...this.waiters]) wake();
  }

  scheduleRetry() {
    if (this.revoked || !this.unconfirmedAttempts) return;
    this.retryAt = this.now() + Math.min(this.retryMs * 2 ** Math.min(this.unconfirmedAttempts - 1, 4), 10000);
  }

  disconnect(revoked = false, details = {}) {
    if (revoked && !this.failure) this.failure = annotateViewerError(new DashboardAccessError(), {
      stage: 'live_source', category: 'source_unavailable', reason: 'source_rejected', ...details,
    });
    this.revoked ||= revoked;
    this.scheduleRetry();
    const socket = this.socket;
    this.socket = undefined;
    clearTimeout(this.heartbeat);
    for (const call of this.pending.values()) call.reject(this.revoked ? this.failure : unavailable());
    this.pending.clear();
    socket?.terminate();
    if (socket || revoked) this.change(revoked);
  }

  close() { this.lifetime.abort(); this.disconnect(true); }

  observeRunningRevision(revision) {
    this.runningRevision = revision;
    // A dial may report retirement after another process restarts the assessment.
    if (this.retryAt !== Infinity || (revision && revision === this.dialRevision)) return;
    this.retryAt = 0;
    this.change();
  }

  async connect() {
    if (this.revoked || this.lifetime.signal.aborted) throw this.failure ?? new DashboardAccessError();
    if (this.socket) return;
    if (this.opening) return this.opening;
    if (this.now() < this.retryAt) throw unavailable();
    this.unconfirmedAttempts++;
    this.opening = this.establish().catch(error => {
      if (error instanceof DashboardAccessError || [400, 401, 403, 404, 409].includes(error.httpStatus)) {
        this.disconnect(true, { reason: 'http_rejected', httpStatus: error.httpStatus });
        throw this.failure;
      }
      this.scheduleRetry();
      throw unavailable();
    }).finally(() => { this.opening = undefined; });
    return this.opening;
  }

  async establish() {
    this.dialRevision = this.runningRevision;
    const socket = await this.openSocket({ runId: this.runId, cursor: this.cursor,
      maxPayload: MAX_HTTP_RPC_BYTES, signal: this.lifetime.signal });
    if (this.lifetime.signal.aborted || this.revoked) { socket.terminate(); throw new DashboardAccessError(); }
    this.socket = socket;
    const heartbeat = () => {
      clearTimeout(this.heartbeat);
      this.heartbeat = setTimeout(() => { if (this.socket === socket) this.disconnect(); }, this.heartbeatMs);
      this.heartbeat.unref?.();
    };
    socket.on('close', (code, reason) => {
      if (this.socket !== socket) return;
      // The native loopback viewer replaces upstream close text with its own
      // safe reason. Preserve that diagnostic without parsing its wording.
      this.disconnect(code === 1008, { reason: 'policy_close', closeCode: code,
        closeReason: String(reason ?? '') });
      // The assessment poll owns the handoff once this viewer has exited.
      if (code === LIVE_RETIRED) this.retryAt = Infinity;
    });
    // ws emits error before close; let close preserve the policy-close distinction.
    socket.on('error', () => {});
    socket.on('message', (bytes, binary) => {
      if (this.socket !== socket) return;
      try {
        if (binary || bytes.length > MAX_HTTP_RPC_BYTES) throw new DashboardAccessError();
        const message = JSON.parse(bytes.toString('utf8'));
        if (message.jsonrpc !== '2.0') throw new DashboardAccessError();
        const call = this.pending.get(message.id);
        const isResult = !message.method && !message.error && message.result && typeof message.result === 'object' && !Array.isArray(message.result);
        // Cancelled reads can still receive a bounded reply from the server.
        if (isResult && typeof message.id === 'string' && !call) return;
        const limit = isResult
          ? call?.limit ?? MAX_LIVE_BYTES : MAX_LIVE_BYTES;
        if (bytes.length > limit) throw new DashboardAccessError();
        heartbeat();
        if (message.method === 'event') {
          const { event, data } = message.params ?? {};
          if (!['update', 'snapshot.required', 'closed'].includes(event) || !data || data.version !== 1 ||
              !identifier(data.run_id) || !count(data.sequence) || this.runId && data.run_id !== this.runId) throw new DashboardAccessError();
          this.runId ??= data.run_id;
          if (count(data.journal_sequence)) this.journalSequence = Math.max(this.journalSequence, data.journal_sequence);
          const snapshotRequired = event === 'snapshot.required';
          const invalidate = (snapshotRequired && data.discard_previous !== false) || data.kind === 'redaction.changed';
          if (invalidate || snapshotRequired) {
            // A reset cancels obsolete reads while the frontend retains its cached view.
            for (const call of this.pending.values()) call.reject(unavailable());
            this.pending.clear();
          }
          if (snapshotRequired || invalidate || data.sequence > this.cursor || event === 'closed') {
            const events = !invalidate && event === 'update' && data.sequence === this.cursor + 1 && compactUpdate(data)
              ? [data] : undefined;
            this.cursor = snapshotRequired ? data.sequence : Math.max(this.cursor, data.sequence);
            this.change(invalidate, events);
          }
          if (event === 'closed') return this.disconnect();
        } else if (message.method !== 'heartbeat') {
          if (!call) return;
          if (message.error) {
            rejectProjectionRead(call, message.error);
          } else if (message.result && typeof message.result === 'object' && !Array.isArray(message.result)) {
            call.resolve(message.result);
          } else throw new DashboardAccessError();
        }
        // The loopback upgrade precedes the hosted dial. A forwarded frame confirms the stream.
        this.unconfirmedAttempts = 0;
        this.retryAt = 0;
      } catch { this.disconnect(true, { reason: 'invalid_message' }); }
    });
    heartbeat();
    // Reconnect wakes the watcher so React Query can reconcile cached reads.
    this.change();
  }

  async read(resource, parameters = {}, signal) {
    const canonical = validateProjection(resource, parameters, this.runId);
    signal?.throwIfAborted();
    await this.connect();
    signal?.throwIfAborted();
    if (this.pending.size >= 12) throw unavailable();
    const id = `read-${++this.requestID}`;
    const wire = JSON.stringify({ jsonrpc: '2.0', id, method: canonical,
      params: { ...parameters, ...(this.runId ? { run_id: this.runId } : {}) } });
    if (Buffer.byteLength(wire) > 4096) throw unavailable();
    const socket = this.socket;
    const invalidation = this.invalidation;
    const data = await new Promise((resolve, reject) => {
      let sent = false;
      const readSignal = AbortSignal.any([this.lifetime.signal, ...(signal ? [signal] : []), AbortSignal.timeout(12000)]);
      const finish = callback => value => { readSignal.removeEventListener('abort', abort); this.pending.delete(id); callback(value); };
      const abort = () => {
        finish(reject)(unavailable());
        if (sent && this.socket === socket) {
          try {
            if (socket.bufferedAmount > 1024 * 1024) throw unavailable();
            socket.send(JSON.stringify({ jsonrpc: '2.0', id: `cancel-${id}`, method: 'cancel-request', params: { id } }), error => {
            if (error && this.socket === socket) this.disconnect();
          }); } catch { if (this.socket === socket) this.disconnect(); }
        }
      };
      if (readSignal.aborted) return abort();
      readSignal.addEventListener('abort', abort, { once: true });
      this.pending.set(id, { resolve: finish(resolve), reject: finish(reject), resource: canonical, limit: projectionReplyLimit(canonical, MAX_LIVE_BYTES) });
      try { socket.send(wire, error => { if (error && this.socket === socket) this.disconnect(); }); sent = true; }
      catch { this.disconnect(); }
    });
    if (this.revoked || this.socket !== socket) throw this.revoked ? this.failure : unavailable();
    if (this.invalidation !== invalidation) throw unavailable();
    if (data.run_id !== undefined && this.runId && data.run_id !== this.runId ||
        canonical === 'snapshot' && (!identifier(data.run_id) || data.version !== 1 || !count(data.sequence))) {
      this.disconnect(true); throw new DashboardAccessError();
    }
    if (canonical === 'snapshot') {
      this.runId ??= data.run_id;
      if (count(data.journal_sequence)) this.journalSequence = Math.max(this.journalSequence, data.journal_sequence);
    }
    return data;
  }

  async watch(after, signal) {
    if (!count(after) || after > this.revision || this.waiters.size >= 8) throw unavailable();
    signal?.throwIfAborted();
    try { await this.connect(); } catch (error) { if (error instanceof DashboardAccessError) throw error; }
    if (this.revoked) throw this.failure;
    if (this.waiters.size >= 8) throw unavailable();
    if (after === this.revision) await new Promise(resolve => {
      const done = () => { clearTimeout(timer); this.waiters.delete(done); signal?.removeEventListener('abort', done); resolve(); };
      const timer = setTimeout(done, this.socket ? this.watchMs : Math.min(this.watchMs, Math.max(1, this.retryAt - this.now())));
      this.waiters.add(done);
      signal?.addEventListener('abort', done, { once: true });
      if (signal?.aborted) done();
    });
    signal?.throwIfAborted();
    if (this.revoked) throw this.failure;
    return { revision: this.revision, invalidation: this.invalidation, connected: !!this.socket, events: this.events.since(after) };
  }
}

export async function connectLiveDashboard(runId, options = {}) {
  const source = new LiveDashboard(runId, options);
  const abort = () => source.close();
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    options.signal?.throwIfAborted();
    // The server may reset an initial/replayed cursor while our first read is
    // in flight. Discard that response, then request a fresh snapshot on the
    // same authenticated socket. Repeated resets remain bounded and fail closed.
    for (let attempt = 0; ; attempt++) {
      const revision = source.revision;
      try {
        await source.read('snapshot', {}, options.signal);
        break;
      } catch (error) {
        if (attempt >= 2 || source.revoked || !source.socket || options.signal?.aborted ||
            source.revision === revision) throw error;
      }
    }
    return source;
  } catch (error) { source.close(); throw error; }
  finally { options.signal?.removeEventListener('abort', abort); }
}
