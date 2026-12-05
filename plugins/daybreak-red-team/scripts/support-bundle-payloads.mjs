import { scrubSupportText, scrubText } from './support-bundle-redaction.mjs';

const fail = () => new Error('Native payload redaction could not be verified.');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// Go encoding/json also folds the Unicode long-s/Kelvin ASCII aliases. Upper
// then lower case handles those conservatively for payload-associated metadata.
const aliases = (value, name) => Object.keys(value).filter(key => key.toUpperCase().toLowerCase() === name);

function format(name) {
  // Match the owning native formats, without interpreting unrelated base64 strings.
  if (/^evidence\/[^/]+\.json$/i.test(name)) return { file: 64 << 20, body: 16 << 20, kind: 'body' };
  if (/^submitted-requests\/[^/]+\.json$/i.test(name)) return { file: 512 << 10, body: 32 << 10, kind: 'body' };
  if (/(?:^|\/)recordings\/rec-[0-9a-f]{24}\.json$/i.test(name)) return { file: 2 << 20, body: 32 << 10, kind: 'capture' };
  return null;
}

/** Native JSON file bounds from evidence, commandrecord and terminalrecord. */
export function nativePayloadLimit(name) {
  return typeof name === 'string' ? format(name)?.file ?? 0 : 0;
}

async function collect(input, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.length;
    if (size > limit) throw fail();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function decodeBase64(encoded, limit) {
  // Go's base64 decoder ignores CR/LF. Reject every other noncanonical spelling,
  // including nonzero padding bits and Buffer.from's permissive junk handling.
  if (encoded.length > 4 * Math.ceil(limit / 3) + 2 * limit) throw fail();
  const normalized = encoded.replace(/[\r\n]/g, '');
  const padding = normalized.indexOf('=');
  if (normalized.length > 4 * Math.ceil(limit / 3) ||
      normalized.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(normalized) ||
      padding !== -1 && (padding < normalized.length - 2 || !/^={1,2}$/.test(normalized.slice(padding)))) throw fail();
  const bytes = Buffer.from(normalized, 'base64');
  if (bytes.length > limit || bytes.toString('base64') !== normalized) throw fail();
  return bytes;
}

async function scrubBytes(bytes, limit, redactor) {
  let text = !bytes.includes(0);
  if (text) {
    try { new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { text = false; }
  }
  if (!text) {
    // Binary payloads keep their bytes, or stop packaging on a known value.
    await collect(redactor.stream([bytes], { reject: true }), limit);
    return bytes;
  }
  // Only UTF-8 classification may choose the binary path. Scrubbing failures
  // must propagate rather than exposing the original text as binary fallback.
  const scrubbed = await collect(redactor.stream(scrubSupportText(redactor.stream([bytes]), {
    redactExact: redactor.scrub,
  }), { reject: true }), limit);
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(scrubbed);
  return scrubbed;
}

async function scrubField(value, key, limit, redactor, slots, path) {
  const encoded = value[key];
  if (encoded === null || encoded === '') return false;
  if (typeof encoded !== 'string') throw fail();
  const original = decodeBase64(encoded, limit);
  const scrubbed = await scrubBytes(original, limit, redactor);
  // Outer text heuristics must not interpret the opaque encoded representation
  // as a provider key. Only this native field's decoded bytes are scrubbed.
  slots.push({ path, encoded: scrubbed.toString('base64') });
  value[key] = null;
  return !scrubbed.equals(original);
}

function removeAliases(value, names) {
  for (const name of names) for (const key of aliases(value, name)) delete value[key];
}

function restorePayloads(value, slots) {
  for (const { path, encoded } of slots) {
    let parent = value;
    for (const key of path.slice(0, -1)) {
      if (!object(parent) || !Object.hasOwn(parent, key)) throw fail();
      parent = parent[key];
    }
    const key = path.at(-1);
    if (!object(parent) || !Object.hasOwn(parent, key) || parent[key] !== null) throw fail();
    parent[key] = encoded;
  }
}

/** Scrub only native byte payload fields before the outer JSON text pass. */
export async function scrubNativePayload(name, bytes, redactor) {
  try {
    const native = format(name);
    if (!native || !Buffer.isBuffer(bytes) || bytes.length > native.file) throw fail();
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
    if (!object(value)) throw fail();
    const slots = [];
    if (native.kind === 'body') {
      let changed = false;
      for (const key of aliases(value, 'body')) changed = await scrubField(value, key, native.body, redactor, slots, [key]) || changed;
      if (changed) removeAliases(value, ['body_sha256', 'artifact_sha256', 'body_bytes']);
    } else {
      let changed = false;
      for (const key of aliases(value, 'capture')) {
        const capture = value[key];
        if (capture === null) continue;
        if (!object(capture)) throw fail();
        let captureChanged = false;
        for (const data of aliases(capture, 'data')) captureChanged = await scrubField(capture, data, native.body, redactor, slots, [key, data]) || captureChanged;
        if (captureChanged) removeAliases(capture, ['frames']);
        changed ||= captureChanged;
      }
      if (changed) for (const key of aliases(value, 'result')) {
        if (value[key] === null) continue;
        if (!object(value[key])) throw fail();
        removeAliases(value[key], ['recording']);
      }
    }
    const scrubbed = JSON.parse(scrubText(JSON.stringify(value), redactor.scrub));
    if (!object(scrubbed)) throw fail();
    restorePayloads(scrubbed, slots);
    const result = Buffer.from(JSON.stringify(scrubbed, null, 2) + '\n');
    if (result.length > native.file) throw fail();
    return result;
  } catch { throw fail(); }
}
