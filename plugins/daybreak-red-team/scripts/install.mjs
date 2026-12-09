#!/usr/bin/env node
// First installation only. Installed Codex Security Red owns subsequent updates.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, chmod, copyFile, link, lstat, mkdir, mkdtemp, open, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { getChatGPTAuth } from './codex-auth.mjs';
import { setupAppArmor } from './apparmor.mjs';
import { checkLocalAccess } from './local-file-access.mjs';

// Aardvark's `latest` reads the formal release manifest, not Red's staging
// candidates/main/latest.json. Candidate selection is a staging worker policy.
export const releaseEndpoint = 'https://chatgpt.com/backend-api/aardvark/external/lida/releases/latest';

export function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function commandOnPath(name) {
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    const path = resolve(directory, name);
    try { await access(path, constants.X_OK); return path; }
    catch (error) { if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) throw error; }
  }
}

// SSH uses the user's normal configuration, agent, and known-host handling.
// The remote shell receives no ChatGPT credentials or signed download URL.
export async function runSSH(host, script, { inputPath, spawnImpl = spawn } = {}) {
  const child = spawnImpl('ssh', ['--', host, `sh -c ${shellQuote(script)}`], {
    stdio: [inputPath ? 'pipe' : 'inherit', 'pipe', 'inherit'],
  });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  const closed = new Promise((resolveResult) => child.once('close', resolveResult));
  const completed = new Promise((resolveResult, reject) => {
    child.once('error', () => reject(new Error('Could not start SSH. Check that ssh is installed.')));
    child.once('close', (code) => code === 0 ? resolveResult() : reject(new Error(`SSH command failed (${code ?? 'signal'}). Check the host and preceding SSH diagnostics.`)));
  });
  try {
    if (inputPath) {
      await Promise.all([completed, pipeline(createReadStream(inputPath), child.stdin)]);
    } else {
      await completed;
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch (error) {
    // A local read failure must not leave an owned SSH process running after
    // the caller has abandoned and removed its download staging directory.
    child.stdin?.destroy();
    child.stdout?.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
    throw error;
  }
}

export async function runLocal(script, { spawnImpl = spawn } = {}) {
  const child = spawnImpl('sh', ['-c', script], { stdio: ['inherit', 'pipe', 'inherit'] });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  await new Promise((resolveResult, reject) => {
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolveResult() : reject(new Error(`Host setup command failed (${code ?? 'signal'}). See the preceding diagnostics.`)));
  });
  return Buffer.concat(chunks).toString('utf8');
}

export async function inspectInstallation({ host, destination, ssh = runSSH } = {}) {
  if (host) {
    const target = destination ? shellQuote(destination) : '"${HOME}/.local/bin/lida"';
    const output = await ssh(host, `set -eu
lida_destination=${target}
${destination ? '' : 'if command -v lida >/dev/null 2>&1; then lida_destination=$(command -v lida); fi'}
case "$lida_destination" in /*) ;; *) lida_destination="$PWD/$lida_destination" ;; esac
lida_exists=no
if [ -e "$lida_destination" ] || [ -L "$lida_destination" ]; then lida_exists=yes; fi
printf '%s\\000' "$(uname -s)" "$(uname -m)" "$lida_destination" "$lida_exists"
`);
    const [os, arch, path, installed, end] = output.split('\0');
    if (end !== '' || !path || !['yes', 'no'].includes(installed)) {
      throw new Error('Could not read the remote installation location from SSH.');
    }
    if (os !== 'Linux' || arch !== 'x86_64') throw new Error('The execution host must currently run Linux/amd64.');
    return { path, installed: installed === 'yes', platform: 'linux-amd64' };
  }
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error('Choose a Linux/amd64 execution host with --host SSH_HOST. Local installation currently requires Linux/amd64.');
  }
  const path = destination ? resolve(destination) : (await commandOnPath('lida')) ?? join(homedir(), '.local', 'bin', 'lida');
  return { path, installed: await exists(path), platform: 'linux-amd64' };
}

