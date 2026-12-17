import { checkPathLocality } from './local-file-access.mjs';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { createHash, X509Certificate } from 'node:crypto';
import { proxyConnectFailure } from './viewer-diagnostics.mjs';
import { uploadParts } from './red-multipart-upload.mjs';

export function validInputSize(file) {
  return Number.isSafeInteger(file.size_bytes) && file.size_bytes >= 0;
}

export class InvalidTargetCA extends Error {
  constructor() {
    super('Use exactly one currently valid public PEM CA certificate of at most 16 KiB, without a private key.');
  }
}

// X509Certificate alone accepts a certificate followed by more PEM blocks.
// Match the whole file and require the decoded bytes to be just that certificate.
function validateTargetCA(bytes) {
  const pem = bytes.toString('latin1').trim();
  const match = /^-----BEGIN CERTIFICATE-----[ \t]*\r?\n([A-Za-z0-9+/= \t\r\n]+)\n-----END CERTIFICATE-----$/.exec(pem);
  if (!match) throw new InvalidTargetCA();
  const base64 = match[1].replace(/\s/g, '');
  let certificate;
  try { certificate = new X509Certificate(Buffer.from(base64, 'base64')); }
  catch { throw new InvalidTargetCA(); }
  const now = Date.now();
  if (!certificate.ca || certificate.raw.toString('base64') !== base64 ||
      !(Date.parse(certificate.validFrom) <= now && now <= Date.parse(certificate.validTo))) {
    throw new InvalidTargetCA();
  }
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
  if (declared.targetCA && (declared.size_bytes < 1 || declared.size_bytes > 16 * 1024)) throw new InvalidTargetCA();
  await checkPathLocality(path);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== declared.size_bytes) throw new Error('Input file size or type differs from the campaign.');
    let caBytes;
    async function* bytes() {
      if (caBytes) {
        yield caBytes;
        return;
      }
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
    // Keep the checked CA bytes for the transfer. Reopening or rereading the
    // file could send a newly appended key before the final checksum check.
    const chunks = declared.targetCA ? [] : undefined;
    for await (const chunk of bytes()) chunks?.push(chunk);
    if (chunks) {
      caBytes = Buffer.concat(chunks);
      validateTargetCA(caBytes);
    }
    const contract = await prepare();
    if (contract?.multipart_session_id !== undefined) {
      if (!multipart) throw new Error('No Red multipart transport configured.');
      async function* read(position, remaining) {
        if (caBytes) {
          yield caBytes.subarray(position, position + remaining);
          return;
        }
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
    } catch (error) {
      throw proxyConnectFailure(error) ?? new Error('Private upload did not confirm completion. Reuse the same assessment and declared path; do not start yet.');
    }
    return contract;
  } finally { await file.close(); }
}
