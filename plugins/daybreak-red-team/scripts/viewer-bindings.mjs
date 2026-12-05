import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, open, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkLocalAccess, sealCreatedCopy } from './local-file-access.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const assessment = /^[A-Za-z0-9_-]{1,128}$/;
const run = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function assessmentBinding(backend, accountId, subject) {
  return digest([backend.name, backend.environment, backend.redApiBaseUrl, accountId, subject]);
}

// Stable identity, not an access capability. Every use still authenticates.
export function assessmentViewerId(binding, assessmentId) {
  const bytes = Buffer.from(digest([binding, assessmentId]).slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function valid(record) {
  return record?.version === 1 && uuid.test(record.viewerId) && typeof record.assessmentId === 'string' && assessment.test(record.assessmentId) &&
    /^[a-f0-9]{64}$/.test(record.binding) && (record.runId === undefined || typeof record.runId === 'string' && run.test(record.runId)) &&
    assessmentViewerId(record.binding, record.assessmentId) === record.viewerId;
}

/** Private, immutable restoration metadata. No tokens, URLs, PIDs or evidence. */
export class ViewerBindings {
  constructor(directory = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'lida-viewers')) {
    this.directory = directory;
  }

  async prepare() {
    try {
      await mkdir(this.directory, { mode: 0o700 });
      await sealCreatedCopy(this.directory, { tree: true });
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
    await checkLocalAccess(this.directory, { directory: true });
  }

  async get(id) {
    if (!uuid.test(id)) return undefined;
    await this.prepare();
    // A pending identity can exist before a run is available. The final binding
    // is separately committed without replacement, so concurrent first opens
    // cannot overwrite one another's run identity.
    for (const suffix of ['.json', '.pending.json']) {
      const path = join(this.directory, `${id}${suffix}`);
      try {
        await checkLocalAccess(path);
        const file = await open(path, 'r');
        try {
          if ((await file.stat()).size > 2048) throw new Error('Invalid viewer binding');
          const record = JSON.parse(await file.readFile('utf8'));
          if (!valid(record) || record.viewerId !== id || suffix === '.json' && !record.runId) throw new Error('Invalid viewer binding');
          return record;
        } finally { await file.close(); }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return undefined;
  }

  async save(record) {
    if (!valid(record)) throw new Error('Invalid viewer binding');
    await this.prepare();
    const temporary = join(this.directory, `${randomUUID()}.tmp`);
    try {
      const file = await open(temporary, 'wx', 0o600);
      try { await file.writeFile(JSON.stringify(record)); await file.sync(); }
      finally { await file.close(); }
      await sealCreatedCopy(temporary);
      try { await link(temporary, join(this.directory, `${record.viewerId}${record.runId ? '' : '.pending'}.json`)); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = await this.get(record.viewerId);
        if (existing?.binding !== record.binding || existing?.runId && record.runId && existing.runId !== record.runId) throw new Error('Viewer binding changed');

      }
      if (record.runId) await rm(join(this.directory, `${record.viewerId}.pending.json`), { force: true });
    } finally { await rm(temporary, { force: true }); }
  }

  async remove(id) {
    if (!uuid.test(id)) return;
    await this.prepare();
    await rm(join(this.directory, `${id}.json`), { force: true });
    await rm(join(this.directory, `${id}.pending.json`), { force: true });
  }
}
