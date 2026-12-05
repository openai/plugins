import { connectLiveDashboard } from './live-dashboard.mjs';
import { openDashboardSocket } from '../../../scripts/red-mcp/dashboard-socket.mjs';
import { annotateViewerError } from './viewer-diagnostics.mjs';
// Host-only adapter: the app receives projections, never loopback credentials.
const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const boundedParameter = text => typeof text === 'string' && text.length <= 2048 && !/[\u0000-\u001f]/.test(text);
export class DashboardAccessError extends Error {}
// Only the assessment control plane can establish an ownership denial.
export class AssessmentAccessError extends DashboardAccessError {}
export class DashboardPreparingError extends Error {}
export class DashboardParametersError extends Error {}
export class DashboardMethodNotFoundError extends Error {}
export function rejectProjectionRead(call, error) {
  const status = error.data?.status;
  if (error.code === -32601 && status === 404) {
    call.reject(new DashboardMethodNotFoundError('Method not found'));
    return;
  }
  if ([401, 403, 404, 409].includes(status)) throw new DashboardAccessError();
  call.reject(error.code === -32602 || status === 400
    ? new DashboardParametersError('Invalid parameters')
    : new Error('Projection unavailable'));
}
export const MAX_PROJECTION_BYTES = 4 * 1024 * 1024;
// Match runview.MaxHTTPContentBytes, with room for the JSON-RPC envelope.
export const MAX_HTTP_RPC_BYTES = 64 * 1024 * 1024 + 1024;
export const projectionReplyLimit = (resource, fallback) =>
  /^findings\/[^/]+\/evidence\/[^/]+$/.test(resource) ? MAX_HTTP_RPC_BYTES : fallback;
export function validateProjection(resource, parameters, runId) {
  if (typeof resource !== 'string' || resource.length > 512) throw new DashboardMethodNotFoundError('Unsupported projection');
  let segments;
  try { segments = resource.split('/').map(decodeURIComponent); }
  catch { throw new DashboardMethodNotFoundError('Unsupported projection'); }
  if (segments[0].includes(':') || !segments.every(segment => identifier.test(segment))) throw new DashboardMethodNotFoundError('Unsupported projection');
  const canonical = segments.join('/');
  // Authentication and read cancellation belong to this socket's transport.
  if (canonical === 'authenticate' || canonical === 'cancel-request') throw new DashboardMethodNotFoundError('Unsupported projection');
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters) || Object.keys(parameters).length > 20) throw new DashboardParametersError('Invalid parameters');
  for (const [key, value] of Object.entries(parameters)) {
    // LIDA owns the filter names and values accepted by each read.
    if (!key || !boundedParameter(key) || !boundedParameter(value)) throw new DashboardParametersError('Invalid parameters');
  }
  if (parameters.run_id && parameters.run_id !== runId) throw new DashboardAccessError();
  return canonical;
}

async function boundedJSON(response) {
  if ([401, 403, 404].includes(response.status)) { await response.body?.cancel(); throw annotateViewerError(new DashboardAccessError(), { httpStatus: response.status, category: 'access_denied' }); }
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json') || !response.body) {
    await response.body?.cancel(); throw annotateViewerError(new Error('Projection unavailable'), {
      httpStatus: response.status, category: response.ok ? 'invalid_response' : 'remote_response',
    });
  }
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_PROJECTION_BYTES) throw new Error('Projection too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel(); }
}

