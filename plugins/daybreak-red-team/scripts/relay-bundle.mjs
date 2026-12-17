import { assertLocalPath, checkLocalAccess } from './local-file-access.mjs';
import { checkRelayDirectory, writeRelayFile } from './relay-file-access.mjs';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rm, rmdir } from 'node:fs/promises';
import { isIP } from 'node:net';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { installRelay, relayPlatform, RelaySelectionError } from './install-relay.mjs';
import { validateSession } from './relay-session.mjs';
import { powershellQuote, relayArchive, relayLaunchCommand, windowsRelayCommands } from './relay-archive.mjs';
import { windowsRelayLauncher } from './relay-windows.mjs';

const sha = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const quote = value => `'${value.replaceAll("'", "'\\''")}'`;

// Only fixed, capability-free messages from this class may reach MCP callers.
export class RelayBundleError extends Error {}

async function checkExistingBundleDirectory(path) {
  try { await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  try { await checkRelayDirectory(path); }
  catch {
    throw new RelayBundleError('The relay bundle destination must be an owner-private directory, not a file or symlink. Choose a new destination or correct its permissions.');
  }
  if ((await readdir(path)).length !== 0) {
    throw new RelayBundleError('The relay bundle destination is not empty. Choose a new or empty owner-private directory; existing files were not changed.');
  }
  return true;
}

function relayPlatformPreflight(platform) {
  const common = `relay_os=$(uname -s)
relay_arch=$(uname -m)`;
  if (platform === 'linux-amd64') return `${common}
if [ "$relay_os" != Linux ]; then
  echo "lida-relay: this bundle requires native Linux/amd64; detected $relay_os/$relay_arch" >&2
  exit 78
fi
case "$relay_arch" in
  x86_64|amd64) ;;
  *)
    echo "lida-relay: this bundle requires native Linux/amd64; detected $relay_os/$relay_arch" >&2
    exit 78
    ;;
esac
if [ -r /proc/cpuinfo ] && grep -Eiq '^(CPU architecture|CPU implementer)[[:space:]]*:|^Features[[:space:]]*:.*[[:space:]]asimd([[:space:]]|$)' /proc/cpuinfo; then
  echo "lida-relay: refusing Linux/amd64 CPU translation on an ARM host; create a Linux/arm64 relay bundle" >&2
  exit 78
fi`;
  if (platform === 'linux-arm64') return `${common}
if [ "$relay_os" != Linux ]; then
  echo "lida-relay: this bundle requires native Linux/arm64; detected $relay_os/$relay_arch" >&2
  exit 78
fi
case "$relay_arch" in
  aarch64|arm64) ;;
  *)
    echo "lida-relay: this bundle requires native Linux/arm64; detected $relay_os/$relay_arch" >&2
    exit 78
    ;;
esac`;
  return `${common}
if [ "$relay_os" != Darwin ] || [ "$relay_arch" != arm64 ]; then
  echo "lida-relay: this bundle requires native Darwin/arm64; detected $relay_os/$relay_arch" >&2
  exit 78
fi`;
}

async function boundedBytes(path, maxBytes, { executable = false } = {}) {
  if (!isAbsolute(path ?? '')) throw new Error('Select an absolute private input path.');
  assertLocalPath(path);
  let checked;
  if (process.platform === 'win32') {
    await checkRelayDirectory(dirname(path));
    await checkLocalAccess(path, { executable });
    checked = await lstat(path, { bigint: true });
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat({ bigint: process.platform === 'win32' });
    if (!info.isFile() || info.size < 1 || info.size > maxBytes ||
        (checked && (info.dev !== checked.dev || info.ino !== checked.ino)) ||
        (process.platform !== 'win32' && (info.uid !== process.getuid?.() ||
        (executable ? ((info.mode & 0o022) || !(info.mode & 0o100)) : (info.mode & 0o077))))) {
      throw new Error('Expected a bounded owner-controlled regular file.');
    }
    const bytes = await file.readFile();
    if (bytes.length !== Number(info.size)) throw new Error('Input changed while preparing the handoff.');
    return bytes;
  } finally { await file.close(); }
}

/** Bundle a pinned relay and one short-lived capability for an approved host. */
function publishedRelay(platform, relay) {
  return installRelay({ relay }, { platform: () => platform });
}

// Only loopback uses --target; remote origins come from authenticated CSR.
function explicitRelayTarget(value, targetProxy) {
  if (typeof value !== 'string' || !value) throw new Error('Provide an approved target URL.');
  let url;
  try { url = new URL(value); }
  catch { throw new Error('Approved target URL is invalid.'); }
  if (!['http:', 'https:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Provide an approved HTTP(S) target URL without credentials, query, or fragment.');
  }
  if (targetProxy && (!url.hostname.includes('.') || url.hostname.startsWith('[') || isIP(url.hostname))) {
    throw new RelayBundleError('Target proxy mode requires one remote DNS target.');
  }
  if (!['127.0.0.1', '[::1]'].includes(url.hostname)) return undefined;
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return `${url.hostname}:${port}`;
}

function targetArguments(cidrs, loopbackTarget) {
  if (cidrs === undefined) return loopbackTarget === undefined ? [] : [['--target', loopbackTarget]];
  if (loopbackTarget !== undefined) {
    throw new RelayBundleError('Target CIDRs apply only to remote relay targets.');
  }
  if (!Array.isArray(cidrs) || cidrs.length === 0 || cidrs.length > 64) {
    throw new RelayBundleError('Provide between 1 and 64 approved target CIDRs.');
  }
  return cidrs.map(cidr => {
    const match = typeof cidr === 'string' && /^([0-9a-f:.]+)\/(0|[1-9][0-9]{0,2})$/i.exec(cidr);
    if (match) {
      const [, address, prefix] = match;
      const family = isIP(address);
      if ((family === 4 && Number(prefix) <= 32) ||
          (family === 6 && Number(prefix) <= 128 &&
          !new URL(`http://[${address}]`).hostname.startsWith('[::ffff:'))) {
        return ['--target-cidr', cidr];
      }
    }
    throw new RelayBundleError('Target CIDRs must be valid IPv4 or IPv6 prefixes without mapped IPv4.');
  });
}

// Only the operator on the relay host selects the proxy and CA. Neither
// belongs in the bundle, the tool call, or the assessment session.
const proxyOptions = `proxy_usage() {
  echo 'Usage: launch.sh (--prompt-target-proxy | --target-proxy URL [--target-proxy-ca /path/to/ca.pem]) [absolute-private-connector-config]' >&2
  exit 64
}
proxy_ca=
if [ "\${1:-}" = --prompt-target-proxy ]; then
  shift
  # A signal can bypass the EXIT trap in dash. Exit through it while reading.
  trap 'exit 130' INT
  trap 'exit 129' HUP
  trap 'exit 143' TERM
  # SSH can forward CRLF from Windows. Preserve all other input verbatim.
  cr=$(printf '\\r')
  printf 'HTTP(S) proxy URL with a literal loopback IP and port: ' >&2
  IFS= read -r proxy_url || proxy_usage
  proxy_url=\${proxy_url%"$cr"}
  case "$proxy_url" in
    https://*)
      printf 'Absolute proxy listener CA path (blank for system trust): ' >&2
      IFS= read -r proxy_ca || proxy_usage
      proxy_ca=\${proxy_ca%"$cr"} ;;
  esac
  trap - INT HUP TERM
else
  [ "$#" -ge 2 ] && [ "$1" = --target-proxy ] || proxy_usage
  proxy_url=$2
  shift 2
  if [ "\${1:-}" = --target-proxy-ca ]; then
    [ "$#" -ge 2 ] && [ -n "$2" ] || proxy_usage
    proxy_ca=$2
    shift 2
  fi
fi
case "$proxy_ca" in ''|/*) ;; *) proxy_usage ;; esac
capabilities=$(./lida-relay capabilities)
require_capability() {
  printf '%s\\n' "$capabilities" | grep -Fxq "$1" || {
    echo "Pinned relay missing required capability: $1" >&2
    exit 78
  }
}
require_capability target-proxy-v1
case "$proxy_url" in
  https://*) require_capability target-proxy-tls-v1 ;;
  http://*) [ -z "$proxy_ca" ] || proxy_usage ;;
  *) proxy_usage ;;
esac
[ "$#" -le 1 ] || proxy_usage`;

export async function prepareRelayBundle({ assessmentId, targetUrl, sessionPath, targetProxy = false,
  bundleDir, campaignSha256, bundlePlatform, remoteHost, remotePlatform, relayBinaryPath, targetCIDRs },
  { install = publishedRelay, confirmRelayOverride, now = Date.now, platform = relayPlatform } = {}) {
  const remote = remoteHost !== undefined;
  const supportedPlatform = value => ['linux-amd64', 'linux-arm64', 'darwin-arm64'].includes(value);
  if (remote && (typeof remoteHost !== 'string' ||
      !/^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(remoteHost))) {
    throw new Error('Provide a safe SSH remote host or configured alias.');
  }
  if (remote && !supportedPlatform(remotePlatform)) {
    throw new Error('Select a supported remote platform: linux-amd64, linux-arm64, or darwin-arm64.');
  }
  if (remote && bundlePlatform !== undefined) throw new Error('Select either a portable bundle or an SSH destination.');
  if (!remote && remotePlatform !== undefined) throw new Error('Remote platform requires a remote host.');
  if (bundlePlatform !== undefined && !supportedPlatform(bundlePlatform)) {
    throw new Error('Select a supported bundle platform: linux-amd64, linux-arm64, or darwin-arm64.');
  }
  const portable = !remote && bundlePlatform !== undefined;
  const selectedPlatform = remote ? remotePlatform : (bundlePlatform ?? platform());
  if (typeof assessmentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(assessmentId) ||
      !sha(campaignSha256) || !isAbsolute(bundleDir ?? '') ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(basename(bundleDir))) {
    throw new Error('Provide an assessment binding and new or empty bundle directory.');
  }
  const target = explicitRelayTarget(targetUrl, targetProxy);
  const scope = targetArguments(targetCIDRs, target);
  for (const path of [bundleDir, sessionPath]) assertLocalPath(path);
  await checkRelayDirectory(dirname(bundleDir));
  // The private envelope includes release metadata. validateSession still bounds the capability at 4 KiB.
  const sessionBytes = await boundedBytes(sessionPath, 32768);
  const { assessmentId: sessionAssessmentId, listenerUrl,
    campaignSha256: sessionCampaignSha256, session, relay: releases } = validateSession(sessionBytes);
  if (sessionAssessmentId !== assessmentId || sessionCampaignSha256 !== campaignSha256) {
    throw new Error('Relay session does not match the selected assessment and campaign.');
  }
  await checkExistingBundleDirectory(bundleDir);
  const published = relayBinaryPath === undefined ? await install(selectedPlatform, releases) : undefined;
  const relay = await boundedBytes(relayBinaryPath ?? published.path, 32 * 1024 * 1024, { executable: true });
  const relaySha256 = createHash('sha256').update(relay).digest('hex');
  if (published) {
    if (published.checksum !== relaySha256) throw new Error('Published relay digest differs.');
  } else {
    // Keep these bytes across the host prompt; the file at this path may change while the user decides.
    const approved = await confirmRelayOverride?.({ path: relayBinaryPath, sha256: relaySha256 });
    if (approved !== true) throw new RelaySelectionError('Relay override was not approved. No bundle was created.');
  }
  if (Date.parse(session.expires_at) <= now()) {
    throw new Error('Relay session expired while preparing the bundle; request a new session.');
  }
  const windows = selectedPlatform.startsWith('windows-');
  const launch = windows ? windowsRelayLauncher(selectedPlatform, relaySha256, listenerUrl, scope, targetProxy) : `#!/bin/sh
set -eu
umask 077
cd -P "$(dirname "$0")"
if [ ! -f session.json ] || [ -L session.json ]; then
  echo 'Missing or invalid relay session. Check the previous stop reason and assessment status. If a relay is still needed, prepare a fresh session and bundle.' >&2
  exit 1
fi
test -f lida-relay && test ! -L lida-relay
trap 'rm -f session.json' EXIT
${relayPlatformPreflight(selectedPlatform)}
hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    digest=$(sha256sum "$1")
  else
    digest=$(shasum -a 256 "$1")
  fi
  printf '%s' "\${digest%% *}"
}
test "$(hash_file lida-relay)" = ${quote(relaySha256)}
${targetProxy ? proxyOptions : `test "$#" -le 1 || { echo 'Usage: launch.sh [absolute-private-connector-config]' >&2; exit 64; }`}
connector_config="\${1:-}"
set -- run --session-file session.json --listener ${quote(listenerUrl)}${scope.map(([flag, value]) => ` ${flag} ${quote(value)}`).join('')}
${targetProxy ? `set -- "$@" --target-proxy "$proxy_url"
if [ -n "$proxy_ca" ]; then set -- "$@" --target-proxy-ca "$proxy_ca"; fi` : ''}
if [ -n "$connector_config" ]; then
  case "$connector_config" in
    /*) set -- "$@" --connector-config "$connector_config" ;;
    *) echo 'Connector config must be an absolute private path on this relay host.' >&2; exit 64 ;;
  esac
fi
./lida-relay "$@"
`;
  let createdDirectory = false;
  try {
    await mkdir(bundleDir, { mode: 0o700 });
    createdDirectory = true;
  } catch (error) {
    if (error.code !== 'EEXIST' || !await checkExistingBundleDirectory(bundleDir)) throw error;
  }
  const createdFiles = [];
  const write = async (path, bytes, mode) => {
    await writeRelayFile(path, bytes, mode);
    createdFiles.push(path);
  };
  try {
    await checkRelayDirectory(bundleDir);
    if (process.platform === 'win32' && !windows) {
      const archivePath = join(bundleDir, 'handoff.tar');
      await write(archivePath, relayArchive({
        session: `${JSON.stringify(session)}\n`, relay, launch }));
      return { bundleDir, expiresAt: session.expires_at,
        ...(portable ? { bundlePlatform } : {}),
        ...windowsRelayCommands(archivePath, basename(bundleDir), remoteHost, targetProxy) };
    }
    await write(join(bundleDir, 'session.json'), `${JSON.stringify(session)}\n`);
    if (windows) {
      const path = join(bundleDir, 'launch.ps1');
      await write(join(bundleDir, 'lida-relay.exe'), relay, 0o700);
      await write(path, launch, 0o700);
      return { bundleDir, expiresAt: session.expires_at,
        runCommand: `& ${powershellQuote(path)}${targetProxy ? ' --prompt-target-proxy' : ''}` };
    }
    await write(join(bundleDir, 'lida-relay'), relay, 0o700);
    await write(join(bundleDir, 'launch.sh'), launch, 0o700);
  } catch (error) {
    for (const path of createdFiles) await rm(path, { force: true });
    if (createdDirectory) {
      // An overlapping caller may have accepted our still-empty directory.
      // Remove it only if no other caller has written anything there.
      try { await rmdir(bundleDir); }
      catch (cleanupError) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(cleanupError.code)) throw cleanupError;
      }
    }
    throw error;
  }
  const command = relayLaunchCommand('./launch.sh', targetProxy);
  if (portable) return { bundleDir, expiresAt: session.expires_at,
    bundlePlatform, bundleRunCommand: command };
  if (!remote) return { bundleDir, expiresAt: session.expires_at,
    runCommand: relayLaunchCommand(quote(join(bundleDir, 'launch.sh')), targetProxy) };
  const destination = basename(bundleDir);
  return { bundleDir, expiresAt: session.expires_at,
    copyCommand: `scp -p -r -- ${quote(bundleDir)} ${quote(`${remoteHost}:.`)}`,
    runCommand: `ssh -- ${quote(remoteHost)} ${quote(`cd "$HOME/${destination}" && ${command}`)}` };
}
