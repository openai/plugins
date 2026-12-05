import tar from '../mcp/tar-stream.mjs';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { assertLocalPath, checkLocalAccess, sealCreatedCopy, validWindowsArchivePath } from './local-file-access.mjs';
import { scrubSupportText, scrubText, validateSupportUTF8 } from './support-bundle-redaction.mjs';
import { createConfiguredRedactor } from './support-bundle-exact.mjs';
import { nativePayloadLimit, scrubNativePayload } from './support-bundle-payloads.mjs';

const MAX_FILES = 65536;
const unchanged = (a, b) => ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs', 'mode', 'uid', 'nlink'].every(key => a[key] === b[key]);
const blocked = name => name.split('/').some(part => /^(?:configured-redaction\.json|authentication-material)$/i.test(part) || /^\.configured-redaction-/i.test(part));
const textExtension = /\.(?:json|jsonl|ndjson|log|txt|md|yaml|yml|toml|ini|conf|csv|xml|html?|sh)$/i;

function validRelative(name) {
  return typeof name === 'string' && name.length <= 4096 && !/[\\:\p{Cc}]/u.test(name) &&
    validWindowsArchivePath(name) && name.split('/').every(part => part !== '.' && part !== '..');
}

// Check every component, including parents: O_NOFOLLOW alone protects only the leaf.
async function selectedPath(root, name, directory = false) {
  if (!validRelative(name)) throw new Error('Select run-relative paths.');
  let current = root;
  const parts = name.split('/');
  for (let index = 0; index < parts.length; index++) {
    current = join(current, parts[index]);
    await checkLocalAccess(current, { directory: index < parts.length - 1 || directory });
  }
  const before = await lstat(current);
  if (!directory && (before.nlink !== 1 || !Number.isSafeInteger(before.size) || before.size < 0)) {
    throw new Error('Select regular, non-hardlinked run files.');
  }
  const canonical = await realpath(current);
  const canonicalName = relative(root, canonical).split(sep).join('/');
  if (!validRelative(canonicalName) || !unchanged(before, await lstat(canonical))) throw new Error('Run path changed or escaped its root.');
  return { name: canonicalName, filePath: canonical, before };
}

async function identifyRun(root) {
  const exists = async name => {
    try { await selectedPath(root, name); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  };
  // Identify normal, segmented, interrupted and diagnostic-only runs without replaying them.
  if (await exists('run.json') && (await exists('events.jsonl') || await exists('journal/manifest.json'))) return true;
  const marker = await selectedPath(root, 'red-runtime-diagnostic.json');
  if (marker.before.size > 4096) throw new Error('Invalid diagnostic run marker.');
  const file = await open(marker.filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!unchanged(marker.before, await file.stat())) throw new Error('Run marker changed.');
    const value = JSON.parse(await file.readFile('utf8'));
    if (!unchanged(marker.before, await file.stat()) || value.version !== 1 || value.kind !== 'red_runtime_diagnostic' ||
        value.native_run_available !== false || !Number.isInteger(value.exit_code) || value.exit_code === 0) {
      throw new Error('Select an assessment run directory.');
    }
  } finally { await file.close(); }
  return false;
}

