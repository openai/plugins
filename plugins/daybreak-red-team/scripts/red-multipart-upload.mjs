import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { proxyConnectFailure } from './viewer-diagnostics.mjs';

const parallelParts = 16;
const maxUnconfirmedAttempts = 5;

// Refreshing grants or replaying receipts cannot change proxy policy or credentials.
function checkRetry(error, signal) {
  signal.throwIfAborted();
  const proxy = proxyConnectFailure(error);
  if (proxy?.status === 403 || proxy?.status === 407) throw proxy;
}

function invalidPlan() {
  return new Error('Invalid multipart upload plan.');
}

async function backoff(headers, signal) {
  const after = headers?.get('retry-after') ?? '';
  const milliseconds = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
  await delay(Number.isFinite(milliseconds) ? Math.max(0, Math.min(milliseconds, 2 ** 31 - 1)) : 1000,
    undefined, { signal });
}

export async function uploadParts(plan, declared, read, verifySize, fetchImpl, { apiBaseUrl, authorize, refresh, complete, signal }) {
  const { multipart_session_id: session, part_size_bytes: size, part_count: count } = plan;
  if (typeof session !== 'string' || !session || !Number.isSafeInteger(size) || size < 1 ||
      !Number.isSafeInteger(count) || count < 1 || count !== Math.ceil(declared.size_bytes / size) ||
      !Array.isArray(plan.parts)) throw invalidPlan();
  if (plan.committing) return { pending: true };
  const api = new URL(apiBaseUrl);
  api.pathname = api.pathname.replace(/\/$/, '') + '/';
  const receipts = [];
  const uploadedHashes = [];
  const length = number => Math.min(size, declared.size_bytes - (number - 1) * size);

  async function grants(numbers) {
    const fresh = await refresh({ multipart_session_id: session, parts: numbers });
    if (fresh.multipart_session_id !== session || fresh.part_count !== count || fresh.part_size_bytes !== size ||
        !Array.isArray(fresh.parts)) throw invalidPlan();
    if (fresh.committing) return null;
    if (fresh.parts.length !== numbers.length) throw invalidPlan();
    const byNumber = new Map(fresh.parts.map(grant => [grant.number, grant]));
    return numbers.map(number => {
      const grant = byNumber.get(number);
      if (grant?.method !== 'PUT' || grant.size_bytes !== length(number) ||
          typeof grant.url !== 'string' || !grant.url || !grant.headers ||
          typeof grant.headers !== 'object' || Array.isArray(grant.headers)) throw invalidPlan();
      const url = new URL(grant.url, api);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw invalidPlan();
      const authenticated = url.origin === api.origin && url.pathname.startsWith(api.pathname);
      if (url.origin === api.origin && !authenticated) throw invalidPlan();
      const headers = new Headers(grant.headers);
      if (!headers.has('content-length')) headers.set('content-length', String(length(number)));
      return { number, url, method: grant.method, headers, authenticated };
    });
  }

  async function put({ number, url, method, headers, authenticated }, batchAuthorization) {
    if (authenticated) {
      const auth = await batchAuthorization();
      for (const [name, value] of Object.entries(auth)) headers.set(name, value);
    }
    const hash = createHash('sha256');
    let sent = 0;
    async function* body() {
      for await (const chunk of read((number - 1) * size, length(number))) {
        sent += chunk.length;
        hash.update(chunk);
        yield chunk;
      }
    }
    signal.throwIfAborted();
    let response;
    try {
      response = await fetchImpl(url, { method, headers, body: body(), duplex: 'half',
        credentials: 'omit', redirect: 'error', signal });
    } catch (error) {
      checkRetry(error, signal);
    }
    await response?.body?.cancel().catch(() => {});
    if (response?.ok && sent === length(number)) {
      const receipt = response.headers.get('etag');
      if (receipt) {
        receipts[number - 1] = { number, receipt };
        uploadedHashes[number - 1] = hash.digest('hex');
        return 'uploaded';
      }
    } else if (response && !response.ok && response.status < 500 &&
        ![401, 403, 408, 429].includes(response.status)) {
      throw new Error('Red multipart part was rejected.');
    }
    await backoff(response?.headers, signal);
    return response?.status === 429 ? 'throttled' : 'unconfirmed';
  }

  for (let first = 1; first <= count; first += parallelParts) {
    let numbers = Array.from({ length: Math.min(parallelParts, count - first + 1) }, (_, index) => first + index);
    const unconfirmed = new Map();
    while (numbers.length) {
      signal.throwIfAborted();
      const batch = await grants(numbers);
      if (!batch) return { pending: true };
      let auth;
      const batchAuthorization = () => (auth ??= authorize());
      // Wait for every stream to stop before closing the shared file handle.
      const results = await Promise.allSettled(batch.map(grant => put(grant, batchAuthorization)));
      const rejected = results.find(result => result.status === 'rejected');
      if (rejected) throw rejected.reason;
      numbers = numbers.filter((number, index) => {
        const state = results[index].value;
        if (state === 'unconfirmed') {
          const attempts = (unconfirmed.get(number) ?? 0) + 1;
          if (attempts === maxUnconfirmedAttempts) throw new Error('Red multipart part is still unconfirmed.');
          unconfirmed.set(number, attempts);
        }
        return state !== 'uploaded';
      });
    }
  }

  // Check the actual uploaded slices against the declared whole-file digest.
  // A positional second read avoids buffering or reordering concurrent bodies.
  const fileHash = createHash('sha256');
  for (const { number } of receipts) {
    const partHash = createHash('sha256');
    for await (const chunk of read((number - 1) * size, length(number))) {
      fileHash.update(chunk);
      partHash.update(chunk);
    }
    if (partHash.digest('hex') !== uploadedHashes[number - 1]) throw new Error('Input changed during upload.');
  }
  if (fileHash.digest('hex') !== declared.sha256) throw new Error('Input checksum differs from the campaign.');
  await verifySize();

  const completion = { multipart_session_id: session, receipts };
  for (;;) {
    signal.throwIfAborted();
    let result;
    try { result = await complete(completion); }
    catch (error) { checkRetry(error, signal); }
    if (result && result.status !== 202 && result.status !== 429 && result.status < 500) return { completed: result };
    // A lost response or 202 can be retried with the exact same receipts.
    await backoff(result?.headers, signal);
  }
}
