import { DashboardAccessError } from './dashboard-projection.mjs';
import { isFleetCompute } from './red-assessment.mjs';

const phases = new Set(['draft', 'provisioning', 'waiting_for_relay', 'running', 'exporting', 'finalizing', 'completed', 'cancelled', 'failed']);
const terminal = phase => ['completed', 'cancelled', 'failed'].includes(phase);
const denied = result => [401, 403, 409, 410].includes(result?.httpStatus) || result?.error === 'identity_environment_mismatch';

/** A viewer-bound control-plane action, separate from the read-only projection.
 * The caller supplies the opening actor/backend binding; no iframe-supplied
 * assessment ID, URL or credential is accepted. An uncertain POST is not replayed. */
export class AssessmentCancellation {
  constructor({ assessmentId, status, cancel, checkAccess, isArchive }) {
    Object.assign(this, { assessmentId, status, cancel, checkAccess, isArchive });
    this.attempt = 'idle';
    this.phase = undefined;
    this.cancelRequested = false;
    this.revoked = false;
  }

  observe(result) {
    this.checkAccess();
    if (denied(result)) throw new DashboardAccessError();
    const value = result?.assessment;
    if (!result?.ok || value?.id !== this.assessmentId || !phases.has(value.phase) ||
        typeof value.cancel_requested !== 'boolean') throw new Error('Assessment status unavailable.');
    // This control belongs to the native execution that opened the tab.
    if (isFleetCompute(value.compute)) this.revoked = true;
    // A late pre-cancel poll must never undo a request or terminal observation.
    if (!terminal(this.phase)) this.phase = value.phase;
    this.cancelRequested ||= value.cancel_requested;
    if (this.cancelRequested) this.attempt = 'requested';
    return this.current();
  }

  current() {
    if (this.revoked) throw new DashboardAccessError();
    const ended = terminal(this.phase);
    return { phase: this.phase, cancelRequested: this.cancelRequested,
      canCancel: !this.isArchive() && this.phase === 'running' && this.attempt === 'idle',
      outcome: ended ? 'terminal' : this.attempt };
  }

  async read() {
    this.checkAccess();
    return this.observe(await this.status());
  }

  async request() {
    this.checkAccess();
    if (this.flight) return this.flight;
    if (this.attempt !== 'idle' || terminal(this.phase)) return this.current();
    this.flight = this.submit();
    try { return await this.flight; } finally { this.flight = undefined; }
  }

  async submit() {
    // Recheck the control plane at confirmation time, regardless of live data.
    await this.read();
    this.checkAccess();
    const state = this.current();
    if (!state.canCancel) return state;
    this.attempt = 'submitting';
    try {
      const result = await this.cancel();
      this.checkAccess();
      if (denied(result)) throw new DashboardAccessError();
      if (!result?.ok) {
        this.attempt = result?.error === 'outcome_uncertain' ? 'uncertain' : 'idle';
        throw new Error('Cancellation could not be confirmed.');
      }
      const observed = this.observe(result);
      if (!observed.cancelRequested && observed.outcome !== 'terminal') {
        this.attempt = 'uncertain';
        throw new Error('Cancellation could not be confirmed.');
      }
      return this.current();
    } catch (error) {
      // Includes a lost response after dispatch. Never retry it automatically.
      if (this.attempt === 'submitting') this.attempt = 'uncertain';
      throw error;
    }
  }
}
