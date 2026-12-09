import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

const privateAddresses = new BlockList();
privateAddresses.addSubnet('10.0.0.0', 8, 'ipv4');
privateAddresses.addSubnet('172.16.0.0', 12, 'ipv4');
privateAddresses.addSubnet('192.168.0.0', 16, 'ipv4');
privateAddresses.addSubnet('fc00::', 7, 'ipv6');

function normalizeAddress(address) {
  if (isIP(address) === 4) return address;
  const ipv6 = new URL(`http://[${address}]`).hostname.slice(1, -1);
  if (!ipv6.startsWith('::ffff:')) return ipv6;
  // Match the relay's unmapping before classifying a DNS answer.
  const [high, low] = ipv6.slice('::ffff:'.length).split(':').map(word => parseInt(word, 16));
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

// This is a DNS observation for the operator, not authorization to dial.
export async function inspectRelayDNS(hostname, resolve = lookup) {
  const name = hostname?.replace(/\.$/, '');
  if (!name || name.length > 253 || isIP(name) ||
      !name.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) {
    throw new Error('Provide the approved remote DNS hostname without its scheme or port.');
  }
  const answers = await resolve(`${name}.`, { all: true });
  if (answers.length === 0 || answers.length > 32) {
    throw new Error('The approved hostname returned an empty or unbounded DNS answer set.');
  }
  const addresses = [...new Set(answers.map(({ address }) => normalizeAddress(address)))];
  const privateAnswers = addresses.filter(address =>
    privateAddresses.check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6'));
  return { addresses, privateAddresses: privateAnswers };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deadline = setTimeout(() => {
    console.error('Relay preflight DNS lookup timed out.');
    process.exit(1);
  }, 10_000);
  try {
    console.log(JSON.stringify(await inspectRelayDNS(process.argv[2])));
  } catch {
    console.error('Relay preflight could not resolve the approved remote DNS hostname.');
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
}
