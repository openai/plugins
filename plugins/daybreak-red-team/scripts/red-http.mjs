// Portable, bounded HTTPS transport for the Red control API. Credentials stay
// in this process; neither redirects nor automatic retries are permitted.
import { annotateViewerError } from './viewer-diagnostics.mjs';
const JSON_LIMIT = 64 * 1024;
const VALIDATION_STATUSES = new Set([400, 409, 422]);

export async function request(url, headers, readBody, fetchImpl = fetch,
  method = 'GET', body, writeChunk, expectedBytes, { readForbiddenValidation = false, maxJsonBytes = JSON_LIMIT } = {}) {
  const binary = typeof writeChunk === 'function';
  const isValidationStatus = status => VALIDATION_STATUSES.has(status) || (readForbiddenValidation && status === 403);
  const destination = new URL(url);
  if (destination.protocol !== 'https:' || destination.username || destination.password ||
      destination.hash || !['GET', 'POST', 'PATCH'].includes(method)) throw new Error('Invalid Red destination.');
  if (binary && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1)) {
    throw new Error('A binary result needs its declared size.');
  }
  const controller = new AbortController();
  // Bound inactivity for archive transfers. JSON reads keep their total deadline.
  const timeout = setTimeout(() => controller.abort(), binary ? 300000 : method === 'GET' ? 12000 : 60000);
  const maxBytes = binary ? expectedBytes : maxJsonBytes;
  let response;
  let reader;
  const cancel = () => { void reader?.cancel().catch(() => {}); };
  try {
    response = await fetchImpl(destination.href, {
      method, headers, ...(body === undefined ? {} : { body }),
      redirect: 'manual', signal: controller.signal,
    });
    if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) {
      throw new Error('Invalid Red response.');
    }
    const returnedHeaders = new Map();
    let headerBytes = 0;
    for (const [name, value] of response.headers) {
      headerBytes += name.length + value.length;
      if (headerBytes > 32768) throw new Error('Red response headers exceed the limit.');
      returnedHeaders.set(name.toLowerCase(), value);
    }
    let data = null;
    // Read bounded JSON validation errors for explicit projection by the caller.
    const validationError = !binary && isValidationStatus(response.status) &&
      /^application\/json(?:;|\s*$)/i.test(returnedHeaders.get('content-type') ?? '');
    if (readBody && ((response.status >= 200 && response.status < 300) || validationError)) {
      if (!response.body) throw new Error('Red response body is missing.');
      reader = response.body.getReader();
      controller.signal.addEventListener('abort', cancel, { once: true });
      if (controller.signal.aborted) cancel();
      const chunks = [];
      let size = 0;
      for (;;) {
        controller.signal.throwIfAborted();
        const { done, value } = await reader.read();
        controller.signal.throwIfAborted();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) throw new Error('Red response exceeds the limit.');
        if (binary && value.byteLength) timeout.refresh();
        if (binary) await writeChunk(value);
        else chunks.push(Buffer.from(value));
      }
      if (binary && size !== expectedBytes) throw new Error('Red result differs from its declared size.');
      if (!binary && /^application\/json(?:;|\s*$)/i.test(returnedHeaders.get('content-type') ?? '')) {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      }
    }
    return { status: response.status, headers: returnedHeaders, data };
  } catch (error) {
    // A definitive rejection stays a rejection even if its diagnostic body is
    // malformed, truncated, or oversized. Never return partial/raw body bytes.
    // Successful-response decode failures still leave acceptance uncertain.
    if (!binary && readBody && isValidationStatus(response?.status)) {
      return { status: response.status, headers: new Map(), data: null };
    }
    throw annotateViewerError(error, controller.signal.aborted ? { category: 'timeout' } : {});
  } finally {
    clearTimeout(timeout);
    controller.signal.removeEventListener('abort', cancel);
    try { if (reader) { await reader.cancel(); reader.releaseLock(); }
      else await response?.body?.cancel(); } catch {}
  }
}
