const listenerHosts = new Set([
  'chatgpt-staging.com',
  'chatgpt.com',
]);

export function validateSession(bytes) {
  const value = JSON.parse(bytes.toString('utf8'));
  if (!value || Object.keys(value).some(key =>
      !['assessment_id', 'listener_url', 'campaign_sha256', 'session', 'relay'].includes(key)) ||
      typeof value.assessment_id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(value.assessment_id) ||
      typeof value.campaign_sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(value.campaign_sha256)) {
    throw new Error('Relay session is invalid or expired.');
  }
  let listener;
  try { listener = new URL(value.listener_url); }
  catch { throw new Error('Relay listener is invalid.'); }
  if (listener.protocol !== 'wss:' || !listenerHosts.has(listener.hostname) ||
      listener.port || listener.username || listener.password || listener.hash) {
    throw new Error('Relay listener is invalid.');
  }
  const session = value.session;
  const serializedSession = JSON.stringify(session);
  if (!session || Array.isArray(session) || typeof session !== 'object' ||
      typeof serializedSession !== 'string' || Buffer.byteLength(serializedSession) > 4096 ||
      typeof session.expires_at !== 'string' || !Number.isFinite(Date.parse(session.expires_at)) ||
      Date.parse(session.expires_at) <= Date.now()) throw new Error('Relay session is invalid or expired.');
  return { assessmentId: value.assessment_id, listenerUrl: listener.href,
    campaignSha256: value.campaign_sha256, session, relay: value.relay };
}
