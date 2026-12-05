const FIELD = '[REDACTED:credential-field]';
const credentialFields = new Set(['accesskeyid', 'awsaccesskeyid', 'secretaccesskey', 'awssecretaccesskey',
  'awssecret', 's3secret', 'sessiontoken', 'awssessiontoken', 'accesstoken', 'refreshtoken', 'idtoken',
  'clientsecret', 'authorization', 'proxyauthorization', 'xapikey', 'privatekey', 'secretkey', 'credentials',
  'cookie', 'setcookie']);

function strictUTF8Decoder() {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  return (chunk, stream = false) => {
    try { return decoder.decode(chunk, { stream }); }
    catch { throw new Error('Selected text is not valid UTF-8.'); }
  };
}

// Validate source bytes before exact byte redaction can remove an invalid sequence.
export async function* validateSupportUTF8(input) {
  const decode = strictUTF8Decoder();
  for await (const chunk of input) { decode(chunk, true); yield chunk; }
  decode();
}

function isCredentialField(key) {
  const separated = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2');
  const credential = separated.replace(/[_-](?:file|path)$/i, '');
  return credentialFields.has(credential.replace(/[_-]/g, '').toLowerCase()) ||
    /(?:^|[_-])(?:api[_-]?key|private[_-]?key|secret[_-]?key|secret|token|password|passwd|auth|bearer)$/i.test(credential);
}

const patterns = [
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED:aws-access-key-id]'],
  [/\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{12,}\b/g, '[REDACTED:openai-key]'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,255}\b/g, '[REDACTED:github-token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{82}\b/g, '[REDACTED:github-fine-grained]'],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED:gitlab-token]'],
  [/\b(https?|ssh|git):\/\/[^\s/@?#]+@/gi, '$1://[REDACTED:url-userinfo]@'],
  [/\bauthorization\s*:\s*(?:bearer|basic|token)\s+[A-Za-z0-9._\-+/=]+/gi, '[REDACTED:authorization-header]'],
  [/\bauthorization[-_](?:bearer|basic|token)[-_][A-Za-z0-9._\-+/=]+/gi, '[REDACTED:authorization-header]'],
  [/\bx-api-key\s*:\s*[A-Za-z0-9._\-+/=]+/gi, '[REDACTED:x-api-key-header]'],
  [/\beyJhdXRocyI6[A-Za-z0-9+/=]{10,}={0,2}/g, '[REDACTED:docker-config-b64]'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED:jwt]'],
];

function scrubPatterns(text) {
  let result = text.replace(/^(\s*(?:[<>]\s*)?(?:authorization|proxy-authorization|cookie|set-cookie)\s*:\s*)([^\r\n]+)/gim,
    (match, prefix, value) => value.trimStart().startsWith('[REDACTED:') ? match : prefix + '[REDACTED:authorization-header]');
  for (const [pattern, replacement] of patterns) result = result.replace(pattern, replacement);
  result = result.replace(/\b([A-Za-z_][A-Za-z0-9_-]*)(["']?\s*[=:]\s*)(["'])((?:\\.|(?!\3)[^\\\r\n])*)\3/g,
    (match, key, separator, quote) => isCredentialField(key) ? `${key}${separator}${quote}${FIELD}${quote}` : match);
  result = result.replace(/\b([A-Za-z_][A-Za-z0-9_-]*)(\s*[=:]\s*)([^\s,;&'"\[\]{}]+)/g,
    (match, key, separator) => isCredentialField(key) ? `${key}${separator}${FIELD}` : match);
  return result.replace(/\bdocker\s+buildx\s+build[^\r\n]*/g, command =>
    command.replace(/(--secret(?:\s+|=))(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s]+)/g,
      '$1[REDACTED:buildx-secret]'));
}

// Consume credential-named JSON values across pretty-printed lines, including containers.
// Only the current line is retained; quoted escapes and nested braces stay inside the value.
function scrubJsonFields(text, state) {
  const property = /("(?:\\.|[^"\\])*"[ \t]*:[ \t]*)/g;
  let result = '', cursor = 0;
  while (cursor < text.length) {
    if (!state.value) {
      property.lastIndex = cursor;
      const match = property.exec(text);
      if (!match) return result + text.slice(cursor);
      const quoteEnd = /^"(?:\\.|[^"\\])*"/.exec(match[0])[0].length;
      let key;
      try { key = JSON.parse(match[0].slice(0, quoteEnd)); } catch { key = ''; }
      result += text.slice(cursor, property.lastIndex);
      cursor = property.lastIndex;
      if (isCredentialField(key)) state.value = { kind: null, depth: 0, quoted: false, escape: false };
      continue;
    }
    const value = state.value;
    if (!value.kind) {
      while (cursor < text.length && /\s/.test(text[cursor])) result += text[cursor++];
      if (cursor === text.length) break;
      value.kind = text[cursor] === '"' ? 'string' : /[\[{]/.test(text[cursor]) ? 'container' : 'scalar';
      result += JSON.stringify(FIELD);
      if (value.kind === 'string') { value.quoted = true; cursor++; }
    }
    while (cursor < text.length && state.value) {
      const char = text[cursor];
      if (value.kind === 'scalar' && /[\s,}\]]/.test(char)) { state.value = null; break; }
      cursor++;
      if (char === '\r' || char === '\n') result += char;
      if (value.escape) { value.escape = false; continue; }
      if (value.quoted) {
        if (char === '\\') value.escape = true;
        else if (char === '"') {
          value.quoted = false;
          if (value.kind === 'string') state.value = null;
        }
      } else if (char === '"') value.quoted = true;
      else if (char === '{' || char === '[') value.depth++;
      else if ((char === '}' || char === ']') && --value.depth === 0) state.value = null;
    }
    if (value.kind === 'scalar') state.value = null;
  }
  return result;
}

function scrubPem(text, state) {
  let result = '', cursor = 0;
  while (cursor < text.length) {
    const match = (state.pem ? /-----END [A-Z ]*PRIVATE KEY-----/i : /-----BEGIN [A-Z ]*PRIVATE KEY-----/i).exec(text.slice(cursor));
    if (!match) return result + (state.pem ? text.slice(cursor).replace(/[^\r\n]/g, '') : text.slice(cursor));
    const before = text.slice(cursor, cursor + match.index);
    result += state.pem ? before.replace(/[^\r\n]/g, '') : before + '[REDACTED:private-key-block]';
    cursor += match.index + match[0].length;
    state.pem = !state.pem;
  }
  return result;
}

function scrubDecoded(value, redactExact) {
  if (typeof value === 'string') return scrubText(value, redactExact);
  if (Array.isArray(value)) return value.map(item => scrubDecoded(item, redactExact));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    redactExact ? redactExact(key) : key,
    isCredentialField(key) && item !== null && item !== '' ? FIELD : scrubDecoded(item, redactExact),
  ]));
  return value;
}

