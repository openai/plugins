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
  return [`lida: ${message}`, message];
}));

export function runtimeFailureMessage(diagnostic, stderr) {
  if (diagnostic?.version !== 1 || diagnostic.kind !== 'red_runtime_diagnostic' ||
      diagnostic.native_run_available !== false || !Number.isInteger(diagnostic.exit_code) ||
      diagnostic.exit_code === 0 || typeof stderr !== 'string') return undefined;
  const failures = stderr.split('\n').filter(line => line.startsWith('lida: '));
  return failures.length === 1 ? runtimeMessages.get(failures[0]) : undefined;
}
