// Spool network bytes to a private sibling. Publish only the verified inode.
import { createHash, randomUUID } from 'node:crypto';
import { link, open, rm } from 'node:fs/promises';
import { sealCreatedCopy } from './local-file-access.mjs';
import { verifyResultGzip } from './result-gzip.mjs';

export async function saveResultArchive(path, download, metadata, { signal, onVerify, findings = false } = {}) {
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
    try {
      if (size !== metadata.stored.size_bytes || digest.digest('hex') !== metadata.stored.sha256) {
        throw new Error('Stored result differs from receipt');
      }
      if (!findings) {
        const source = file.createReadStream({ start: 0, autoClose: false });
        await verifyResultGzip(source, metadata, async chunks => {
          for await (const _ of chunks) { /* drain verified output */ }
        }, { signal });
      }
    } catch (cause) {
      throw Object.assign(new Error('Invalid result archive', { cause }), { code: 'RESULT_INTEGRITY' });
    }
    await file.sync();
    signal?.throwIfAborted();
    await link(temporary, path);
  } finally {
    try { await file.close(); } finally { await rm(temporary, { force: true }); }
  }
}
