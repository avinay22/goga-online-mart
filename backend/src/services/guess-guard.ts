import { RateLimitError } from '../errors.js';

export interface GuessLimits { hourlyFailures: number; hourlyDelayMs: number; dailyFailures: number }
export const DEFAULT_GUESS_LIMITS: GuessLimits = { hourlyFailures: 20, hourlyDelayMs: 30_000, dailyFailures: 100 };
const HOUR = 3_600_000, DAY = 86_400_000, MAX_KEYS = 20_000;

interface Entry { fails: number[]; nextAt: number }

/**
 * Account-wide protection against password guessing from devices that have never signed in
 * to the account. It is keyed by an HMAC of the phone, so unknown numbers behave exactly like
 * registered ones. Known devices never reach it. It slows guessers down; it never locks the owner out
 * for long: after 20 failures in an hour each check waits 30 s, after 100 in a day new-device password
 * sign-in is refused until the window passes or an administrator clears it.
 */
export class GuessGuard {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly clock: () => number, private readonly limits: GuessLimits = DEFAULT_GUESS_LIMITS) {}

  private prune(e: Entry, now: number) {
    while (e.fails.length && e.fails[0]! <= now - DAY) e.fails.shift();
  }
  private entry(key: string, now: number): Entry {
    let e = this.entries.get(key);
    if (!e) {
      if (this.entries.size >= MAX_KEYS) {
        for (const [k, v] of this.entries) { this.prune(v, now); if (!v.fails.length && v.nextAt <= now) this.entries.delete(k); }
        if (this.entries.size >= MAX_KEYS) throw new RateLimitError(60);
      }
      e = { fails: [], nextAt: 0 };
      this.entries.set(key, e);
    }
    return e;
  }
  /** Throws a 429 when this attempt may not be checked yet. Consumes the slot when it may. */
  check(key: string): void {
    const now = this.clock(), e = this.entry(key, now);
    this.prune(e, now);
    if (e.fails.length >= this.limits.dailyFailures) throw new RateLimitError(Math.ceil((e.fails[0]! + DAY - now) / 1000));
    const hourly = e.fails.filter((t) => t > now - HOUR).length;
    if (hourly >= this.limits.hourlyFailures) {
      if (e.nextAt > now) throw new RateLimitError(Math.ceil((e.nextAt - now) / 1000));
      e.nextAt = now + this.limits.hourlyDelayMs;
    }
  }
  /** Records a wrong password. Returns true exactly when the daily limit has just been reached. */
  failure(key: string): boolean {
    const now = this.clock(), e = this.entry(key, now);
    this.prune(e, now);
    e.fails.push(now);
    return e.fails.length === this.limits.dailyFailures;
  }
  clear(key: string): boolean { return this.entries.delete(key); }
}