// Each timer belongs to one release attempt. wait() counts only the operation
// passed to it, so local file writes never consume the download's idle budget.
function timedRequest(milliseconds, setTimer) {
  const controller = new AbortController();
  let timer;
  let timedOut = false;
  return {
    signal: controller.signal,
    get timedOut() { return timedOut; },
    async wait(operation) {
      timer = setTimer(() => { timedOut = true; controller.abort(); }, milliseconds);
      try { return await operation(); }
      finally { clearTimeout(timer); }
    },
    close() { clearTimeout(timer); controller.abort(); },
  };
}

async function readMetadata(response, signal) {
  const reader = response.body.getReader();
  const chunks = [];
  let cancellation;
  // Some native fetch versions can lose their abort listener after headers.
  // Own the reader so the metadata deadline also closes a stalled body.
  const cancel = () => { cancellation = reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) cancel();
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } finally {
    signal.removeEventListener('abort', cancel);
    await cancellation;
    reader.releaseLock();
  }
}

export async function latestRelease(platform, { auth = getChatGPTAuth, fetchImpl = fetch, endpoint = releaseEndpoint, expectedEnvironment = 'production', setTimer = setTimeout } = {}) {
  const url = new URL(endpoint);
  if (platform !== undefined) url.searchParams.set('platform', platform);
  let release;
  const request = timedRequest(60_000, setTimer);
  try {
    release = await request.wait(async () => {
      for (const refreshToken of [false, true]) {
        const material = await auth({ expectedEnvironment, refreshToken, signal: request.signal });
        const headers = { Authorization: `Bearer ${material.token}` };
        if (material.accountId) headers['ChatGPT-Account-ID'] = material.accountId;
        let response;
        try { response = await fetchImpl(url, { headers, redirect: 'error', signal: request.signal }); }
        catch { throw new Error('Could not contact the Codex Security Red release service.'); }
        if (response.status === 401) {
          // Discard the rejected response before refreshing credentials, while
          // keeping both attempts within the same metadata deadline.
          try { await response.body?.cancel(); } catch {}
          continue;
        }
        if (response.status === 403) {
          if (response.headers.get('cf-mitigated') === 'challenge') {
            try { await response.body?.cancel(); } catch {}
            const ray = response.headers.get('cf-ray');
            throw new Error(`Cloudflare challenged the Codex Security Red release request (HTTP 403).${ray ? ` Cloudflare Ray ID: ${JSON.stringify(ray)}.` : ''} Contact support.`);
          }
          let denial;
          if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() === 'application/json') {
            try { denial = await readMetadata(response, request.signal); } catch {}
          } else {
            try { await response.body?.cancel(); } catch {}
          }
          if (denial?.error?.code === 'lida_downloads_not_enabled') {
            throw new Error('This ChatGPT account does not have access to Codex Security Red releases.');
          }
          throw new Error('The Codex Security Red release service returned HTTP 403 (Forbidden).');
        }
        if (!response.ok) throw new Error(`The Codex Security Red release service returned HTTP ${response.status}.`);
        try { return await readMetadata(response, request.signal); }
        catch { throw new Error('The Codex Security Red release service returned invalid metadata.'); }
      }
      throw new Error('Sign in to Codex with ChatGPT, then retry the installation.');
    });
  } catch (error) {
    if (request.timedOut) throw new Error('The Codex Security Red release service timed out. Retry the installation.');
    throw error;
  } finally {
    request.close();
  }
  if (!release || typeof release.version !== 'string' || !release.version ||
      typeof release.signedBlobUrl !== 'string' || typeof release.checksum !== 'string' ||
      !/^[a-fA-F0-9]{64}$/.test(release.checksum)) {
    throw new Error('The Codex Security Red release metadata is missing a version, download URL, or SHA-256 checksum.');
  }
  try {
    if (new URL(release.signedBlobUrl).protocol !== 'https:') throw new Error();
  } catch { throw new Error('The Codex Security Red release metadata has an invalid HTTPS download URL.'); }
  return release;
}