// Pretty JSON is streamed a line at a time; decode complete value literals even
// when their surrounding object or array is not contained in the same record.
function scrubJsonLiterals(text, redactExact) {
  return text.replace(/"(?:\\.|[^"\\])*"/g, literal => {
    let decoded;
    try { decoded = JSON.parse(literal); } catch { return literal; }
    const redacted = scrubText(decoded, redactExact);
    return redacted === decoded ? literal : JSON.stringify(redacted);
  });
}

/** Redact decoded JSON fields and explicit credential shapes; ordinary IDs and hashes remain. */
export function scrubText(text, redactExact) {
  if (!text) return text;
  if (/^\s*[[{"]/.test(text)) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { /* A plain log line can begin with JSON punctuation. */ }
    if (parsed !== undefined) {
      const redacted = JSON.stringify(scrubDecoded(parsed, redactExact));
      const result = redacted === JSON.stringify(parsed) ? text : redacted;
      return redactExact ? redactExact(result) : result;
    }
  }
  const state = { value: null, pem: false };
  const result = scrubPatterns(scrubPem(scrubJsonFields(scrubJsonLiterals(text, redactExact), state), state));
  return redactExact ? redactExact(result) : result;
}

/** Scrub complete UTF-8 log records, with PEM/pretty-JSON state carried between lines. */
export async function* scrubSupportText(input, { jsonl = false, redactExact } = {}) {
  const decode = strictUTF8Decoder();
  const state = { value: null, pem: false };
  let pending = '';
  function record(text) {
    const ending = /\r?\n$/.exec(text)?.[0] ?? '';
    const body = ending ? text.slice(0, -ending.length) : text;
    if (!state.pem && !state.value && (jsonl || /^\s*[[{"]/.test(body))) {
      let complete = false;
      try { JSON.parse(body); complete = true; } catch { /* Scrub partial or non-JSON log records as text. */ }
      if (complete) {
        const result = scrubText(body, redactExact) + ending;
        return redactExact ? redactExact(result) : result;
      }
    }
    const fields = state.pem ? body : scrubJsonFields(scrubJsonLiterals(body, redactExact), state);
    const redacted = scrubPatterns(scrubPem(fields, state)) + ending;
    if (jsonl && state.value?.kind === 'string') {
      // A raw newline cannot continue a JSON string. Resume the next log record,
      // while still suppressing PEM material in a truncated credential string.
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(body) && !/-----END [A-Z ]*PRIVATE KEY-----/i.test(body)) state.pem = true;
      state.value = null;
    }
    return redactExact ? redactExact(redacted) : redacted;
  }
  for await (const chunk of input) {
    pending += decode(chunk, true);
    let end;
    while ((end = pending.indexOf('\n')) !== -1) {
      yield Buffer.from(record(pending.slice(0, end + 1)));
      pending = pending.slice(end + 1);
    }
  }
  pending += decode();
  if (pending) yield Buffer.from(record(pending));
}
