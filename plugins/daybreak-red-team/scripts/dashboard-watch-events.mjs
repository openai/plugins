// Keep only the latest revision for each distinct notification. Several watches
// can have different cursors, so returning events must never consume them.
export class DashboardWatchEvents {
  latest = new Map();
  floor = 0;

  record(revision, events) {
    if (!events?.length) {
      this.latest.clear();
      this.floor = revision;
      return;
    }
    for (const event of events) {
      // Keep the most recent complete envelope for each distinct notification.
      const { version, run_id, sequence, journal_sequence, ...notification } = event;
      const key = JSON.stringify(notification);
      this.latest.delete(key);
      this.latest.set(key, { revision, event });
      if (this.latest.size > 64) {
        const [oldest, entry] = this.latest.entries().next().value;
        this.floor = entry.revision;
        this.latest.delete(oldest);
      }
    }
  }

  since(after) {
    // A cursor before the floor needs the existing full refresh.
    if (after < this.floor) return undefined;
    return Array.from(this.latest.values()).filter(entry => entry.revision > after).map(entry => entry.event);
  }
}
