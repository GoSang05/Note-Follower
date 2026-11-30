import { describe, expect, it } from 'vitest';
import { ScoreFollower } from './follower';
import type { ScoreEvent } from './score';
const sequence = (pitches: number[][]) => pitches.map((pitches, index): ScoreEvent => ({ time: index, measure: String(Math.floor(index / 4) + 1), measureIndex: Math.floor(index / 4), pitches }));
const make = () => new ScoreFollower(sequence([[60],[62],[64],[65],[67],[69],[71],[72]]));
describe('performance-driven following', () => {
  it('does not advance when time passes or on silence', () => {
    const follower = make(); follower.accept([], 0); follower.accept([], 10000000);
    expect(follower.position).toBe(0);
  });
  it('waits after a wrong pitch, then accepts a correction without losing the mistake history', () => {
    const follower = make(); expect(follower.accept([61], 0)).toBe('wrong');
    expect(follower.position).toBe(0); expect(follower.marks.get(0)).toBe('error');
    follower.accept([60], 7000); expect(follower.position).toBe(1);
    expect(follower.marks.get(0)).toBe('correct'); expect(follower.errors.has(0)).toBe(true);
  });
  it('requires two consecutive future events before resynchronizing', () => {
    const follower = make(); follower.accept([61], 0);
    expect(follower.accept([64], 500)).toBe('searching'); expect(follower.position).toBe(0);
    expect(follower.accept([65], 1000)).toBe('recovered'); expect(follower.position).toBe(4);
    expect(follower.marks.get(0)).toBe('error'); expect(follower.marks.get(1)).toBe('skipped');
    expect(follower.marks.get(2)).toBe('correct'); expect(follower.marks.get(3)).toBe('correct');
    follower.accept([67], 1600); expect(follower.position).toBe(5);
  });
  it('does not jump for unrelated future guesses or stale evidence', () => {
    const follower = make(); follower.accept([64], 0); follower.accept([69], 500);
    expect(follower.position).toBe(0); follower.accept([71], 8000); expect(follower.position).toBe(0);
  });
  it('prefers correcting the current note over a repeating future pattern', () => {
    const follower = new ScoreFollower(sequence([[60],[62],[60],[62],[64]]));
    follower.accept([62], 0); follower.accept([60], 300); expect(follower.position).toBe(1);
  });
  it('collects rolled chords, rejects extra notes and expires partial chords', () => {
    const follower = new ScoreFollower(sequence([[60,64,67],[62]]));
    expect(follower.accept([60], 0)).toBe('partial'); follower.accept([64], 60);
    expect(follower.position).toBe(0); follower.accept([67], 130); expect(follower.position).toBe(1);
    follower.reset(); follower.accept([60,64,67,68], 0); expect(follower.position).toBe(0);
    follower.reset(); follower.accept([60], 0); follower.accept([64,67], 400); expect(follower.position).toBe(0);
  });
  it('requires new events for repeated notes, and stops at completion', () => {
    const follower = new ScoreFollower(sequence([[60],[60]]));
    follower.accept([60], 0); expect(follower.position).toBe(1);
    follower.accept([60], 500); expect(follower.status).toBe('complete');
    follower.accept([70], 600); expect(follower.position).toBe(2);
  });
  it('clears all temporal evidence when paused or manually repositioned', () => {
    const follower = make(); follower.accept([64], 0); follower.clearEvidence(); follower.accept([65], 400);
    expect(follower.position).toBe(0); follower.reset(3); expect(follower.position).toBe(3); expect(follower.errors.size).toBe(0);
  });
  it('bounds forward search to the configured window', () => {
    const follower = new ScoreFollower(sequence([[60],[62],[64],[65],[67]]), 1);
    follower.accept([65], 0); follower.accept([67], 300); expect(follower.position).toBe(0);
  });
});
