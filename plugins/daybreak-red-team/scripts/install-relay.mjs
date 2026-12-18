#!/usr/bin/env node
// Install the customer relay without a Linux assessment runtime or AppArmor.
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, machine, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChatGPTAuth, getHostedAuth } from './codex-auth.mjs';
import { downloadRelease, installLocal, latestRelease } from './install.mjs';
import { resolveBackendSelection, hostedBase } from './red-backend.mjs';
import { executableDirectory, verifiedCache } from './executable-cache.mjs';
import { checkRelayDirectory } from './relay-file-access.mjs';

const maxBytes = 32 * 1024 * 1024;
// Only these errors are safe to show in the MCP result (no paths, credentials, or URLs).
export class RelaySelectionError extends Error {}

function assessmentRelay(relay, platform) {
  if (relay === undefined) {
    throw new RelaySelectionError('An explicit relay release URL and SHA-256 are required. Prepare the assessment relay session or explicitly choose a compatible relay.');
  }
  if (!relay || typeof relay !== 'object' || Array.isArray(relay) || !Object.hasOwn(relay, platform)) {
    throw new RelaySelectionError(`Red did not provide a relay for ${platform}. Select an advertised platform or explicitly choose a compatible relay.`);
  }
  const pin = relay[platform];
  if (typeof pin?.release_url !== 'string' || !pin.release_url.trim() ||
      typeof pin?.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pin.sha256)) {
    throw new RelaySelectionError('Red provided an invalid relay release URL or SHA-256.');
  }
  return pin;
}

export async function relayReleaseMetadata({ releaseUrl, codexPath } = {}, {
  selection = resolveBackendSelection, release = latestRelease, auth = getChatGPTAuth,
} = {}) {
  if (typeof releaseUrl !== 'string' || !releaseUrl.trim()) {
    throw new RelaySelectionError('An explicit relay release URL is required.');
  }
  const { chatgptOrigin, environment } = selection();
  let endpoint;
  try { endpoint = new URL(releaseUrl, chatgptOrigin); }
  catch { throw new RelaySelectionError('The relay release URL is invalid.'); }
  // The request carries ChatGPT credentials. Red owns the path and query.
  if (endpoint.origin !== chatgptOrigin || endpoint.username || endpoint.password || endpoint.hash) {
    throw new RelaySelectionError('The relay release URL must use the selected ChatGPT origin.');
  }
  return release(undefined, {
    endpoint: endpoint.href,
    expectedEnvironment: environment,
    auth: (authOptions) => auth({ ...authOptions, codexPath }),
  });
}

// An x64 Node process can run under emulation on ARM64 Windows. Match
// the native architecture that will run the PowerShell handoff.
function hostArchitecture() {
  if (process.platform === 'win32' &&
      (process.env.PROCESSOR_ARCHITEW6432?.toUpperCase() === 'ARM64' || /^(arm64|aarch64)$/i.test(machine()))) {
    return 'arm64';
  }
  return process.arch;
}

export function relayPlatform(os = process.platform, arch = hostArchitecture()) {
  if (os === 'darwin' && arch === 'arm64') return 'darwin-arm64';
  if (os === 'linux' && arch === 'x64') return 'linux-amd64';
  if (os === 'linux' && arch === 'arm64') return 'linux-arm64';
  if (os === 'win32' && arch === 'x64') return 'windows-amd64';
  if (os === 'win32' && arch === 'arm64') return 'windows-arm64';
  throw new Error('The customer relay supports macOS/arm64, Linux and Windows on amd64 or arm64.');
}

