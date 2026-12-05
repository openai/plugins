import { constants } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { assertLocalPath, checkLocalAccess, checkWindowsAccess } from './local-file-access.mjs';

// Windows traversal privileges make a private leaf insufficient: its path
// must also be protected against replacement through an ancestor directory.
export async function checkRelayDirectory(path) {
  if (process.platform === 'win32') await checkWindowsAccess(path, 'private-directory');
  else await checkLocalAccess(path, { directory: true });
}

// Call only in a checked private directory. Validate the actual inherited ACL
// of an empty, exclusively created Windows file before writing any capability.
// Do not repair an operator's ACL or assume that the parent's ACEs propagate.
export async function writeRelayFile(path, bytes, mode = 0o600) {
  assertLocalPath(path);
  let file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, mode);
  try {
    if (process.platform === 'win32') {
      const created = await file.stat({ bigint: true });
      await file.close();
      file = undefined;
      await checkLocalAccess(path);
      // The native ACL helper denies write sharing. Reopen only after it exits,
      // and bind the writer to the same file rather than trusting the pathname.
      file = await open(path, constants.O_WRONLY | constants.O_NOFOLLOW);
      const current = await file.stat({ bigint: true });
      if (!current.isFile() || current.dev !== created.dev || current.ino !== created.ino || current.size !== 0n) {
        throw new Error('Relay output changed before writing.');
      }
    }
    await file.writeFile(bytes);
    await file.sync();
    await file.close();
    file = undefined;
  } catch (error) {
    // A failed close must not prevent removing the file we exclusively created.
    try { await file?.close(); } catch {}
    file = undefined;
    await rm(path, { force: true });
    throw error;
  }
}
