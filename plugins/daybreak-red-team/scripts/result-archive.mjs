// Spool network bytes to a private sibling. Publish only the verified inode.
import { createHash, randomUUID } from 'node:crypto';
import { link, open, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { sealCreatedCopy } from './local-file-access.mjs';
import { verifyResultGzip } from './result-gzip.mjs';
import { scanResultTar } from './result-preview.mjs';

async function inspectDiagnostic(chunks, byteLength, signal) {
  // A TAR the viewer cannot parse may still be a valid download. Keep
  // consuming the integrity verifier even if the optional scan exits early.
  const input = Readable.from(chunks);
  const scan = await scanResultTar(input.iterator({ destroyOnReturn: false }), byteLength, { signal })
    .catch(() => undefined);
  for await (const _ of input) { /* drain and propagate verification failures */ }
  return scan?.failureMessage;
}

export async function saveResultArchive(path, download, metadata, { signal, onVerify, findings = false, inspectFailure = false } = {}) {
  const temporary = path + '.' + randomUUID() + '.part';
  const file = await open(temporary, 'wx+', 0o600);
  try {
    await sealCreatedCopy(temporary);
    const digest = createHash('sha256');
    let size = 0;
    await download(async chunk => {
      signal?.throwIfAborted();
      size += chunk.length;
      if (size > metadata.stored.size_bytes) throw new Error('Oversized result');
      digest.update(chunk);
      await file.writeFile(chunk);
    });
    onVerify?.();
    let failureMessage;
    try {
      if (size !== metadata.stored.size_bytes || digest.digest('hex') !== metadata.stored.sha256) {
        throw new Error('Stored result differs from receipt');
      }
      if (!findings) {
        const source = file.createReadStream({ start: 0, autoClose: false });
        failureMessage = await verifyResultGzip(source, metadata, async chunks => {
          if (inspectFailure) return inspectDiagnostic(chunks, metadata.uncompressed.size_bytes, signal);
          for await (const _ of chunks) { /* drain verified output */ }
        }, { signal });
      }
    } catch (cause) {
      throw Object.assign(new Error('Invalid result archive', { cause }), { code: 'RESULT_INTEGRITY' });
    }
    await file.sync();
    signal?.throwIfAborted();
    await link(temporary, path);
    return failureMessage;
  } finally {
    try { await file.close(); } finally { await rm(temporary, { force: true }); }
  }
}
