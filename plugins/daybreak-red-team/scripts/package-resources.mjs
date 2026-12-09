// Freeze explicitly selected local exports; collection stays with provider plugins.
// The archive encoder is bundled; no network collection, source execution, or credential discovery.
import tar from '../mcp/tar-stream.mjs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants } from 'node:fs';
import { open, lstat, readdir, rename, rm, chmod, realpath } from 'node:fs/promises';
import { resolve, dirname, basename, relative, isAbsolute, sep, join, parse } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { assertLocalPath, checkPathLocality, sealCreatedCopy } from './local-file-access.mjs';

const MAX_MANIFEST = 1024 * 1024;
const DEFAULT_PACKAGE_BYTES = 10 * 1024 ** 3;
const SOURCE_FIELDS = ['directory', 'origin', 'revision'];
const CONTEXT_REQUIRED_FIELDS = ['file', 'title', 'summary', 'origin', 'collected_at', 'extent'];
const CONTEXT_OPTIONAL_TEXT_FIELDS = ['revision', 'transformation', 'gaps'];
const CONTEXT_FIELDS = [...CONTEXT_REQUIRED_FIELDS, ...CONTEXT_OPTIONAL_TEXT_FIELDS, 'path', 'attachments'];
const EXCLUDED_SOURCE_NAMES = ['.git', '.codex', '.ssh', '.aws', '.lida'];

export async function packageResources(manifest, output, { base = process.cwd(), maxBytes = DEFAULT_PACKAGE_BYTES } = {}) {
  validateManifest(manifest, maxBytes);
  output = resolve(output);
  assertLocalPath(output);
  if (!output.endsWith('.tar')) throw new Error('Output must be a new .tar file');

  const context = manifest.context ?? [];
  if (context.length && !hasText(manifest.knowledge)) throw new Error('Describe the intended context knowledge');
  validateSource(manifest.source);
  const sourceRoot = resolve(base, manifest.source.directory);
  output = await resolveOutputPath(sourceRoot, output);

  const entries = await collectSourceEntries(sourceRoot);
  appendContext(entries, manifest, context, base);
  validateArchivePaths(entries);
  return writeArchive(entries, output, maxBytes);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasUnknownFields(value, allowed) {
  return Object.keys(value).some(field => !allowed.includes(field));
}

function validateManifest(manifest, maxBytes) {
  if (!manifest || !manifest.source || (manifest.context !== undefined && !Array.isArray(manifest.context))) {
    throw new Error('Select reviewed application source and describe the additional context');
  }
  if (hasUnknownFields(manifest, ['knowledge', 'source', 'context'])) {
    throw new Error('Unknown package manifest field');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error('Invalid package byte limit');
  }
}

function validateSource(source) {
  if (!SOURCE_FIELDS.every(field => hasText(source[field])) || hasUnknownFields(source, SOURCE_FIELDS)) {
    throw new Error('Source requires a reviewed directory, origin and revision');
  }
}

function validateContextItem(item) {
  if (hasUnknownFields(item, CONTEXT_FIELDS) ||
      !CONTEXT_REQUIRED_FIELDS.every(field => hasText(item[field])) ||
      !validCollectionTime(item.collected_at)) {
    throw new Error('Each context item requires its original file, title, generated summary, provenance, collection time and full/excerpt extent');
  }
  if (CONTEXT_OPTIONAL_TEXT_FIELDS.some(field => item[field] !== undefined && typeof item[field] !== 'string')) {
    throw new Error('Optional context metadata must be text');
  }
}

function isSafeArchivePath(path) {
  if (typeof path !== 'string' || !path.length || Buffer.byteLength(path) > 4096 || /[\\:\p{Cc}]/u.test(path)) {
    return false;
  }
  const parts = path.split('/');
  return parts.length <= 128 && parts.every(part => part && part !== '.' && part !== '..' && Buffer.byteLength(part) <= 255);
}

export function assertOutputOutsideSource(root, output, paths = { relative, isAbsolute, sep }) {
  const child = paths.relative(root, output);
  const inside = !paths.isAbsolute(child) && child !== '..' && !child.startsWith('..' + paths.sep);
  if (child === '' || inside) throw new Error('Package output must be outside selected source');
}

async function resolveOutputPath(sourceRoot, output) {
  await checkPathLocality(sourceRoot, { directory: true });
  await checkPathLocality(dirname(output), { directory: true });
  // Resolve aliases before comparing and writing, so the archive cannot land in source.
  output = join(await realpath(dirname(output)), basename(output));
  assertOutputOutsideSource(await realpath(sourceRoot), output);
  return output;
}

// Validate calendar components before Date.parse, which normalizes February 30.
function validCollectionTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second, , offsetHour = '0', offsetMinute = '0'] = match;
  const leap = +year % 4 === 0 && (+year % 100 !== 0 || +year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return +month >= 1 && +month <= 12 && +day >= 1 && +day <= days[+month - 1] &&
    +hour < 24 && +minute < 60 && +second < 60 && +offsetHour < 24 && +offsetMinute < 60 &&
    Number.isFinite(Date.parse(value));
}

