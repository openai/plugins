import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const unavailable = () => new Error('Could not obtain ChatGPT authentication from Codex.');
class SignInRequiredError extends Error {
  constructor() { super('Sign in to Codex with ChatGPT, then retry the Codex Security Red installation.'); }
}
export class InactiveChatGPTSessionError extends SignInRequiredError {}

export class IdentityEnvironmentMismatchError extends Error {
  constructor() {
    super('The active Codex login does not match the selected backend environment.');
    this.name = 'IdentityEnvironmentMismatchError';
  }
}

const identityIssuers = new Map([
  ['https://auth.api.openai.org', 'staging'],
  ['https://auth.openai.com', 'production'],
]);

/**
 * Ask the installed Codex to use its active credential store. Credentials stay
 * in memory; this helper never reads auth.json or exposes subprocess output.
 */
export function getChatGPTAuth(options) {
  return readCodexAuth(options, false);
}

export function getHostedAuth(options) {
  return readCodexAuth(options, true);
}

// This binding protects local viewer state. Only Red can resolve an opaque
// credential to a project. Changing keys always requires a fresh online read.
export function viewerPrincipal(auth) {
  if (auth.kind === 'apiKey' && !auth.accountId && auth.token) {
    return ['@platform', createHash('sha256').update(auth.token).digest('hex')];
  }
  const claims = JSON.parse(Buffer.from(auth.token.split('.')[1], 'base64url').toString('utf8'));
  if (!auth.accountId || typeof claims?.sub !== 'string' || !claims.sub) throw unavailable();
  return [auth.accountId, claims.sub];
}

// Use the same credential-store executable for authentication and the viewer.
// Desktop supplies its runtime separately from source-checkout overrides.
export function codexExecutable(env = process.env) {
  return env.CODEX_APP_RUNTIME_CLI_PATH || env.CODEX_CLI_PATH || env.CODEX_BIN || 'codex';
}

async function readCodexAuth({
  codexPath = codexExecutable(),
  expectedEnvironment,
  refreshToken = false,
  signal,
  spawnImpl = spawn,
} = {}, hosted) {
  let directory;
  let child;
  let lines;
  let closed;
  const pending = new Map();
  let failure;
  const fail = () => {
    failure ??= unavailable();
    for (const request of pending.values()) request.reject(failure);
    pending.clear();
  };

  try {
    signal?.addEventListener('abort', fail, { once: true });
    if (signal?.aborted) fail();
    if (failure) throw failure;
    directory = await mkdtemp(join(tmpdir(), 'lida-codex-auth-'));
    if (failure) throw failure;
    child = spawnImpl(codexPath, ['app-server', '--listen', 'stdio://', '--disable', 'plugins'], {
      cwd: directory,
      env: process.env,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    closed = new Promise((resolve) => child.once('close', resolve));
    child.on('error', fail);
    child.on('close', fail);
    child.stdin.on('error', fail);
    child.stdout.on('error', fail);
    lines = createInterface({ input: child.stdout });
    lines.on('close', fail);
    lines.on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        fail();
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        fail();
        return;
      }
      // App-server notifications can accompany the requested responses.
      if (!Object.hasOwn(message, 'id')) return;
      const request = pending.get(message.id);
      if (!request || Object.hasOwn(message, 'error') || !Object.hasOwn(message, 'result')) {
        fail();
        return;
      }
      pending.delete(message.id);
      request.resolve(message.result);
    });

    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const request = (id, method, params) => new Promise((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      pending.set(id, { resolve, reject });
      try {
        send({ id, method, params });
      } catch {
        fail();
      }
    });

    const initialized = await request(1, 'initialize', {
      clientInfo: { name: 'lida-bootstrap', title: 'Codex Security Red installer', version: '0.1.0' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    });
    if (!initialized || typeof initialized !== 'object' || Array.isArray(initialized)) throw unavailable();
    send({ method: 'initialized' });
    const auth = await request(2, 'getAuthStatus', { includeToken: true, refreshToken });
    if (!auth || typeof auth !== 'object' || Array.isArray(auth)) throw unavailable();
    if (hosted && ['apikey', 'apiKey'].includes(auth.authMethod)) {
      if (typeof auth.authToken !== 'string' || !/^[A-Za-z0-9+/_=.-]{1,32768}$/.test(auth.authToken)) {
        throw new InactiveChatGPTSessionError();
      }
      // No account or issuer claims can be inferred from an opaque key.
      return { kind: 'apiKey', token: auth.authToken };
    }
    // Only an explicit sign-out or a known incompatible auth method establishes
    // that an already displayed ChatGPT assessment must be cleared.
    if ([null, 'apikey', 'apiKey', 'headers', 'agentIdentity', 'personalAccessToken', 'bedrockApiKey'].includes(auth.authMethod)) {
      throw new InactiveChatGPTSessionError();
    }
    if (!['chatgpt', 'chatgptAuthTokens'].includes(auth.authMethod) || typeof auth.authToken !== 'string' || !auth.authToken) {
      throw new SignInRequiredError();
    }

    const accountId = tokenAccountId(auth.authToken);
    const result = accountId ? { token: auth.authToken, accountId } : { token: auth.authToken };
    if (expectedEnvironment !== undefined) {
      const identityEnvironment = tokenIdentityEnvironment(auth.authToken);
      if (identityEnvironment !== expectedEnvironment) throw new IdentityEnvironmentMismatchError();
      result.identityEnvironment = identityEnvironment;
    }
    return result;
  } catch (error) {
    // Child errors may contain credentials, URLs, or protocol payloads. Only
    // our own fixed messages are returned to the caller.
    if (error instanceof SignInRequiredError || error instanceof IdentityEnvironmentMismatchError) throw error;
    throw unavailable();
  } finally {
    signal?.removeEventListener('abort', fail);
    lines?.close();
    if (child) {
      child.stdin?.destroy();
      child.stdout?.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    }
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

function tokenIdentityEnvironment(token) {
  // This unverified claim is only a local routing guard that prevents sending a
  // credential to the wrong environment. The selected service still performs
  // the credential's cryptographic authentication.
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return identityIssuers.get(payload?.iss);
  } catch {
    return undefined;
  }
}

function tokenAccountId(token) {
  // This is routing metadata from Codex's active token, not local signature
  // verification. The release service authenticates the bearer token.
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const claim = payload?.['https://api.openai.com/auth'];
    const accountId = claim?.chatgpt_account_id ?? claim?.account_id;
    return typeof accountId === 'string' && accountId ? accountId : undefined;
  } catch {
    return undefined;
  }
}
