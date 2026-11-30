import type { ScoreEvent } from './score';

export type Mark = 'correct' | 'error' | 'skipped';
export type FollowStatus = 'waiting' | 'correct' | 'wrong' | 'partial' | 'searching' | 'recovered' | 'complete';
interface Candidate { start: number; next: number; count: number; at: number }
export class ScoreFollower {
  position = 0;
  status: FollowStatus = 'waiting';
  marks = new Map<number, Mark>();
  errors = new Set<number>();
  private pending = new Set<number>();
  private pendingAt = 0;
  private candidates: Candidate[] = [];
  constructor(public events: ScoreEvent[], public lookAhead = 16) {}
  get done() { return this.position >= this.events.length; }
  reset(position = 0) {
    this.position = Math.max(0, Math.min(position, this.events.length - 1));
    this.status = 'waiting'; this.marks.clear(); this.errors.clear(); this.clearEvidence();
  }
  clearEvidence() { this.pending.clear(); this.pendingAt = 0; this.candidates = []; }
  accept(input: number[], at: number): FollowStatus {
    if (this.done) return this.status = 'complete';
    const pitches = [...new Set(input)].sort((a, b) => a - b);
    if (!pitches.length) return this.status;
    const expected = this.events[this.position].pitches;
    const exact = (index: number) => this.events[index].pitches.length === pitches.length && this.events[index].pitches.every(p => pitches.includes(p));
    if (at - this.pendingAt > 240) this.pending.clear();
    if (pitches.every(p => expected.includes(p))) {
      if (!this.pending.size) this.pendingAt = at;
      pitches.forEach(p => this.pending.add(p));
      if (expected.every(p => this.pending.has(p))) {
        this.marks.set(this.position, 'correct'); this.position++; this.clearEvidence();
        return this.status = this.done ? 'complete' : 'correct';
      }
      return this.status = 'partial';
    }
    this.pending.clear();
    this.errors.add(this.position);
    this.marks.set(this.position, 'error');
    // One future pitch can be a mistake. Two consecutive score events establish
    // evidence that the player intentionally continued past it. No clock drives this.
    const continued = this.candidates.filter(c => at - c.at <= 6000 && exact(c.next))
      .map(c => ({ ...c, next: c.next + 1, count: c.count + 1, at }));
    const winner = continued.sort((a, b) => b.count - a.count || a.start - b.start)[0];
    if (winner && winner.count >= 2) {
      for (let i = this.position; i < winner.start; i++) if (this.marks.get(i) !== 'error') this.marks.set(i, 'skipped');
      for (let i = winner.start; i < winner.next; i++) this.marks.set(i, 'correct');
      this.position = winner.next; this.clearEvidence();
      return this.status = this.done ? 'complete' : 'recovered';
    }
    this.candidates = continued;
    for (let i = this.position + 1; i < Math.min(this.events.length - 1, this.position + this.lookAhead + 1); i++) {
      if (exact(i)) this.candidates.push({ start: i, next: i + 1, count: 1, at });
    }
    return this.status = this.candidates.length ? 'searching' : 'wrong';
  }
}
