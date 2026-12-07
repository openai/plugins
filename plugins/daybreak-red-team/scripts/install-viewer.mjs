import { chmod, link, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executableDirectory, verifiedCache } from './executable-cache.mjs';
import { downloadRelease } from './install.mjs';
import { privateTemp, sealCreatedCopy } from './local-file-access.mjs';

// Both scripts/ and the generated mcp/ chunks sit directly below the plugin root.
const pluginRoot = fileURLToPath(new URL('../', import.meta.url));

export async function resolveViewer({ signal, root = pluginRoot, target = `${process.platform}-${process.arch}`,
  cache = process.env.CODEX_HOME ? join(process.env.CODEX_HOME, 'codex-security-red-viewers')
    : join(homedir(), '.cache', 'lida', 'viewer'), fetchImpl = fetch } = {}) {
  signal?.throwIfAborted();
  const name = target.startsWith('win32-') ? 'lida-viewer.exe' : 'lida-viewer';
  let manifest;
  try { manifest = await readFile(join(root, 'viewer-assets.json'), 'utf8'); }
  catch (error) {
    // Self-contained managed and Nightly packages still ship the companions.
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

  const staging = await privateTemp(join(directory, '.download-'));
  try {
    const source = join(staging, name);
    await downloadRelease({ signedBlobUrl: url, checksum: sha256 }, source, { fetchImpl, signal, maxBytes: size });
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