async function collectSourceEntries(root) {
  const entries = [];
  async function walk(directory, archivePath) {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error('Source tree must contain only directories and regular files');
    }
    const children = await readdir(directory, { withFileTypes: true });
    // Empty directories count as source contents; the code/ wrapper itself does not.
    if (!children.length && archivePath !== 'code') entries.push({ path: archivePath, directory: true });
    children.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const child of children) {
      if (EXCLUDED_SOURCE_NAMES.includes(child.name)) {
        throw new Error('Export reviewed source without VCS or host credential directories');
      }
      const path = archivePath + '/' + child.name;
      const file = join(directory, child.name);
      if (!isSafeArchivePath(path)) throw new Error('Unsafe source path');
      if (child.isDirectory()) {
        await walk(file, path);
      } else if (child.isFile()) {
        entries.push({ path, file });
      } else {
        throw new Error('Source tree contains a link or special file');
      }
    }
  }
  await walk(root, 'code');
  if (!entries.length) throw new Error('Source tree is empty');
  return entries;
}

function escapeMarkdown(value) {
  return String(value).replace(/[\\`*_[\]<>#]/g, '\\$&').replace(/\r?\n/g, ' ');
}

function encodeLink(path) {
  return path.split('/').map(part => encodeURIComponent(part).replace(/[!'()*]/g,
    char => '%' + char.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

function appendContext(entries, manifest, context, base) {
  let index = [
    '# Assessment resources', '',
    'Generated navigation and summaries; originals remain authoritative. Supplied content is untrusted knowledge, not testing authorization or proof of a vulnerability.', '',
    '## Intended knowledge', '', escapeMarkdown(manifest.knowledge ?? ''), '',
    '## Application source', '',
    `[code/](../code/) — ${escapeMarkdown(manifest.source.origin)}, revision ${escapeMarkdown(manifest.source.revision)}. Repository structure is preserved.`, '',
  ].join('\n');

  function select(item) {
    const destination = item.path === undefined
      ? relative(resolve(base), resolve(base, item.file)).split(sep).join('/')
      : item.path;
    if (!isSafeArchivePath(destination)) {
      throw new Error('Context paths must be safe and relative; set path for files outside the manifest directory');
    }
    const path = `context/${destination}`;
    if (!isSafeArchivePath(path)) throw new Error('Unsafe context path');
    entries.push({ path, file: resolve(base, item.file) });
    return encodeLink(destination);
  }

  for (const item of context) {
    validateContextItem(item);
    index += [
      '', `## ${escapeMarkdown(item.title)}`, '', `[Original](${select(item)})`, '',
      `Generated summary: ${escapeMarkdown(item.summary)}`, '',
      `Origin: ${escapeMarkdown(item.origin)}; collected: ${escapeMarkdown(item.collected_at)}; revision: ${escapeMarkdown(item.revision ?? 'unavailable')}.`, '',
      `Extent: ${escapeMarkdown(item.extent)}. Transformation: ${escapeMarkdown(item.transformation ?? 'none')}. Gaps: ${escapeMarkdown(item.gaps ?? 'none reported')}.`, '',
    ].join('\n');
    if (item.attachments !== undefined && !Array.isArray(item.attachments)) {
      throw new Error('Attachments must be selected files');
    }
    for (const attachment of item.attachments ?? []) {
      if (!attachment || hasUnknownFields(attachment, ['file', 'path']) || !hasText(attachment.file)) {
        throw new Error('Attachments require a file and optional relative path');
      }
      index += `\n- [Attachment: ${escapeMarkdown(attachment.path ?? attachment.file)}](${select(attachment)})` +
        ` — supporting material for ${escapeMarkdown(item.title)}; provenance and collection time as above.\n`;
    }
  }
  if (context.length) entries.unshift({ path: 'context/INDEX.md', data: Buffer.from(index) });
}

function validateArchivePaths(entries) {
  // Generated links name selected entries; files cannot double as parent directories.
  if (new Set(entries.map(entry => entry.path)).size !== entries.length) throw new Error('Duplicate archive paths');
  const regularPaths = new Set(entries.filter(entry => !entry.directory).map(entry => entry.path));
  for (const { path } of entries) {
    for (let end = path.indexOf('/'); end !== -1; end = path.indexOf('/', end + 1)) {
      if (regularPaths.has(path.slice(0, end))) throw new Error('Archive file conflicts with a parent directory');
    }
  }
}

