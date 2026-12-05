import { decodeHTML } from '../mcp/text-decode.mjs';

const MARKER = '[REDACTED:configured-credential]';
const MAX_PATTERNS = 32 * 1024 * 1024;
const fail = () => new Error('Configured credential redaction could not be verified.');
const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const token = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// Match native streamredact.SafeMarker: sentinel bytes cannot join surrounding
// text into a configured value, and the marker itself cannot contain one.
function safeMarker(patterns) {
  const candidates = [MARKER, '[REDACTED]', '<FILTERED>', '{MASKED}', '(REMOVED)', '~HIDDEN~', '^CENSORED^', '|PRIVATE|', '!SCRUBBED!'];
  for (let byte = 33; byte <= 126; byte++) candidates.push(String.fromCharCode(byte).repeat(3));
  for (const candidate of candidates) if (patterns.every(pattern => !candidate.includes(pattern) &&
      !pattern.includes(candidate[0]) && !pattern.includes(candidate.at(-1)))) return candidate;
  throw fail();
}

function escapeURL(bytes, path = false) {
  let result = '';
  for (const byte of bytes) {
    const char = String.fromCharCode(byte);
    result += /[0-9A-Za-z_.~-]/.test(char) || (path && '$&+:=@'.includes(char)) ? char :
      !path && byte === 32 ? '+' : '%' + byte.toString(16).toUpperCase().padStart(2, '0');
  }
  return result;
}

function representations(value) {
  const b64 = value.toString('base64'), url64 = b64.replaceAll('+', '-').replaceAll('/', '_');
  const variants = [value.toString('latin1'), escapeURL(value), escapeURL(value, true),
    b64, b64.replace(/=+$/, ''), url64, url64.replace(/=+$/, '')];
  const text = value.toString('utf8');
  if (Buffer.from(text).equals(value)) {
    const json = JSON.stringify(text).slice(1, -1).replace(/[\u2028\u2029]/g, char => '\\u' + char.charCodeAt(0).toString(16));
    const html = json.replace(/[<>&]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' };
    variants.push(Buffer.from(text.replace(/[&<>"']/g, char => entities[char])).toString('latin1'));
    for (const encoded of [json, html]) {
      const ascii = encoded.replace(/[\u0080-\uffff]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
      for (const candidate of [encoded, ascii, encoded.replaceAll('/', '\\/'), ascii.replaceAll('/', '\\/')]) {
        variants.push(Buffer.from(candidate).toString('latin1'));
      }
    }
  }
  return variants;
}

function decodeJSON(text) {
  return text.replace(/\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])/g, escape => {
    try { return JSON.parse('"' + escape + '"'); } catch { throw fail(); }
  });
}

export function createConfiguredRedactor(values) {
  try {
    if (!Array.isArray(values)) throw fail();
    const originals = new Set(), patterns = new Set();
    let bytes = 0, reserved = 0, expanded = 0;
    for (const value of values) {
      if (!Buffer.isBuffer(value)) throw fail();
      const raw = value.toString('latin1');
      if (!raw || originals.has(raw)) continue;
      originals.add(raw);
      bytes += value.length;
      reserved += 2 * (7 * value.length + 4 * (4 * Math.ceil(value.length / 3)));
      if (originals.size > 32768 || bytes > 8 * 1024 * 1024 || reserved > MAX_PATTERNS) throw fail();
      for (const candidate of representations(value)) {
        for (const variant of token.test(candidate) ? [candidate, candidate.toLowerCase()] : [candidate]) {
          if (!variant || patterns.has(variant)) continue;
          if (variant.length >= 32 * 1024) throw fail(); // Native streamredact pattern-length bound.
          expanded += variant.length;
          if (expanded > MAX_PATTERNS) throw fail();
          patterns.add(variant);
        }
      }
    }
    const ordered = [...patterns].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
    const matcher = ordered.length ? new RegExp(ordered.map(literal).join('|'), 'g') : null;
    const marker = ordered.length ? safeMarker(ordered) : MARKER;
    const maximum = ordered[0]?.length ?? 0;
    function contains(text) {
      matcher.lastIndex = 0;
      return matcher.test(Buffer.from(text).toString('latin1'));
    }
    function serializedUnsafe(text) {
      let remaining = 4 * Buffer.byteLength(text) + Math.min(12 * Buffer.byteLength(text), 64 * 1024);
      const seen = new Set();
      function inspect(value, depth) {
        if (depth > 16) throw fail();
        if (seen.has(value)) return false;
        const length = Buffer.byteLength(value);
        if (length > remaining) throw fail();
        remaining -= length;
        seen.add(value);
        if (contains(value)) return true;
        for (const decoded of [decodeHTML(value), decodeJSON(value)]) {
          if (decoded !== value && inspect(decoded, depth + 1)) return true;
        }
        return false;
      }
      return inspect(text, 0);
    }
    function scrub(text) {
      if (!matcher) return text;
      try {
        matcher.lastIndex = 0;
        const result = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          Buffer.from(Buffer.from(text).toString('latin1').replace(matcher, () => marker), 'latin1'));
        return serializedUnsafe(result) ? marker : result;
      } catch { throw fail(); }
    }
    async function* stream(input, { reject = false } = {}) {
      let carry = Buffer.alloc(0);
      function consume(bytes, safeEnd) {
        const raw = bytes.toString('latin1'), chunks = [];
        let cursor = 0, match;
        matcher.lastIndex = 0;
        while ((match = matcher.exec(raw)) && match.index < safeEnd) {
          if (reject) throw fail();
          chunks.push(bytes.subarray(cursor, match.index), Buffer.from(marker));
          cursor = match.index + match[0].length;
        }
        const used = Math.max(cursor, safeEnd);
        chunks.push(bytes.subarray(cursor, used));
        return { output: Buffer.concat(chunks), carry: bytes.subarray(used) };
      }
      try {
        for await (const chunk of input) {
          if (!matcher) { yield chunk; continue; }
          const bytes = Buffer.concat([carry, chunk]);
          const safeEnd = bytes.length - maximum + 1;
          if (safeEnd <= 0) { carry = bytes; continue; }
          const next = consume(bytes, safeEnd);
          if (next.output.length) yield next.output;
          carry = next.carry;
        }
        if (matcher && carry.length) yield consume(carry, carry.length).output;
      } catch { throw fail(); }
    }
    return { scrub, stream };
  } catch { throw fail(); }
}
