import { describe, expect, it } from 'vitest';
import { cyclesSchema, nextSellerCutoff, sellerCycle } from '../src/services/seller-cycle.js';

const cycles = cyclesSchema.parse([
  { billDay: 'fri', billTime: '13:00', dueDay: 'sat', dueTime: '10:00' },
  { billDay: 'tue', billTime: '19:00', dueDay: 'wed', dueTime: '19:00' },
]);
const at = (stamp: string) => sellerCycle(new Date(stamp), cycles, 2);
const iso = (d: Date) => d.toISOString();

describe('seller bill schedule (IST)', () => {
  it('closes on Tuesday 19:00 and is due Wednesday 19:00', () => {
    expect(iso(at('2026-12-22T13:29:59Z').cutoff)).toBe('2026-12-18T07:30:00.000Z');
    const tue = at('2026-12-22T13:30:00Z');
    expect(iso(tue.cutoff)).toBe('2026-12-22T13:30:00.000Z');
    expect(iso(tue.due)).toBe('2026-12-23T13:30:00.000Z');
    expect(iso(tue.deliveredBy)).toBe('2026-12-22T11:30:00.000Z');
  });
  it('closes on Friday 13:00 and is due Saturday 10:00', () => {
    expect(iso(at('2026-12-25T07:29:59Z').cutoff)).toBe('2026-12-22T13:30:00.000Z');
    const fri = at('2026-12-25T07:30:00Z');
    expect(iso(fri.cutoff)).toBe('2026-12-25T07:30:00.000Z');
    expect(iso(fri.due)).toBe('2026-12-26T04:30:00.000Z');
    expect(iso(fri.deliveredBy)).toBe('2026-12-25T05:30:00.000Z');
  });
  it('keeps the latest closed bill across week boundaries and the IST date line', () => {
    expect(iso(at('2026-12-27T00:00:00Z').cutoff)).toBe('2026-12-25T07:30:00.000Z');
    expect(iso(at('2026-12-21T00:00:00Z').cutoff)).toBe('2026-12-18T07:30:00.000Z');
    expect(iso(at('2026-12-22T18:29:00Z').cutoff)).toBe('2026-12-22T13:30:00.000Z');
    expect(iso(at('2027-01-01T00:00:00Z').cutoff)).toBe('2026-12-29T13:30:00.000Z');
  });
  it('finds the next close for the scheduler', () => {
    expect(iso(nextSellerCutoff(new Date('2026-12-22T13:30:00Z'), cycles))).toBe('2026-12-25T07:30:00.000Z');
    expect(iso(nextSellerCutoff(new Date('2026-12-25T07:30:00Z'), cycles))).toBe('2026-12-29T13:30:00.000Z');
    expect(iso(nextSellerCutoff(new Date('2026-12-20T00:00:00Z'), cycles))).toBe('2026-12-22T13:30:00.000Z');
  });
  it('rejects a malformed schedule', () => {
    expect(() => cyclesSchema.parse([])).toThrow();
    expect(() => cyclesSchema.parse([{ billDay: 'fri', billTime: '25:00', dueDay: 'sat', dueTime: '10:00' }])).toThrow();
    expect(() => cyclesSchema.parse([{ billDay: 'friday', billTime: '13:00', dueDay: 'sat', dueTime: '10:00' }])).toThrow();
  });
});
