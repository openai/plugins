import { checkPathLocality } from './local-file-access.mjs';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { uploadParts } from './red-multipart-upload.mjs';

export function validInputSize(file) {
  return Number.isSafeInteger(file.size_bytes) && file.size_bytes >= 0;
}

function uploadContract(contract, size) {
  if (!contract || Object.keys(contract).some(key => !['upload_id', 'revision', 'upload_url', 'method', 'headers'].includes(key))) throw new Error('Unsupported upload contract semantics.');
  let url;
  try { url = new URL(contract.upload_url); } catch { throw new Error('Invalid private upload contract.'); }
  if (contract.method !== 'PUT' || url.protocol !== 'https:'
      || url.username || url.password || url.hash) throw new Error('Unsupported private upload destination.');
  if (!contract.headers || typeof contract.headers !== 'object' || Array.isArray(contract.headers)) throw new Error('Invalid upload headers.');
  const headers = new Headers();
  for (const [key, value] of Object.entries(contract.headers)) {
    if (typeof value !== 'string') throw new Error('Invalid upload header.');
    headers.set(key, value);
  }
  if (!headers.has('content-length')) headers.set('content-length', String(size));
  return {url, headers};
}

/** Only signed blob headers leave this helper; Codex/Red credentials never do. */
export async function uploadInput(path, declared, prepare, fetchImpl = fetch, multipart) {
  if (!validInputSize(declared)
      || !/^[0-9a-f]{64}$/.test(declared.sha256)) throw new Error('Invalid declared input.');
  await checkPathLocality(path);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== declared.size_bytes) throw new Error('Input file size or type differs from the campaign.');
    async function* bytes() {
      const hash = createHash('sha256');
      const buffer = Buffer.alloc(64 * 1024);
      let position = 0;
      for (;;) {
        multipart?.signal.throwIfAborted();
        const {bytesRead} = await file.read(buffer, 0, buffer.length, position);
        if (!bytesRead) break;
        position += bytesRead;
        if (position > declared.size_bytes) throw new Error('Input grew beyond its declared size.');
        const chunk = Buffer.from(buffer.subarray(0, bytesRead));
        hash.update(chunk);
        yield chunk;
      }
      if (position !== declared.size_bytes || hash.digest('hex') !== declared.sha256) throw new Error('Input checksum differs from the campaign.');
    }
    // Check local bytes before reserving remote storage; check again while streaming.
    for await (const _chunk of bytes()) { /* bounded preflight */ }
    const contract = await prepare();
    if (contract?.multipart_session_id !== undefined) {
      if (!multipart) throw new Error('No Red multipart transport configured.');
      async function* read(position, remaining) {
        while (remaining) {
          multipart.signal.throwIfAborted();
          const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, remaining));
          const { bytesRead } = await file.read(chunk, 0, chunk.length, position);
          if (!bytesRead) throw new Error('Input file changed during upload.');
          position += bytesRead;
          remaining -= bytesRead;
          yield chunk.subarray(0, bytesRead);
        }
      }
      const verifySize = async () => {
        if ((await file.stat()).size !== declared.size_bytes) throw new Error('Input size changed during upload.');
      };
      return await uploadParts(contract, declared, read, verifySize, fetchImpl, multipart);
    }
    const {url, headers} = uploadContract(contract, declared.size_bytes);
    try {
      const response = await fetchImpl(url, {method:'PUT', headers, body:bytes(), duplex:'half', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(300000)});
      await response.body?.cancel();
      if (!response.ok) throw new Error('Upload rejected');
    } catch {
      throw new Error('Private upload did not confirm completion. Reuse the same assessment and declared path; do not start yet.');
    }
    return contract;
  } finally { await file.close(); }
}
