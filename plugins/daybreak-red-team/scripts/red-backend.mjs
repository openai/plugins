// Addresses live in one backend adapter. Runtime and skill instructions never
// choose an endpoint; Production is the desktop default and Nightly can select staging.
export class BackendSelectionError extends Error {}

export function resolveBackendSelection(env = process.env) {
  const target = env.CODEX_NIGHTLY_BACKEND_TARGET;
  const base = env.CODEX_API_BASE_URL;
  if (target === 'ephemeral-staging') {
    throw new BackendSelectionError('Codex Security Red does not support Ephemeral Staging. Select shared Staging.');
  }
  if (target === 'shared-staging') {
    if (base !== 'https://chatgpt-staging.com/backend-api') {
      throw new BackendSelectionError('Codex Security Red backend does not match the selected shared Staging target.');
    }
    return Object.freeze({ environment: 'staging', enabled: true,
      chatgptOrigin: 'https://chatgpt-staging.com',
      redApiBaseUrl: 'https://chatgpt-staging.com/backend-api/codex-red',
      relayHostname: 'chatgpt-staging.com' });
  }
  if (target !== undefined && target !== 'production') {
    throw new BackendSelectionError('Codex Security Red does not support the selected backend target.');
  }
  if (base !== undefined && base !== 'https://chatgpt.com/backend-api') {
    throw new BackendSelectionError('Codex Security Red backend does not match the selected Production target.');
  }
  // Production desktop sessions leave the Nightly markers unset. Expose hosted
  // tools by default; each call still verifies the account's identity environment,
  // and server-side cohort, operator and emergency-stop controls remain authoritative.
  return Object.freeze({ environment: 'production',
    enabled: true,
    chatgptOrigin: 'https://chatgpt.com',
    redApiBaseUrl: 'https://chatgpt.com/backend-api/codex-red',
    relayHostname: 'chatgpt.com' });
}

// An opaque credential has no local issuer. Accept only a fixed Red origin.
export function hostedBase(transport, session) {
  if (session.kind !== 'apiKey') return transport.redApiBaseUrl;
  const expected = {
    production: 'https://chatgpt.com/backend-api/codex-red',
    staging: 'https://chatgpt-staging.com/backend-api/codex-red',
  }[transport.environment];
  if (!expected || transport.redApiBaseUrl !== expected || session.accountId) {
    throw new BackendSelectionError('Unsupported Platform project destination.');
  }
  return expected + '/project';
}
