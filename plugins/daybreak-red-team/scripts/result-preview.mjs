import { assertLocalPath, checkLocalAccess, sealCreatedCopy, validWindowsArchivePath } from './local-file-access.mjs';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import tar from '../mcp/tar-stream.mjs';

import { runtimeFailureMessage } from './assessment-failure.mjs';
import { verifyResultGzip } from './result-gzip.mjs';

const BLOCK = 512;
const MAX_TAR_ENTRIES = 200_000;

function memberPath(name, directory) {
  if (!name || name.startsWith('/') || name.includes('\\') || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Unsafe result TAR path.');
  }
  const parts = name.split('/');
  if (parts.includes('..')) throw new Error('Unsafe result TAR path.');
  const normalized = parts.filter(part => part && part !== '.').join('/');
  if (!normalized && directory) return '.';
  if (!normalized || (process.platform === 'win32' && !validWindowsArchivePath(normalized))) {
    throw new Error('Unsafe result TAR path.');
  }
  return normalized;
}

// The bundled library owns TAR/PAX/GNU decoding. Validate the effective members
// before creating files; metadata names and ignored attributes are not paths or
// permissions to apply to the host filesystem.
export async function scanResultTar(input, byteLength, { outputDir, signal } = {}) {
  const entries = [];
  const names = new Set();
  const diagnostic = new Map();
  signal?.throwIfAborted();
  const parser = tar.extract();
  const parsing = pipeline(input, parser, { signal });
  void parsing.catch(() => {}); // Observed below, including early parser errors.
  try {
    for await (const stream of parser) {
      const header = stream.header;
      const directory = header.type === 'directory';
      if (!directory && header.type !== 'file') throw new Error('Unsupported result TAR entry.');
      if (header.linkname || Object.keys(header.pax ?? {}).some(key => key.startsWith('GNU.sparse') ||
          key === 'SCHILY.realsize' || (key === 'SCHILY.filetype' && header.pax[key] === 'sparse'))) {
        throw new Error('Unsupported result TAR entry.');
      }
      const name = memberPath(header.name, directory);
      const key = process.platform === 'win32' ? name.toLowerCase() : name;
      if (names.has(key)) throw new Error('Duplicate result TAR path.');
      if (entries.length >= MAX_TAR_ENTRIES) throw new Error('Result TAR exceeds the entry limit.');
      names.add(key);
      const { size, byteOffset: begin } = header;
      const paxSize = header.pax?.size;
      if (!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(begin) || begin < 0 ||
          begin > byteLength || size > byteLength - begin ||
          (paxSize && (!/^[0-9]+$/.test(paxSize) || Number(paxSize) !== size))) {
        throw new Error('Invalid result TAR size.');
      }
      if (directory && size !== 0) throw new Error('Invalid result TAR directory.');
      const maximum = name === 'red-runtime-diagnostic.json' ? 4096 :
        name === 'red-process-logs/stderr.log' ? 1024 * 1024 : 0;
      const capture = !directory && maximum && size <= maximum ? [] : undefined;
      let received = 0;
      let file;
      try {
        if (outputDir) {
          const path = join(outputDir, name);
          await mkdir(directory ? path : dirname(path), { recursive: true, mode: 0o700 });
          if (!directory) file = await open(path,
            constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        }
        for await (const chunk of stream) {
          signal?.throwIfAborted();
          received += chunk.length;
          if (received > size) throw new Error('Result TAR entry exceeds its declared size.');
          if (file) await file.writeFile(chunk);
          if (capture) capture.push(Buffer.from(chunk));
        }
      } finally { await file?.close(); }
      if (received !== size) throw new Error('Result TAR entry is incomplete.');
      if (capture) diagnostic.set(name, Buffer.concat(capture, size).toString('utf8'));
      entries.push({ name, directory, begin, end: begin + size });
    }
    await parsing;
    const present = new Set(entries.filter(entry => !entry.directory).map(entry => entry.name));
    // Segmented runs also require events.jsonl. The native reader verifies its
    // layout marker before reading the segments in journal/manifest.json.
    const previewAvailable = present.has('run.json') && present.has('events.jsonl');
    let failureMessage;
    if (!previewAvailable && diagnostic.has('red-runtime-diagnostic.json')) {
      try {
        failureMessage = runtimeFailureMessage(JSON.parse(diagnostic.get('red-runtime-diagnostic.json')),
          diagnostic.get('red-process-logs/stderr.log'));
      } catch {}
    }
    return { entries, previewAvailable, files: present.size, ...(failureMessage ? { failureMessage } : {}) };
  } catch (error) {
    parser.destroy();
    await parsing.catch(() => {});
    throw error;
  }
}

// Inventory the verified archive before writing any members. Recheck the receipt
// on the extraction pass as well, so changes between reads cannot be published.
export async function extractVerifiedResult(archivePath, { outputDir, sha256, sizeBytes, metadata, signal }) {
  if (!isAbsolute(archivePath ?? '') || (outputDir !== undefined && !isAbsolute(outputDir)) ||
      !/^[0-9a-f]{64}$/.test(sha256 ?? '') || !Number.isSafeInteger(sizeBytes) ||
      sizeBytes < (metadata ? 1 : BLOCK * 2) ||
      (metadata && (metadata.stored?.sha256 !== sha256 || metadata.stored.size_bytes !== sizeBytes))) {
    throw new Error('Invalid result receipt.');
  }
  if (outputDir) {
    assertLocalPath(outputDir);
    await checkLocalAccess(dirname(outputDir), { directory: true });
  }
  await checkLocalAccess(archivePath);
  const file = await open(archivePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || (process.platform !== 'win32' && (info.uid !== process.getuid?.() || (info.mode & 0o077))) ||
        info.size !== sizeBytes) throw new Error('Saved result differs from the receipt.');
    const scan = async destination => {
      const source = file.createReadStream({ autoClose: false, start: 0, end: sizeBytes });
      const consume = chunks => scanResultTar(chunks, metadata?.uncompressed.size_bytes ?? sizeBytes,
        { outputDir: destination, signal });
      if (metadata) return verifyResultGzip(source, metadata, consume, { signal });
      return pipeline(source, async function* (chunks) {
        const hash = createHash('sha256');
        let size = 0;
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > sizeBytes) throw new Error('Saved result differs from the receipt.');
          hash.update(chunk);
          yield chunk;
        }
        if (size !== sizeBytes || hash.digest('hex') !== sha256) throw new Error('Saved result differs from the receipt.');
      }, consume, { signal });
    };
    const { previewAvailable, failureMessage, files } = await scan();
    if (outputDir) {
      signal?.throwIfAborted();
      await mkdir(outputDir, { mode: 0o700 });
      try {
        await scan(outputDir);
        await sealCreatedCopy(outputDir, { tree: true });
      } catch (error) {
        await rm(outputDir, { recursive: true, force: true });
        throw error;
      }
    }
    return { runPath: outputDir, previewAvailable, files, ...(failureMessage ? { failureMessage } : {}) };
  } finally { await file.close(); }
}