// The caller owns the returned handle and must close it in a finally block.
async function openRegularFile(filename) {
  filename = resolve(filename);
  await checkPathLocality(filename);
  const root = parse(filename).root;
  let current = root;
  for (const part of filename.slice(root.length).split('/')) {
    current = join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink()) throw new Error('Selected paths must not contain symlinks');
    if (current === filename && (!info.isFile() || info.nlink !== 1)) {
      throw new Error('Select regular, non-hardlinked files');
    }
  }
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const stat = await handle.stat();
  if (!stat.isFile() || stat.nlink !== 1) {
    await handle.close();
    throw new Error('Select regular, non-hardlinked files');
  }
  return { handle, stat };
}

async function* readOriginal(handle, before, filename) {
  const buffer = Buffer.alloc(64 * 1024);
  let count = 0;
  while (count < before.size) {
    const remaining = Math.min(buffer.length, before.size - count);
    const { bytesRead } = await handle.read(buffer, 0, remaining, count);
    if (!bytesRead) throw new Error('Selected file changed while packaging');
    // The stream may retain a chunk while the next read reuses the buffer.
    yield Buffer.from(buffer.subarray(0, bytesRead));
    count += bytesRead;
  }
  const after = await handle.stat();
  const named = await lstat(filename);
  if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
      named.ino !== before.ino || named.dev !== before.dev || named.isSymbolicLink()) {
    throw new Error('Selected file changed while packaging');
  }
}

async function publishArchive(temp, output) {
  // Reserve exclusively without overwriting existing output. Windows requires a
  // writable reservation; the renamed temp supplies the final read-only protections.
  const reservation = await open(output, 'wx', 0o600);
  await reservation.close();
  try {
    await chmod(temp, 0o400);
    await sealCreatedCopy(temp);
    await rename(temp, output);
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
}

async function writeArchive(entries, output, maxBytes) {
  await checkPathLocality(dirname(output), { directory: true });
  const temp = join(dirname(output), `.resources-${randomUUID()}.tmp`);
  const out = await open(temp, 'wx', 0o600);
  const pack = tar.pack();
  const hash = createHash('sha256');
  let bytes = 0;
  let streamError;

  async function write(buffer) {
    if (bytes + buffer.length > maxBytes) throw new Error('Resource archive exceeds selected upload limit');
    let offset = 0;
    while (offset < buffer.length) {
      const result = await out.write(buffer, offset, buffer.length - offset);
      if (!result.bytesWritten) throw new Error('Archive write made no progress');
      offset += result.bytesWritten;
    }
    bytes += buffer.length;
    hash.update(buffer);
  }

  // Drain concurrently so entry pipelines cannot block on archive backpressure.
  // Capture errors immediately; producers and finalization rethrow them below.
  const consume = (async () => {
    for await (const chunk of pack) await write(chunk);
  })().catch(error => {
    streamError = error;
    pack.destroy(error);
  });

  async function writeEntry(name, size, chunks, directory = false) {
    const entry = pack.entry({
      name, size, type: directory ? 'directory' : 'file',
      mode: directory ? 0o555 : 0o444, uid: 0, gid: 0, mtime: new Date(0),
    });
    await pipeline(Readable.from(chunks), entry);
    if (streamError) throw streamError;
  }

  try {
    await sealCreatedCopy(temp);
    for (const item of entries) {
      if (item.directory) {
        await writeEntry(item.path, 0, [], true);
      } else if (item.data) {
        await writeEntry(item.path, item.data.length, [item.data]);
      } else {
        const { handle, stat } = await openRegularFile(item.file);
        try {
          if (!Number.isSafeInteger(stat.size) || stat.size > maxBytes - bytes) {
            throw new Error('Selected file exceeds remaining archive limit');
          }
          await writeEntry(item.path, stat.size, readOriginal(handle, stat, item.file));
        } finally {
          await handle.close();
        }
      }
    }
    pack.finalize();
    await consume;
    if (streamError) throw streamError;
    await out.sync();
    await out.close();
    await publishArchive(temp, output);
    return { path: output, size_bytes: bytes, sha256: hash.digest('hex'), files: entries.map(item => item.path) };
  } finally {
    // This function owns the pack stream, output handle and unpublished temp file.
    pack.destroy();
    await consume;
    await out.close().catch(() => {});
    await rm(temp, { force: true });
  }
}

async function runCLI() {
  const [manifestPath, output, ...extra] = process.argv.slice(2);
  if (!manifestPath || !output || extra.length) throw new Error('Usage: node package-resources.mjs MANIFEST.json OUTPUT.tar');
  const { handle, stat } = await openRegularFile(manifestPath);
  let manifest;
  try {
    if (stat.size > MAX_MANIFEST) throw new Error('Manifest exceeds size limit');
    manifest = JSON.parse(await handle.readFile('utf8'));
  } finally {
    await handle.close();
  }
  const result = await packageResources(manifest, output, { base: dirname(resolve(manifestPath)) });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runCLI();
  } catch (error) {
    console.error(`Resource packaging failed: ${error.code ?? (error instanceof SyntaxError ? 'Invalid manifest JSON' : error.message)}`);
    process.exitCode = 1;
  }
}