export async function downloadRelease(release, path, { fetchImpl = fetch, setTimer = setTimeout,
  openFile = open, maxBytes = Infinity, signal } = {}) {
  const request = timedRequest(5 * 60_000, setTimer);
  const activeSignal = signal ? AbortSignal.any([request.signal, signal]) : request.signal;
  let reader;
  let file;
  let cancelReader;
  let cancelled;
  try {
    let response;
    // Do not send the ChatGPT bearer or account header to the blob service.
    try {
      let url = release.signedBlobUrl;
      for (let redirects = 0; ; redirects++) {
        response = await request.wait(async () => {
          const result = await fetchImpl(url, { signal: activeSignal, redirect: 'manual' });
          if ([301, 302, 303, 307, 308].includes(result.status) && result.headers.has('location')) {
            await result.body?.cancel();
          }
          return result;
        });
        if (![301, 302, 303, 307, 308].includes(response.status) || !response.headers.has('location')) break;
        // Match Fetch's existing redirect ceiling while inspecting each target
        // before dispatch. A signed URL must never redirect onto plaintext HTTP.
        if (redirects === 20) throw new Error();
        const next = new URL(response.headers.get('location'), url);
        if (next.protocol !== 'https:') throw new Error();
        url = next.href;
      }
    }
    catch { throw new Error('Could not download the Codex Security Red release. Retry to obtain a fresh download URL.'); }
    if (!response.ok || !response.body) throw new Error(`Codex Security Red download failed (HTTP ${response.status}). Retry to obtain a fresh download URL.`);
    const hash = createHash('sha256');
    try {
      reader = response.body.getReader();
      // Own body cancellation as well as fetch's signal. Some Node versions
      // can lose fetch's abort listener after response headers are delivered.
      cancelReader = () => { cancelled ??= reader.cancel().catch(() => {}); };
      activeSignal.addEventListener('abort', cancelReader, { once: true });
      if (activeSignal.aborted) cancelReader();
      file = await openFile(path, 'wx', 0o600);
      let size = 0;
      for (;;) {
        const { done, value } = await request.wait(async () => {
          let chunk;
          do {
            activeSignal.throwIfAborted();
            chunk = await reader.read();
            activeSignal.throwIfAborted();
          } while (!chunk.done && !chunk.value.byteLength);
          return chunk;
        });
        if (done) break;
        if (value.byteLength) {
          size += value.byteLength;
          if (size > maxBytes) throw new Error('Download exceeds byte limit.');
          hash.update(value);
          // Await the complete write before requesting more bytes. Stream
          // prefetch could otherwise count disk backpressure as network idle.
          await file.writeFile(value);
        }
      }
    } catch {
      throw new Error('The Codex Security Red download could not be saved completely.');
    }
    activeSignal.throwIfAborted();
    if (hash.digest('hex') !== release.checksum.toLowerCase()) throw new Error('Codex Security Red checksum verification failed; nothing was installed.');
  } catch (error) {
    if (request.timedOut) throw new Error('The Codex Security Red download stalled. Retry to obtain a fresh download URL.');
    throw error;
  } finally {
    if (cancelReader) activeSignal.removeEventListener('abort', cancelReader);
    request.close();
    await cancelled;
    reader?.releaseLock();
    await file?.close();
  }
}

