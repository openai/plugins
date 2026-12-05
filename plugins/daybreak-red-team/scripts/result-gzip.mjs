import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';

const MAX_RATIO = 2048;
const invalid = () => new Error('Invalid compressed result archive.');
export const integrity = value => Number.isSafeInteger(value?.size_bytes) && value.size_bytes > 0 &&
  typeof value.sha256 === 'string' && /^[0-9a-f]{64}$/.test(value.sha256);

export const validGzipResult = value => value?.format === 'gzip' &&
  integrity(value.stored) && integrity(value.uncompressed) &&
  value.uncompressed.size_bytes <= value.stored.size_bytes * MAX_RATIO;

// CRC-32/ISO-HDLC, as required by the gzip trailer. Keep Node 20 compatibility.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

// The caller may only publish the consumer's output after this pipeline resolves.
export async function verifyResultGzip(source, metadata, consume, { signal } = {}) {
  if (!validGzipResult(metadata) || metadata.stored.size_bytes < 18) throw invalid();
  const header = Buffer.alloc(10);
  const trailer = Buffer.alloc(8);
  const trailerAt = metadata.stored.size_bytes - trailer.length;
  const decoder = createInflateRaw({ chunkSize: 64 * 1024 });

  async function* deflatePayload(chunks) {
    const digest = createHash('sha256');
    let offset = 0;
    for await (const chunk of chunks) {
      const end = offset + chunk.length;
      if (end > metadata.stored.size_bytes) throw invalid();
      digest.update(chunk);
      if (offset < header.length) chunk.copy(header, offset, 0, header.length - offset);
      if (end > trailerAt) chunk.copy(trailer, Math.max(0, offset - trailerAt), Math.max(0, trailerAt - offset));
      const begin = Math.max(offset, header.length);
      const stop = Math.min(end, trailerAt);
      if (stop > begin) yield chunk.subarray(begin - offset, stop - offset);
      offset = end;
    }
    if (offset !== metadata.stored.size_bytes || digest.digest('hex') !== metadata.stored.sha256 ||
        header[0] !== 0x1f || header[1] !== 0x8b || header[2] !== 8 || header[3] !== 0) throw invalid();
  }

  async function* verifiedRaw(chunks) {
    const digest = createHash('sha256');
    let size = 0;
    let crc = 0xffffffff;
    for await (const chunk of chunks) {
      size += chunk.length;
      if (size > metadata.uncompressed.size_bytes) throw invalid();
      digest.update(chunk);
      for (const value of chunk) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
      yield chunk;
    }
    if (decoder.bytesWritten !== trailerAt - header.length || size !== metadata.uncompressed.size_bytes ||
        trailer.readUInt32LE(0) !== ((crc ^ 0xffffffff) >>> 0) || trailer.readUInt32LE(4) !== (size >>> 0) ||
        digest.digest('hex') !== metadata.uncompressed.sha256) throw invalid();
  }

  return pipeline(source, deflatePayload, decoder, verifiedRaw, consume, { signal });
}
