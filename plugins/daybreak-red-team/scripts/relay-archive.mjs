// A fixed-layout ustar handoff, not a general archive writer. Windows stat
// modes cannot represent Unix privacy or executable bits; encode those modes
// explicitly so the destination never derives them from the Windows source.
export function relayArchive({ session, relay, launch }) {
  const chunks = [];
  for (const [name, value, mode, type] of [
    ['payload/', '', 0o700, '5'],
    ['payload/session.json', session, 0o600, '0'],
    ['payload/lida-relay', relay, 0o700, '0'],
    ['payload/launch.sh', launch, 0o700, '0'],
  ]) {
    const bytes = Buffer.from(value);
    const header = Buffer.alloc(512);
    const octal = (value, offset, width) => header.write(`${value.toString(8).padStart(width - 1, '0')}\0`, offset, width, 'ascii');
    header.write(name, 0, 100, 'ascii');
    octal(mode, 100, 8);
    octal(0, 108, 8);
    octal(0, 116, 8);
    octal(bytes.length, 124, 12);
    octal(0, 136, 12);
    header.fill(0x20, 148, 156);
    header.write(type, 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    chunks.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

const powershellQuote = value => `'${value.replaceAll("'", "''")}'`;

export function windowsRelayCommands(archivePath, destination, remoteHost) {
  // The caller bounds destination and remoteHost to shell-safe names. Use a
  // new private directory before copying any capability; even a public mode
  // on the transferred TAR cannot expose it through that Unix directory.
  const create = `umask 077; cd && mkdir -- ${destination}`;
  const unpack = 'tar -xf handoff.tar && rm handoff.tar && sh ./payload/launch.sh';
  const remote = remoteHost !== undefined;
  if (!remote) return {
    bundleArchivePath: archivePath,
    bundleRunCommand: `umask 077; mkdir -- ${destination}-unpacked && tar -xf handoff.tar -C ${destination}-unpacked && rm handoff.tar && sh ./${destination}-unpacked/payload/launch.sh`,
  };
  return {
    bundleArchivePath: archivePath,
    copyCommand: `ssh -- ${powershellQuote(remoteHost)} ${powershellQuote(create)}; if ($LASTEXITCODE -ne 0) { throw 'Could not create a new private relay directory.' }; scp -- ${powershellQuote(archivePath)} ${powershellQuote(`${remoteHost}:${destination}/handoff.tar`)}`,
    runCommand: `ssh -- ${powershellQuote(remoteHost)} ${powershellQuote(`cd && cd ${destination} && ${unpack}`)}`,
  };
}
