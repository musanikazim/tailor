/**
 * A stand-in for the API and database, kept in memory.
 *
 * Two rules make sync safe:
 * 1. Every change carries an idempotency key. A key seen before returns the
 *    stored answer and changes nothing, so a device can resend after any
 *    network failure without creating a duplicate.
 * 2. Pulls use a change sequence, not timestamps, and never go past the
 *    oldest change that is still being written (the "watermark"). Otherwise a
 *    slow transaction that commits after a faster, later one is skipped
 *    forever by devices whose cursor already moved past it (review item I13).
 */
export interface Change {
  /** Idempotency key chosen by the device. */
  key: string;
  /** Record ID chosen by the device (UUID v7). */
  id: string;
  data: { name: string };
}

export interface Row {
  id: string;
  name: string;
  /** Position in the change feed. */
  seq: number;
}

export class Server {
  private readonly rows = new Map<string, Row>();
  private readonly answers = new Map<string, { id: string; seq: number }>();
  private nextSeq = 1;
  /** Sequences handed out to writes that have not committed yet. */
  private readonly inFlight = new Set<number>();

  /** Applies one change. Safe to call again with the same key. */
  apply(change: Change): { id: string; seq: number } {
    const earlier = this.answers.get(change.key);
    if (earlier) return earlier;
    const seq = this.nextSeq++;
    const row = { id: change.id, name: change.data.name, seq };
    // A second key for an existing record updates it instead of copying it.
    this.rows.set(change.id, row);
    const answer = { id: change.id, seq };
    this.answers.set(change.key, answer);
    return answer;
  }

  /**
   * Starts a write that commits later, like a long database transaction.
   * Its sequence is taken now, but the row is invisible until `commit`.
   */
  beginSlowWrite(change: Change): { commit: () => void } {
    const seq = this.nextSeq++;
    this.inFlight.add(seq);
    return {
      commit: () => {
        this.inFlight.delete(seq);
        this.rows.set(change.id, { id: change.id, name: change.data.name, seq });
        this.answers.set(change.key, { id: change.id, seq });
      },
    };
  }

  /** Rows changed after `cursor`. `safe: false` shows the naive version that loses rows. */
  pull(cursor: number, { safe = true } = {}): { rows: Row[]; cursor: number } {
    const watermark = safe && this.inFlight.size > 0 ? Math.min(...this.inFlight) : Infinity;
    const rows = [...this.rows.values()]
      .filter((r) => r.seq > cursor && r.seq < watermark)
      .sort((a, b) => a.seq - b.seq);
    return { rows, cursor: rows.length ? rows[rows.length - 1]!.seq : cursor };
  }

  all(): Row[] {
    return [...this.rows.values()];
  }
}