export async function installLocal(download, path) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const staging = await mkdtemp(join(directory, '.lida-install-'));
  try {
    // Relay packaging can stage a Unix binary on Windows. Verify inherited
    // access rather than treating chmod's Windows read-only bit as a DACL.
    if (process.platform === 'win32') await checkLocalAccess(staging, { directory: true });
    const staged = join(staging, 'lida');
    await copyFile(download, staged, constants.COPYFILE_EXCL);
    if (process.platform === 'win32') await checkLocalAccess(staged, { executable: true });
    else await chmod(staged, 0o755);
    // link is atomic and fails if another installer published the destination.
    // The temporary file shares the destination filesystem, even when /tmp does not.
    try { await link(staged, path); return true; }
    catch (error) { if (error.code === 'EEXIST') return false; throw error; }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function installRemote(host, download, path, checksum, { ssh = runSSH } = {}) {
  const output = await ssh(host, `set -eu
lida_destination=${shellQuote(path)}
lida_directory=$(dirname -- "$lida_destination")
mkdir -p -- "$lida_directory"
lida_staging=$(mktemp -d "$lida_directory/.lida-install.XXXXXX")
trap 'rm -rf -- "$lida_staging"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
cat > "$lida_staging/lida"
lida_checksum=$(sha256sum < "$lida_staging/lida")
lida_checksum="\${lida_checksum%% *}"
[ "$lida_checksum" = ${shellQuote(checksum.toLowerCase())} ]
chmod 755 "$lida_staging/lida"
if ln -T -- "$lida_staging/lida" "$lida_destination" 2>/dev/null; then
  printf 'installed\\n'
elif [ -e "$lida_destination" ] || [ -L "$lida_destination" ]; then
  printf 'existing\\n'
else
  printf 'Could not install Codex Security Red at the selected destination.\\n' >&2
  exit 1
fi
`, { inputPath: download });
  if (output === 'installed\n') return true;
  if (output === 'existing\n') return false;
  throw new Error('Could not confirm the remote Codex Security Red installation; inspect the selected path before retrying.');
}

export async function install(options = {}, dependencies = {}) {
  const { inspect = inspectInstallation, release = latestRelease, download = downloadRelease,
    local = installLocal, remote = installRemote } = dependencies;
  const installation = await inspect(options);
  if (installation.installed) return { ...installation, installed: false };
  const metadata = await release(installation.platform, options);
  const staging = await mkdtemp(join(tmpdir(), 'lida-download-'));
  try {
    const file = join(staging, 'lida');
    await download(metadata, file);
    const installed = options.host
      ? await remote(options.host, file, installation.path, metadata.checksum)
      : await local(file, installation.path);
    return { path: installation.path, installed, version: installed ? metadata.version : undefined };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

const help = `Usage: node install.mjs [--host SSH_HOST] [--destination PATH] [--codex PATH]

Install Codex Security Red only if it is missing, locally on Linux/amd64 or on an SSH host.
By default reuse lida on the execution host's PATH, or install ~/.local/bin/lida.
--destination is interpreted on the execution host (relative to its working directory).
--host accepts your ordinary SSH destination or ~/.ssh/config alias.
--codex selects the local Codex executable used for ChatGPT download authentication.

No Node runtime is required on the SSH host. The host still needs Codex and
Codex Security Red's Linux runtime prerequisites. Run the packaged preflight.sh, then Codex Security Red
login and doctor as described by the csr-run-campaign skill.
Existing executables are preserved. Use the installed 'lida update' for updates.
After installation or reuse, configure the exact-path AppArmor exception when
required, using existing sudo access. Custom policies are left unchanged. If
administrator access is unavailable, print the command to complete setup.
`;

export async function main(args = process.argv.slice(2), {
  installImpl = install, setup = setupAppArmor, log = console.log,
} = {}) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help' || args[i] === '-h') { process.stdout.write(help); return; }
    const key = { '--host': 'host', '--destination': 'destination', '--codex': 'codexPath' }[args[i]];
    if (!key || !args[i + 1]) throw new Error('Invalid installer arguments. Run with --help for usage.');
    options[key] = args[++i];
  }
  const result = await installImpl(options, {
    release: (platform) => latestRelease(platform, { auth: (authOptions) => getChatGPTAuth({ ...authOptions, codexPath: options.codexPath }) }),
  });
  log(result.installed ? `Installed Codex Security Red ${result.version}.` : 'Codex Security Red already exists; the bootstrap left it unchanged.');
  log(`Executable: ${result.path}`);
  if (options.host) log(`SSH host: ${options.host}`);
  await setup(result.path, {
    host: options.host, log,
    run: options.host ? (script) => runSSH(options.host, script) : runLocal,
  });
}

if (typeof LIDA_RED_MCP_MAIN === 'undefined' && process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