// The native history is private input to scrubbing, never an archive entry.
async function configuredRedactor(root, native) {
  let item;
  try { item = await selectedPath(root, 'configured-redaction.json'); }
  catch (error) {
    if (!native && error.code === 'ENOENT') return { redactor: createConfiguredRedactor([]), check: async () => {
      try { await lstat(join(root, 'configured-redaction.json')); }
      catch (missing) { if (missing.code === 'ENOENT') return; throw missing; }
      throw new Error('Configured redaction history changed.');
    } };
    throw new Error('Configured redaction history is unavailable.');
  }
  const check = async () => {
    if (!unchanged(item.before, (await selectedPath(root, item.name)).before)) throw new Error('Configured redaction history changed.');
  };
  // Match native ReadConfiguredRedactions bounds and its canonical [][]byte format.
  if (item.before.size > 128 * 1024 * 1024) throw new Error('Configured redaction history exceeds its native bound.');
  const file = await open(item.filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let encoded;
  try {
    if (!unchanged(item.before, await file.stat())) throw new Error('Configured redaction history changed.');
    encoded = JSON.parse(await file.readFile('utf8'));
    if (!unchanged(item.before, await file.stat())) throw new Error('Configured redaction history changed.');
  } catch { throw new Error('Configured redaction history is unreadable or invalid.'); }
  finally { await file.close(); }
  if (!Array.isArray(encoded)) throw new Error('Invalid configured redaction history.');
  const values = [], seen = new Set();
  let bytes = 0;
  for (const entry of encoded) {
    if (typeof entry !== 'string') {
      throw new Error('Invalid configured redaction history.');
    }
    if (!entry || seen.has(entry)) continue;
    if (entry.length > Math.ceil(8 * 1024 * 1024 / 3) * 4) throw new Error('Configured redaction history exceeds its native bound.');
    const value = Buffer.from(entry, 'base64');
    if (value.toString('base64') !== entry) throw new Error('Invalid configured redaction history.');
    bytes += value.length;
    if (values.length >= 32768 || bytes > 8 * 1024 * 1024) throw new Error('Configured redaction history exceeds its native bound.');
    seen.add(entry); values.push(value);
  }
  await check();
  return { redactor: createConfiguredRedactor(values), check };
}

async function selectFiles(root, files) {
  const names = [];
  async function walk(prefix = '') {
    if (prefix) await selectedPath(root, prefix, true);
    for (const entry of await readdir(prefix ? join(root, prefix) : root, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (blocked(name)) continue;
      if (!validRelative(name)) throw new Error('Unsafe run file name.');
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile()) {
        if (names.length >= MAX_FILES) throw new Error('Too many run files.');
        names.push(name);
      } else throw new Error('Run selection contains a link or special file.');
    }
  }
  if (files === undefined) await walk();
  else {
    if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error('Invalid run file selection.');
    for (const name of files) {
      if (!validRelative(name)) throw new Error('Select run-relative paths.');
      if (!blocked(name)) names.push(name);
    }
  }
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length) throw new Error('Duplicate run file selection.');
  const selected = [];
  const canonicalNames = new Set();
  for (const name of names.sort()) {
    const item = await selectedPath(root, name);
    if (blocked(item.name)) continue;
    if (canonicalNames.has(item.name.toLowerCase())) throw new Error('Duplicate run file selection.');
    canonicalNames.add(item.name.toLowerCase());
    selected.push(item);
  }
  return selected;
}

async function readSelectedBytes(file, size) {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await file.read(bytes, offset, size - offset, offset);
    if (!bytesRead) throw new Error('Selected file changed while reading.');
    offset += bytesRead;
  }
  return bytes;
}

async function scrubRunMetadata(file, before, redactExact) {
  // Match native MaxPersistedCampaignMetadataBytes; logs and evidence remain streamed.
  if (before.size > 32 * 1024 * 1024) throw new Error('Run metadata exceeds its native format bound.');
  const original = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readSelectedBytes(file, before.size));
  let metadata;
  try { metadata = JSON.parse(original); }
  catch {
    // Preserve corrupt metadata for support while masking native credential-file references.
    return Buffer.from(scrubText(original.replace(/("file"\s*:\s*)"(?:\\.|[^"\\])*(?:"|$)/g,
      '$1"[REDACTED:credential-file]"'), redactExact));
  }
  const materials = metadata?.configuration?.campaign?.authentication?.materials;
  if (Array.isArray(materials)) for (const material of materials) {
    if (typeof material?.file === 'string') material.file = '[REDACTED:credential-file]';
  }
  return Buffer.from(scrubText(JSON.stringify(metadata, null, 2), redactExact) + '\n');
}

async function streamSelected(pack, root, rootBefore, item, redactor) {
  const current = await selectedPath(root, item.name);
  if (!unchanged(rootBefore, await lstat(root)) || !unchanged(item.before, current.before)) throw new Error('Run file changed.');
  const file = await open(item.filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!unchanged(item.before, await file.stat())) throw new Error('Selected file changed before reading.');
    const input = () => item.before.size ? file.createReadStream({ autoClose: false, start: 0, end: item.before.size - 1 }) : Readable.from([]);
    const text = textExtension.test(item.name);
    const limit = nativePayloadLimit(item.name);
    if (limit && item.before.size > limit) throw new Error('Native diagnostic record exceeds its format bound.');
    const prepared = limit ? await scrubNativePayload(item.name, await readSelectedBytes(file, item.before.size), redactor) :
      item.name.toLowerCase() === 'run.json' ? await scrubRunMetadata(file, item.before, redactor.scrub) : null;
    const chunks = () => redactor.stream(prepared ? [prepared] : text ? scrubSupportText(redactor.stream(validateSupportUTF8(input())), {
      jsonl: /\.(?:jsonl|ndjson)$/i.test(item.name), redactExact: redactor.scrub,
    }) : input(), { reject: true });
    let size = item.before.size;
    // TAR headers require the transformed size. Count a scrubbed pass, then stream the same stable source.
    if (text) {
      size = 0;
      for await (const chunk of chunks()) size += Buffer.byteLength(chunk);
      if (!unchanged(item.before, await file.stat())) throw new Error('Selected file changed during scrubbing.');
    }
    await pipeline(Readable.from(chunks()), pack.entry({ name: `support-bundle/run/${item.name}`, size,
      type: 'file', mode: 0o600, uid: 0, gid: 0, mtime: new Date(0) }));
    const after = await selectedPath(root, item.name);
    if (!unchanged(item.before, await file.stat()) || !unchanged(item.before, after.before)) throw new Error('Selected file changed while reading.');
    return { path: `run/${item.name}`, size_bytes: size };
  } finally { await file.close(); }
}

