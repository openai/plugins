import { execFile } from 'node:child_process';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { win32 } from 'node:path';
import { promisify } from 'node:util';

const executeFile = promisify(execFile);
function execute(...args) {
  const result = executeFile(...args);
  // The helper takes input only through its fixed arguments and environment.
  // Close the pipe so Windows PowerShell never waits for redirected stdin.
  result.child.stdin?.end();
  return result;
}

// Do not let Windows reinterpret a tool argument as a share, device, or stream.
// This guard is purely lexical: it must precede filesystem and helper calls.
export function assertLocalPath(path, platform = process.platform) {
  if (platform !== 'win32') return;
  if (typeof path !== 'string' || path.length > 4096 || !/^[A-Za-z]:[\\/]/.test(path)) {
    throw new Error('Windows paths must name local drive files.');
  }
  const components = path.slice(3).replaceAll('\\', '/').replace(/\/$/, '');
  if (components && !validWindowsArchivePath(components)) {
    throw new Error('Windows paths must name local drive files.');
  }
}

// Fixed script and argv, no shell evaluation of paths. Keep raw PowerShell
// errors (which may include private paths) out of MCP responses.
export async function checkWindowsAccess(path, mode, { run = execute, environment = process.env, systemRoot = environment.SystemRoot ?? environment.SYSTEMROOT } = {}) {
  assertLocalPath(path, 'win32');
  assertLocalPath(systemRoot, 'win32');
  if (!['private', 'executable', 'local-file', 'local-directory', 'private-directory', 'controlled-directory',
    'secure-directory', 'secure-file', 'secure-tree'].includes(mode)) {
    throw new Error('Windows file access cannot be verified.');
  }
  const userEnvironment = Object.fromEntries(['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'CommonProgramFiles', 'CommonProgramFiles(x86)']
    .flatMap(name => {
      const value = Object.entries(environment).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
      return value ? [[name, value]] : [];
    }));
  try {
    const result = await run(win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('../scripts/windows-file-access.ps1', import.meta.url)), '-Mode', mode],
      { windowsHide: true, timeout: mode === 'secure-tree' ? 60000 : 30000, maxBuffer: 4096,
        env: { ...userEnvironment, SystemRoot: systemRoot, WINDIR: systemRoot, SystemDrive: win32.parse(systemRoot).root.slice(0, -1),
          PSModulePath: win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'),
          LIDA_CHECK_PATH: path } });
    if (result.stdout !== 'ok') throw new Error();
  } catch (cause) {
    const stage = /LIDA_ACL_STAGE=(path|locality-compile|locality-open|identity|identity-sid|identity-role|item-read|acl-read|owner|acl-write|acl-validate);TYPE=([A-Za-z]{1,64})$/.exec(cause.stderr ?? '');
    const progress = [...String(cause.stderr ?? '').matchAll(/LIDA_ACL_PROGRESS=(path|locality-compile|locality-open|identity|identity-sid|identity-role|item-read|acl-read|owner|acl-write|acl-validate)/g)].at(-1)?.[1] ?? 'startup';
    const detail = stage ? ` (${stage[1]}: ${stage[2]})` :
      /cannot be loaded because running scripts is disabled|PSSecurityException|is not digitally signed/.test(cause.stderr ?? '') ? ' (PowerShell script policy)' :
      cause.killed ? ` (helper timeout at ${progress})` : '';
    const error = new Error(`Windows file access cannot be verified${detail}.`);
    // Only the native locality walk can identify an absent path safely. Keep
    // permission, reparse-point and network-volume failures fail-closed.
    if (stage?.[1] === 'locality-open' && stage[2] === 'FileNotFoundException') error.code = 'ENOENT';
    throw error;
  }
}

// Inputs can be readable by other users without permitting Windows network I/O.
// Keep locality separate from the ownership policy of each file tool.
export async function checkPathLocality(path, { directory = false } = {},
  { platform = process.platform, checkWindows = checkWindowsAccess } = {}) {
  assertLocalPath(path, platform);
  if (platform === 'win32') await checkWindows(path, directory ? 'local-directory' : 'local-file');
}

export async function checkLocalAccess(path, { directory = false, executable = false } = {},
  { platform = process.platform, stat = lstat, checkWindows = checkWindowsAccess } = {}) {
  assertLocalPath(path, platform);
  if (platform === 'win32') await checkWindows(path, executable ? 'executable' : 'private');
  const info = await stat(path);
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) throw new Error('Unsafe local file type.');
  if (platform !== 'win32' && (info.uid !== process.getuid?.() || (info.mode & (executable ? 0o022 : 0o077)) ||
      (executable && !(info.mode & 0o100)))) {
    throw new Error('Local files must have protected ownership and permissions.');
  }
  return info;
}

export async function privateTemp(prefix, { platform = process.platform, makeTemp = mkdtemp, checkWindows = checkWindowsAccess } = {}) {
  assertLocalPath(prefix, platform);
  if (platform === 'win32') await checkWindows(win32.dirname(prefix), 'local-directory');
  const directory = await makeTemp(prefix);
  try {
    if (platform === 'win32') await checkWindows(directory, 'secure-directory');
    await checkLocalAccess(directory, { directory: true }, { platform, checkWindows });
    return directory;
  } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
}

export function validWindowsArchivePath(path) {
  return path.split('/').every(part => part && !/[<>:"\\|?*\x00-\x1f\x7f]/.test(part) &&
    !/[. ]$/.test(part) && !/^(con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}

// Only call after exclusive creation, while the fresh copy is in a private parent.
export async function sealCreatedCopy(path, { tree = false } = {}) {
  if (process.platform === 'win32') await checkWindowsAccess(path, tree ? 'secure-tree' : 'secure-file');
}
