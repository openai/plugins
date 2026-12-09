import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { checkLocalAccess, privateTemp, sealCreatedCopy } from './local-file-access.mjs';
import { saveResultArchive } from './result-archive.mjs';
import { validGzipResult } from './result-gzip.mjs';
import { extractVerifiedResult } from './result-preview.mjs';

const missing = error => error.code === 'ENOENT';

async function directory(path) {
  try { await mkdir(path, { mode: 0o700 }); await sealCreatedCopy(path, { tree: true }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  await checkLocalAccess(path, { directory: true });
}

async function readPrivate(path, maximum, { sha256, retain = true, signal } = {}) {
  await checkLocalAccess(path);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maximum) throw new Error('Invalid cached result');
    const chunks = [];
    const digest = createHash('sha256');
    let size = 0;
    for await (const chunk of file.createReadStream({ autoClose: false, start: 0, end: maximum, signal })) {
      size += chunk.length;
      if (size > maximum) throw new Error('Invalid cached result');
      digest.update(chunk);
      if (retain) chunks.push(chunk);
    }
    if (sha256 && (size !== maximum || digest.digest('hex') !== sha256)) throw new Error('Cached archive differs from receipt');
    return retain ? Buffer.concat(chunks, size) : undefined;
  } finally { await file.close(); }
}

async function publish(path, bytes) {
  const temporary = `${path}.${randomUUID()}.part`;
  try {
    const file = await open(temporary, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    await sealCreatedCopy(temporary);
    try { await link(temporary, path); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  } finally { await rm(temporary, { force: true }); }
}

/** Host-private cache, accessed only after a fresh authenticated result lookup.
 * No credentials or access URLs are persisted. Publication never exposes a
 * partial extraction. Concurrent processes can publish the same immutable copy.
 */
export class ResultCache {
  constructor(root = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'codex-security-red-results')) {
    this.root = root;
    this.pending = new Map();
  }

  async prepare(input, onProgress = () => {}) {
    const { assessmentId, binding, metadata } = input;
    if (!isAbsolute(this.root) || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ||
        !/^[a-f0-9]{64}$/.test(binding) || !validGzipResult(metadata)) throw new Error('Invalid result identity');
    const key = join(this.root, binding, assessmentId, metadata.stored.sha256);
    if (!this.pending.has(key)) {
      const pending = this.prepareEntry(key, input, onProgress).finally(() => this.pending.delete(key));
      this.pending.set(key, pending);
    }
    return this.pending.get(key);
  }

  async prepareEntry(path, { assessmentId, binding, metadata, download, signal }, progress) {
    signal?.throwIfAborted();
    progress('checking_cache');
    for (const part of [this.root, join(this.root, binding), join(this.root, binding, assessmentId), path]) await directory(part);
    const archivePath = join(path, 'result.tar.gz');
    const runPath = join(path, 'run');
    let archivePresent = false;
    const verification = { sha256: metadata.stored.sha256, retain: false, signal };
    try { await readPrivate(archivePath, metadata.stored.size_bytes, verification); archivePresent = true; }
    catch (error) { if (!missing(error)) throw error; }
    if (!archivePresent) {
      progress('downloading');
      try { await saveResultArchive(archivePath, download, metadata, { signal, onVerify: () => progress('verifying') }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      await readPrivate(archivePath, metadata.stored.size_bytes, verification);
    }
    const receipt = { sha256: metadata.stored.sha256, sizeBytes: metadata.stored.size_bytes, metadata, signal };
    // Only service-defined integrity metadata is retained, never the raw status.
    await publish(join(path, 'receipt.json'), JSON.stringify({ version: 1, assessmentId, binding,
      format: 'gzip', stored: metadata.stored, uncompressed: metadata.uncompressed }));
    const result = { archivePath, runPath, managedDirectory: path, format: 'gzip',
      sha256: metadata.stored.sha256, sizeBytes: metadata.stored.size_bytes };
    const markerPath = join(path, 'extracted.json');
    try {
      const marker = JSON.parse((await readPrivate(markerPath, 4096)).toString('utf8'));
      if (marker.version !== 1 || marker.sha256 !== metadata.uncompressed.sha256 || typeof marker.previewAvailable !== 'boolean') throw new Error('Invalid extracted result receipt');
      await checkLocalAccess(runPath, { directory: true });
      // The native saved-run reader verifies the journal and evidence on opening.
      let failureMessage;
      if (!marker.previewAvailable) {
        ({ failureMessage } = await extractVerifiedResult(archivePath, receipt));
      }
      return { ...result, previewAvailable: marker.previewAvailable, ...(failureMessage ? { failureMessage } : {}) };
    } catch (error) { if (!missing(error)) throw error; }
    progress('extracting');
    const staging = await privateTemp(join(path, '.extract-'));
    try {
      const extracted = await extractVerifiedResult(archivePath, { ...receipt, outputDir: join(staging, 'run') });
      signal?.throwIfAborted();
      try { await rename(join(staging, 'run'), runPath); }
      catch (error) {
        if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
        await checkLocalAccess(runPath, { directory: true });
      }
      await publish(markerPath, JSON.stringify({ version: 1, sha256: metadata.uncompressed.sha256,
        previewAvailable: extracted.previewAvailable }));
      return { ...result, previewAvailable: extracted.previewAvailable,
        ...(extracted.failureMessage ? { failureMessage: extracted.failureMessage } : {}) };
    } catch (error) {
      signal?.throwIfAborted();
      return { ...result, ok: false, error: 'preview_unavailable' };
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
}