export async function connectDashboard(dashboardUrl, { signal, fetchImpl = fetch, openSocket = openDashboardSocket, live = false } = {}) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/#access=[A-Za-z0-9_-]{43}$/.test(dashboardUrl)) throw new Error('Invalid viewer URL');
  const url = new URL(dashboardUrl), origin = url.origin;
  const lifetime = new AbortController();
  const deadline = () => AbortSignal.any([lifetime.signal, ...(signal ? [signal] : []), AbortSignal.timeout(12000)]);
  const response = await fetchImpl(`${origin}/api/v1/session`, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: origin },
    body: JSON.stringify({ access: url.hash.slice('#access='.length) }), signal: deadline() });
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  const session = await boundedJSON(response);
  if (!/^lida_session_[a-f0-9]{12}=[A-Za-z0-9_-]{43}$/.test(cookie ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/.test(session.view_token ?? '') || session.version !== 1 ||
      !identifier.test(session.run_id ?? '') || session.stop || session.emergency_stop || session.finding_replay) throw new DashboardAccessError();
  const socketURL = new URL('/api/v1/ws', origin);
  socketURL.protocol = 'ws:';
  socketURL.searchParams.set('run_id', session.run_id);
  if (live) return connectLiveDashboard(session.run_id, { signal, openSocket: ({ cursor, maxPayload, signal }) => {
    const url = new URL(socketURL);
    url.searchParams.set('cursor', String(cursor));
    return openSocket(url, { cookie, proof: session.view_token, maxPayload, signal });
  } });
  const pending = new Map();
  let sequence = 0, socket, opening, failure;
  const disconnect = error => {
    const previous = socket;
    socket = undefined;
    for (const call of pending.values()) call.reject(error);
    pending.clear();
    previous?.terminate();
  };
  const close = () => {
    failure = new DashboardAccessError();
    disconnect(failure);
    lifetime.abort();
  };
  const receive = (bytes, binary) => {
    try {
      if (binary || bytes.length > MAX_HTTP_RPC_BYTES) throw new Error();
      const message = JSON.parse(bytes.toString('utf8'));
      if (message.jsonrpc !== '2.0') throw new Error();
      const call = pending.get(message.id);
      const isResult = !message.method && !message.error && message.result && typeof message.result === 'object' && !Array.isArray(message.result);
      // Cancelled reads can still receive a bounded reply from the server.
      if (isResult && typeof message.id === 'string' && !call) return;
      const limit = isResult
        ? call?.limit ?? MAX_PROJECTION_BYTES : MAX_PROJECTION_BYTES;
      if (bytes.length > limit) throw new Error();
      if (message.method === 'heartbeat') return;
      if (message.method === 'event') {
        const event = message.params;
        if (event?.data?.run_id !== session.run_id || event?.data?.kind === 'redaction.changed') throw new Error();
        return;
      }
      if (!call) return; // An aborted read may have already left the queue.
      if (message.error) {
        rejectProjectionRead(call, message.error);
      } else if (message.result && typeof message.result === 'object') call.resolve(message.result);
      else throw new Error();
    } catch { close(); }
  };
  const checkAccess = () => { if (failure) throw failure; };
  const connect = async () => {
    checkAccess();
    if (socket) return;
    if (!opening) opening = openSocket(socketURL, { cookie, proof: session.view_token,
      maxPayload: MAX_HTTP_RPC_BYTES, signal: lifetime.signal }).then(current => {
      if (failure) { current.terminate(); throw failure; }
      socket = current;
      // Lost reads fail once. A later query can reconnect to the local reader.
      current.on('close', code => {
        if (socket !== current) return;
        if (code === 1008) close();
        else disconnect(new Error('Projection unavailable'));
      });
      current.on('error', () => {}); // close carries the explicit policy-close code.
      current.on('message', (bytes, binary) => { if (socket === current) receive(bytes, binary); });
    }).catch(error => {
      if ([400, 401, 403, 404, 409].includes(error.httpStatus)) { close(); throw failure; }
      throw error;
    }).finally(() => { opening = undefined; });
    return opening;
  };
  await connect();
  return {
    runId: session.run_id,
    checkAccess,
    close,
    async read(resource, parameters = {}, requestSignal) {
      const canonical = validateProjection(resource, parameters, session.run_id);
      requestSignal?.throwIfAborted();
      await connect();
      const current = socket;
      if (pending.size >= 12) throw new Error('Too many projection requests');
      const id = `read-${++sequence}`;
      const wire = JSON.stringify({ jsonrpc: '2.0', id, method: canonical, params: { ...parameters, run_id: session.run_id } });
      if (Buffer.byteLength(wire) > 4096) throw new Error('Projection request too large');
      const readSignal = AbortSignal.any([lifetime.signal, ...(requestSignal ? [requestSignal] : []), AbortSignal.timeout(12000)]);
      const data = await new Promise((resolve, reject) => {
        let sent = false;
        const finish = callback => value => { readSignal.removeEventListener('abort', abort); pending.delete(id); callback(value); };
        const abort = () => {
          finish(reject)(new Error('Projection read cancelled'));
          if (sent && socket === current) {
            try {
              if (current.bufferedAmount > 1024 * 1024) throw new Error('Projection unavailable');
              current.send(JSON.stringify({ jsonrpc: '2.0', id: `cancel-${id}`, method: 'cancel-request', params: { id } }), error => {
              if (error && socket === current) disconnect(new Error('Projection unavailable'));
            }); } catch { if (socket === current) disconnect(new Error('Projection unavailable')); }
          }
        };
        if (readSignal.aborted) return abort();
        readSignal.addEventListener('abort', abort, { once: true });
        pending.set(id, { resolve: finish(resolve), reject: finish(reject), limit: projectionReplyLimit(canonical, MAX_PROJECTION_BYTES) });
        try { current.send(wire, error => { if (error && socket === current) disconnect(new Error('Projection unavailable')); }); sent = true; }
        catch { if (socket === current) disconnect(new Error('Projection unavailable')); }
      });
      checkAccess();
      if (data.run_id !== undefined && data.run_id !== session.run_id ||
          canonical === 'snapshot' && (data.run_id !== session.run_id || data.version !== 1 || data.campaign?.reconstructed !== true)) {
        close(); throw new DashboardAccessError();
      }
      return data;
    },
  };
}
