import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { assertLocalPath, checkLocalAccess, checkWindowsAccess } from './local-file-access.mjs';

export async function executableDirectory(directory, kind) {
  assertLocalPath(directory);
  if (process.platform === 'win32') {
    // Validate the nearest existing ancestor before mkdir can touch the path.
    // Only a native locality-walk ENOENT permits climbing; all other failures
    // (including junctions, network volumes and ACL failures) remain fatal.
    for (let parent = directory;; parent = dirname(parent)) {
      try { await checkWindowsAccess(parent, 'controlled-directory'); break; }
      catch (error) { if (error.code !== 'ENOENT' || dirname(parent) === parent) throw error; }
    }
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // Return a canonical path whose entries cannot be replaced by another user.
  // Preserve existing permissions: reject unsafe ancestry instead of chmodding it.
  if (process.platform === 'win32') await checkWindowsAccess(directory, 'private-directory');
  const canonical = await realpath(directory);
  for (let parent = canonical; process.platform !== 'win32'; parent = dirname(parent)) {
    const info = await stat(parent);
    if (![0, process.getuid?.()].includes(info.uid)
        || ((info.mode & 0o022) && !(info.mode & 0o1000))) {
      throw new Error(`Unsafe ${kind} cache directory; use an owner-controlled cache.`);
    }
    if (dirname(parent) === parent) break;
  }
  return canonical;
}

export async function verifiedCache(path, checksum, maxBytes, kind) {
  let info;
  try { info = process.platform === 'win32' ? await checkLocalAccess(path, { executable: true }) : await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  if (!info.isFile() || info.size > maxBytes || (process.platform !== 'win32' &&
      (info.uid !== process.getuid?.() || !(info.mode & 0o100) || info.mode & 0o022))) {
    throw new Error(`Unsafe ${kind} cache entry; nothing was executed or replaced.`);
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const hash = createHash('sha256');
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
    if (hash.digest('hex') !== checksum.toLowerCase()) {
      throw new Error(`Cached ${kind} checksum mismatch; nothing was executed or replaced.`);
    }
  } finally { await file.close(); }
  return true;
}
