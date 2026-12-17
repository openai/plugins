// Only fixed product messages cross into the embedded viewer. Never reflect
// arbitrary API messages, exception strings or process output here.
const apiMessages = new Map([
  ['assessment_failed', 'The assessment could not finish.'],
  ['assessment_setup_failed', 'We could not prepare the assessment.'],
  ['runtime_allocation_rejected', 'We could not start the assessment.'],
  ['account_access_unverified', 'Account access could not be verified. Check that you are signed in to the intended account and workspace.'],
  ['results_unavailable', 'We could not save the assessment results.'],
]);

export function assessmentFailureMessage(failure) {
  return apiMessages.get(failure?.code);
}

// These native messages contain no interpolated paths, input or credentials.
// Unknown diagnostics remain downloadable but are not copied into the UI.
const sourceErrors = [
  'source read-only storage finalization failed; verify private bind mount support',
  'start source storage finalizer; verify rootless user and mount namespace support',
  'start isolated source builder; verify rootless user, mount, PID and network namespace support',
];
const runtimeMessages = new Map(sourceErrors.map(error => {
  const message = `prepare campaign source: ${error}`;
  return [`lida: ${message}`, { code: 'source_preparation_failed', message }];
}));

// Shared by API rejections and verified archives so both
// explain the same native policy without echoing the submitted origins.
const multiOriginRule = 'With multiple origins, the primary target and all additional origins must use HTTPS.';
const originGuidance = {
  duplicate: 'The campaign lists the same application origin more than once. Include each approved origin only once.',
  additional: 'An additional application origin is invalid. Use an exact HTTPS origin with a DNS name and optional port. Omit credentials, wildcards, paths, queries and fragments.',
  proxyPort: 'Port 18082 is reserved for the assessment browser proxy when an application has multiple origins. Check the approved primary application port.',
  additionalSize: 'The additional application origins exceed the 16 KiB limit. Review the approved targets and supporting hosts together.',
  approval: 'A legacy remote target needs exactly one approved origin in allowed_remote_origins. Verify that its scheme, hostname and port match the primary target.',
};

// Select fixed corrections by stable API code. Never interpret server text.
export const originMessages = new Map([
  ['invalid_origin_list', 'Provide a list of exact application origins with at least one target.'],
  ['mixed_origin_fields', 'Use targets and additional_allowed_hosts without legacy target or origin fields.'],
  ['invalid_origin_approval', originGuidance.approval + ' Omit remote approvals for a loopback target.'],
  ['invalid_primary_origin', 'Use one exact HTTP or HTTPS origin without credentials, wildcards, paths, queries or fragments.'],
  ['multi_origin_https_required', multiOriginRule + ' Use a DNS name for each origin.'],
  ['invalid_additional_origin', originGuidance.additional],
  ['reserved_origin_port', originGuidance.proxyPort],
  ['additional_origins_too_large', originGuidance.additionalSize],
  ['duplicate_campaign_origin', originGuidance.duplicate],
]);

const targetErrors = new Map([
  ['primary origin conflicts with the guest browser proxy', originGuidance.proxyPort],
  ['additional approved origins exceed the 16384-byte configuration bound', originGuidance.additionalSize],
  ['remote target requires exactly one matching allowed_remote_origins approval', originGuidance.approval],
  ['allowed_remote_origins must contain one exact remote HTTP(S) origin', originGuidance.approval],
  ['remote target does not match its allowed_remote_origins approval', originGuidance.approval],
  ['multi-origin applications require HTTPS', 'The primary target uses HTTP. ' + multiOriginRule],
  ['additional_origins requires exact HTTPS origins', originGuidance.additional],
  ['additional_origins contains a duplicate origin', originGuidance.duplicate],
]);
for (const [error, explanation] of targetErrors) {
  runtimeMessages.set(`lida: invalid campaign target: ${error}`, {
    code: 'invalid_campaign_target',
    message: `Startup failed before the dashboard opened. ${explanation}`,
  });
}

// The API can retain an older result after a restart. A verified digest
// identifies its bytes, not the execution. Prefer specific current failures
// and attribute any archived guidance only to the saved attempt.
export function startupFailure(archiveMessage, statusMessage) {
  const current = [...apiMessages.values()].includes(statusMessage) ? statusMessage : undefined;
  if (current && current !== apiMessages.get('assessment_failed')) return { failureMessage: current };
  for (const { code, message } of runtimeMessages.values()) {
    if (message !== archiveMessage) continue;
    const failureMessage = `This saved result may be from an earlier attempt. ${message}`;
    return { failureMessage, diagnostic: {
      code, source: 'retained_result', native_run_available: false, message: failureMessage,
    } };
  }
  return { failureMessage: current };
}

export function runtimeFailureMessage(diagnostic, stderr) {
  if (diagnostic?.version !== 1 || diagnostic.kind !== 'red_runtime_diagnostic' ||
      diagnostic.native_run_available !== false || !Number.isInteger(diagnostic.exit_code) ||
      diagnostic.exit_code === 0 || typeof stderr !== 'string') return undefined;
  const failures = stderr.split('\n').filter(line => line.startsWith('lida: '));
  return failures.length === 1 ? runtimeMessages.get(failures[0])?.message : undefined;
}