export async function installRelay(options = {}, {
  platform = relayPlatform, release = relayReleaseMetadata, download = downloadRelease,
  environment = process.env, home = homedir, acquire = getHostedAuth, fetchImpl = fetch,
} = {}) {
  const target = platform(); // Reject unsupported hosts before authentication.
  const pin = assessmentRelay(options.relay, target);
  const cache = options.cache ?? (environment.CODEX_HOME
    ? join(environment.CODEX_HOME, 'codex-security-red-relays')
    : join(home(), '.cache', 'lida', 'relay'));
  async function cacheEntry(checksum) {
    const canonical = await executableDirectory(join(cache, target, checksum), 'relay');
    const path = join(canonical, target.startsWith('windows-') ? 'lida-relay.exe' : 'lida-relay');
    return { canonical, path, cached: await verifiedCache(path, checksum, maxBytes, 'relay') };
  }
  const preferred = await cacheEntry(pin.sha256);
  if (preferred.cached) return { path: preferred.path, checksum: pin.sha256, installed: false };
  // Project sessions advertise immutable assessment-scoped downloads. Do not
  // give the standalone release service or a blob redirect a Platform key.
  const project = /^\/backend-api\/codex-red\/project\/assessments\/([A-Za-z0-9_-]{1,128})\/relay\/([a-z0-9-]+)$/.exec(pin.release_url);
  let projectFetch;
  let projectRelease;
  if (project) {
    if (project[2] !== target) throw new RelaySelectionError('Relay platform mismatch.');
    const backend = resolveBackendSelection(environment);
    const auth = await acquire({ codexPath: options.codexPath, signal: options.signal,
      expectedEnvironment: backend.environment });
    if (auth.kind !== 'apiKey') throw new RelaySelectionError('Sign in to Codex with a Platform project key.');
    const url = `${hostedBase(backend, auth)}/assessments/${project[1]}/relay/${target}`;
    projectRelease = { signedBlobUrl: url, checksum: pin.sha256, version: 'assessment' };
    projectFetch = (destination, init) => {
      if (destination !== url) throw new RelaySelectionError('Unexpected relay destination.');
      return fetchImpl(url, { ...init, redirect: 'error', headers: { Authorization: `Bearer ${auth.token}` } });
    };
  }
  const metadata = projectRelease ?? await release({ codexPath: options.codexPath, releaseUrl: pin.release_url }).catch(error => {
    if (error instanceof RelaySelectionError) throw error;
    throw new RelaySelectionError('Could not obtain the selected relay release. Check release access or explicitly choose a compatible relay.');
  });
  // The ChatGPT channel can advance after start. Its authenticated checksum
  // identifies the download and cache entry. Only the CLI supplies --sha256.
  const checksum = metadata.checksum.toLowerCase();
  if (options.sha256 !== undefined && checksum !== options.sha256) {
    throw new RelaySelectionError('The relay release does not match the requested --sha256.');
  }
  const { canonical, path, cached } = checksum === pin.sha256 ? preferred : await cacheEntry(checksum);
  if (cached) return { path, checksum, installed: false };
  const staging = await mkdtemp(join(process.platform === 'win32' ? canonical : tmpdir(), 'lida-relay-download-'));
  try {
    if (process.platform === 'win32') await checkRelayDirectory(staging);
    const source = join(staging, 'lida-relay');
    // The MCP call and private bundle have finite lifetimes. An active stream
    // must not survive them just because each individual read makes progress.
    const deadline = AbortSignal.timeout(10 * 60_000);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    await download(metadata, source, { maxBytes, signal, ...(projectFetch && { fetchImpl: projectFetch }) });
    const installed = await installLocal(source, path);
    await verifiedCache(path, checksum, maxBytes, 'relay');
    return { path, version: metadata.version, checksum, installed };
  } finally { await rm(staging, { recursive: true, force: true }); }
}

export async function main(args = process.argv.slice(2)) {
  const options = {};
  const names = new Map([['--codex', 'codexPath'], ['--release-url', 'releaseUrl'], ['--sha256', 'sha256']]);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help' || args[i] === '-h') {
      console.log('Usage: node install-relay.mjs --release-url URL --sha256 SHA256 [--codex PATH]\nInstall and verify an explicitly selected native customer relay; prints its executable path. For hosted assessments, use red_prepare_relay and red_bundle_relay.');
      return;
    }
    const name = names.get(args[i]);
    if (!name || !args[i + 1] || Object.hasOwn(options, name)) throw new Error('Invalid relay installer arguments.');
    options[name] = args[++i];
  }
  options.relay = { [relayPlatform()]: { release_url: options.releaseUrl, sha256: options.sha256 } };
  const result = await installRelay(options);
  console.log(result.path);
}

if (typeof LIDA_RED_MCP_MAIN === 'undefined' && process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
