const details = new WeakMap();
const stages = new Set(['viewer_prepare', 'viewer_summary', 'assessment_identity', 'viewer_binding', 'assessment_status',
  'result_download', 'result_open', 'viewer_validation', 'executable_check', 'viewer_spawn', 'viewer_ready', 'dashboard_connect', 'snapshot_read', 'live_source']);
const categories = new Set(['unavailable', 'access_denied', 'source_preparing', 'timeout', 'cancelled', 'filesystem',
  'network', 'process_exit', 'invalid_response', 'remote_response', 'source_unavailable']);
const reasons = new Set(['source_rejected', 'http_rejected', 'policy_close', 'invalid_message', 'run_mismatch']);
const phases = new Set(['draft', 'provisioning', 'waiting_for_relay', 'running', 'exporting', 'finalizing', 'completed', 'cancelled', 'failed']);
const errnos = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EMFILE', 'ENFILE', 'EIO', 'ECONNREFUSED', 'ECONNRESET',
  'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET']);
const upstreamStages = new Set(['session', 'exchange', 'api', 'files', 'download', 'preview', 'cache', 'identity', 'live']);
const signals = new Set(['SIGTERM', 'SIGKILL', 'SIGABRT', 'SIGSEGV', 'SIGBUS', 'SIGILL', 'SIGINT']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function safeDetails(value = {}) {
  return {
    ...(stages.has(value.stage) ? { stage: value.stage } : {}),
    ...(categories.has(value.category) ? { category: value.category } : {}),
    ...(upstreamStages.has(value.upstreamStage) ? { upstreamStage: value.upstreamStage } : {}),
    ...(Number.isInteger(value.httpStatus) && value.httpStatus >= 100 && value.httpStatus <= 599 ? { httpStatus: value.httpStatus } : {}),
    ...(Number.isInteger(value.exitCode) && value.exitCode >= 0 && value.exitCode <= 0xffffffff ? { exitCode: value.exitCode } : {}),
    ...(signals.has(value.signal) ? { signal: value.signal } : {}),
    ...(errnos.has(value.errno) ? { errno: value.errno } : {}),
    ...(reasons.has(value.reason) ? { reason: value.reason } : {}),
    ...(phases.has(value.phase) ? { phase: value.phase } : {}),
    ...(Number.isInteger(value.closeCode) && value.closeCode >= 1000 && value.closeCode <= 4999 ? { closeCode: value.closeCode } : {}),
    // Native viewer close reasons are safe, locally authored text. Keep the
    // WebSocket control-frame bound; upstream reasons must stay behind the proxy.
    ...(typeof value.closeReason === 'string' && value.closeReason && Buffer.byteLength(value.closeReason, 'utf8') <= 123
      ? { closeReason: value.closeReason } : {}),
  };
}

// Keep the original error class and fail-closed classification. Never copy its
// message, stack, paths, URLs, response bodies, headers or child stderr.
export function annotateViewerError(error, context) {
  if (!(error instanceof Error)) error = new Error('Viewer operation failed');
  const errno = errnos.has(error.code) ? error.code : errnos.has(error.cause?.code) ? error.cause.code : undefined;
  const category = error.name === 'TimeoutError' || errno?.includes('TIMEOUT') || errno === 'ETIMEDOUT' ? 'timeout'
    : error.name === 'AbortError' ? 'cancelled' : errno ? (['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EMFILE', 'ENFILE', 'EIO'].includes(errno) ? 'filesystem' : 'network') : undefined;
  details.set(error, { ...safeDetails({ errno, category }), ...safeDetails(context), ...details.get(error) });
  return error;
}

// Keep only the status when propagating a CONNECT failure across upload
// retries. The original fetch error can contain a signed URL or credentials.
class ProxyConnectError extends Error {
  constructor(status) {
    super(`Proxy CONNECT failed with HTTP ${status}. Check proxy access and authentication.`);
    this.status = status;
  }
}

export function proxyConnectFailure(error) {
  if (error instanceof ProxyConnectError) return error;
  // Undici wraps CONNECT rejections in a cancellation error and exposes
  // the proxy status only in its message.
  const cause = error?.cause?.cause;
  const status = cause?.code === 'UND_ERR_ABORTED' &&
    /^Proxy response \(([1-5]\d\d)\) !== 200 when HTTP Tunneling$/.exec(cause.message)?.[1];
  if (status) return new ProxyConnectError(Number(status));
}

export function networkFailure(error) {
  const proxy = proxyConnectFailure(error);
  if (proxy) return { networkError: 'PROXY_CONNECT', proxyStatus: proxy.status, message: proxy.message };
  const { category, errno } = details.get(annotateViewerError(error));
  const networkError = category === 'timeout' ? errno ?? 'ETIMEDOUT'
    : category === 'network' ? errno
    : error instanceof TypeError && error.message === 'fetch failed' ? 'FETCH_FAILED' : undefined;
  if (!networkError) return {};
  return { networkError,
    message: `Network request failed (${networkError}). Check connectivity, HTTPS_PROXY, NO_PROXY and certificate trust.` };
}

export async function viewerStep(stage, operation) {
  try { return await operation(); }
  catch (error) { throw annotateViewerError(error, { stage }); }
}

export function inheritViewerError(error, source) {
  if (details.has(source)) details.set(error, details.get(source));
  return error;
}

/** Project only bounded, allowlisted facts into the host's log record. */
export function viewerFailureRecord(error, { stage = 'viewer_prepare', category, viewerId, assessmentId, ...context } = {}) {
  error = annotateViewerError(error, { ...safeDetails(context), stage, category });
  return { event: details.get(error)?.category === 'source_unavailable' ? 'dashboard_source_unavailable' : 'dashboard_startup_failed',
    category: 'unavailable', ...details.get(error),
    ...(typeof viewerId === 'string' && uuid.test(viewerId) ? { viewerId } : {}),
    ...(typeof assessmentId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ? { assessmentId } : {}),
  };
}
