import { chmod, link, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executableDirectory, verifiedCache } from './executable-cache.mjs';
import { getChatGPTAuth } from './codex-auth.mjs';
import { downloadRelease, latestRelease } from './install.mjs';
import { resolveBackendSelection } from './red-backend.mjs';
import { privateTemp, sealCreatedCopy } from './local-file-access.mjs';

// Both scripts/ and the generated mcp/ chunks sit directly below the plugin root.
const pluginRoot = fileURLToPath(new URL('../', import.meta.url));

const privateBase = 'https://oaisidekickuploads.blob.core.windows.net/lida/candidates/main/viewers';

async function nightlyRelease(target, pin, { signal, auth, fetchImpl }) {
  // Credentials go only to the selected Codex backend. Never take the
  // authenticated endpoint from plugin metadata or pass its headers to Azure.
  const { chatgptOrigin, environment } = resolveBackendSelection();
  const endpoint = new URL('/backend-api/aardvark/external/lida/releases/viewer/candidate', chatgptOrigin);
  endpoint.searchParams.set('sha256', pin.sha256);
  const withSignal = options => signal ? { ...options, signal: AbortSignal.any([options.signal, signal]) } : options;
  const release = await latestRelease(target, {
    endpoint, expectedEnvironment: environment,
    auth: options => auth(withSignal(options)),
    fetchImpl: (url, options) => fetchImpl(url, withSignal(options)),
  });
  const blob = new URL(release.signedBlobUrl);
  blob.search = '';
  if (blob.href !== pin.url || release.checksum.toLowerCase() !== pin.sha256) {
    throw new Error('The Nightly download does not match the installed viewer version.');
  }
  return release;
}

export async function resolveViewer({ signal, root = pluginRoot, target = `${process.platform}-${process.arch}`,
  cache = process.env.CODEX_HOME ? join(process.env.CODEX_HOME, 'codex-security-red-viewers')
    : join(homedir(), '.cache', 'lida', 'viewer'), fetchImpl = fetch, auth = getChatGPTAuth } = {}) {
  signal?.throwIfAborted();
  const name = target.startsWith('win32-') ? 'lida-viewer.exe' : 'lida-viewer';
  let manifest;
  try { manifest = await readFile(join(root, 'viewer-assets.json'), 'utf8'); }
  catch (error) {
    // Unpackaged development checkouts can use locally built companions.
    if (error.code === 'ENOENT') return join(root, 'bin', target, name);
    throw error;
  }
  const pin = JSON.parse(manifest)[target];
  if (!pin) throw new Error(`No Daybreak Red Team viewer is available for ${target}.`);
  const { url, sha256, size } = pin;
  if (typeof url !== 'string' || !URL.canParse(url) || new URL(url).protocol !== 'https:' ||
      typeof sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('Invalid Daybreak Red Team viewer release metadata.');
  }
  const directory = await executableDirectory(join(cache, target, sha256), 'viewer');
  const binary = join(directory, name);
  const verified = () => verifiedCache(binary, sha256, size, 'viewer');
  if (await verified()) return binary;

  const release = url === `${privateBase}/${target}/${sha256}/${name}`
    ? await nightlyRelease(target, pin, { signal, auth, fetchImpl })
    : { signedBlobUrl: url, checksum: sha256 };
  signal?.throwIfAborted();
  const staging = await privateTemp(join(directory, '.download-'));
  try {
    const source = join(staging, name);
    await downloadRelease(release, source, { fetchImpl, signal, maxBytes: size });
    // The download was exclusively created in a private directory on the same
    // volume. Give it its final permissions before publishing it atomically.
    if (process.platform === 'win32') await sealCreatedCopy(source);
    else await chmod(source, 0o755);
    signal?.throwIfAborted();
    try { await link(source, binary); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!await verified()) throw new Error('The cached Daybreak Red Team viewer disappeared during installation.');
    }
    return binary;
  } finally { await rm(staging, { recursive: true, force: true }); }
}