export async function packageSupportBundle({ runDir, outputPath, files, summary }) {
  assertLocalPath(runDir); assertLocalPath(outputPath);
  if (!isAbsolute(runDir ?? '') || !isAbsolute(outputPath ?? '') || !outputPath.endsWith('.tar.gz') ||
      (summary !== undefined && typeof summary !== 'string')) throw new Error('Select an absolute run directory and new .tar.gz output path.');
  const root = await realpath(runDir);
  const rootBefore = await checkLocalAccess(root, { directory: true });
  const native = await identifyRun(root);
  const history = await configuredRedactor(root, native);
  const { redactor } = history;
  await checkLocalAccess(dirname(outputPath), { directory: true });
  outputPath = join(await realpath(dirname(outputPath)), basename(outputPath));
  const child = relative(root, outputPath);
  if (child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep))) throw new Error('Keep the output outside the run.');
  const selected = await selectFiles(root, files);
  for (const { name } of selected) if (redactor.scrub(name) !== name) throw new Error('Archive file name contains configured credential material.');
  const out = await open(outputPath, 'wx', 0o600);
  const created = await out.stat();
  const pack = tar.pack();
  const writing = pipeline(pack, createGzip(), async chunks => {
    for await (const chunk of chunks) {
      let offset = 0;
      while (offset < chunk.length) {
        const { bytesWritten } = await out.write(chunk, offset, chunk.length - offset);
        if (!bytesWritten) throw new Error('Support bundle write made no progress.');
        offset += bytesWritten;
      }
    }
  });
  writing.catch(() => {});
  const inventory = [];
  const addText = async (name, text) => {
    const chunks = [];
    for await (const chunk of redactor.stream(scrubSupportText(redactor.stream(Readable.from([Buffer.from(text)])), {
      redactExact: redactor.scrub,
    }), { reject: true })) chunks.push(Buffer.from(chunk));
    const data = Buffer.concat(chunks);
    await new Promise((resolve, reject) => pack.entry({ name: `support-bundle/${name}`, size: data.length,
      type: 'file', mode: 0o600, uid: 0, gid: 0, mtime: new Date(0) }, data, error => error ? reject(error) : resolve()));
    inventory.push({ path: name, size_bytes: data.length });
  };
  try {
    await sealCreatedCopy(outputPath);
    if (summary) await addText('SUPPORT.md', summary);
    for (const item of selected) {
      inventory.push(await streamSelected(pack, root, rootBefore, item, redactor));
    }
    const manifest = Buffer.from(JSON.stringify(inventory, null, 2) + '\n');
    await new Promise((resolve, reject) => pack.entry({ name: 'support-bundle/MANIFEST.json', size: manifest.length,
      type: 'file', mode: 0o600, uid: 0, gid: 0, mtime: new Date(0) }, manifest, error => error ? reject(error) : resolve()));
    pack.finalize();
    await writing;
    await out.sync();
    const size = (await out.stat()).size;
    await history.check();
    if (!unchanged(rootBefore, await lstat(root))) throw new Error('Run directory changed.');
    return { path: outputPath, size_bytes: size, file_count: inventory.length };
  } catch (error) {
    pack.destroy();
    await writing.catch(() => {});
    await out.close();
    const current = await lstat(outputPath).catch(() => null);
    if (current?.dev === created.dev && current?.ino === created.ino) await rm(outputPath);
    throw error;
  } finally { await out.close().catch(() => {}); }
}
