import { z } from 'zod';

// Seller bills close at fixed local times, like a card statement. India has no daylight saving,
// so a fixed +05:30 offset is exact.
const IST_MS = 330 * 60000;
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const cyclesSchema = z.array(z.object({
  billDay: z.enum(days), billTime: clock, dueDay: z.enum(days), dueTime: clock,
}).strict()).min(1);
export type SellerCycles = z.infer<typeof cyclesSchema>;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function lastAtOrBefore(now: Date, day: number, time: string) {
  const local = new Date(now.getTime() + IST_MS);
  const at = new Date(local);
  at.setUTCHours(0, minutes(time), 0, 0);
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() - day + 7) % 7));
  if (at > local) at.setUTCDate(at.getUTCDate() - 7);
  return new Date(at.getTime() - IST_MS);
}

function firstAfter(from: Date, day: number, time: string) {
  const local = new Date(from.getTime() + IST_MS);
  const at = new Date(local);
  at.setUTCHours(0, minutes(time), 0, 0);
  at.setUTCDate(at.getUTCDate() + ((day - at.getUTCDay() + 7) % 7));
  if (at <= local) at.setUTCDate(at.getUTCDate() + 7);
  return new Date(at.getTime() - IST_MS);
}

// The latest bill that has already closed, when it is due, and the newest delivery it may include.
// Orders delivered inside the claim window wait for the next bill so a refund cannot follow a payment.
export function sellerCycle(now: Date, cycles: SellerCycles, holdHours: number) {
  const closed = cycles.map(c => ({ c, cutoff: lastAtOrBefore(now, days.indexOf(c.billDay), c.billTime) }))
    .reduce((a, b) => (b.cutoff > a.cutoff ? b : a));
  const due = firstAfter(closed.cutoff, days.indexOf(closed.c.dueDay), closed.c.dueTime);
  return { cutoff: closed.cutoff, due, deliveredBy: new Date(closed.cutoff.getTime() - holdHours * 3600000) };
}

// The next moment a bill closes, for the scheduler.
export function nextSellerCutoff(now: Date, cycles: SellerCycles) {
  return cycles.map(c => firstAfter(now, days.indexOf(c.billDay), c.billTime))
    .reduce((a, b) => (b < a ? b : a));
}

type Db = { query: (sql: string, values?: unknown[]) => Promise<{ rows: { key: string; value: unknown }[] }> };
export async function loadSellerSchedule(db: Db) {
  const rows = (await db.query(
    "SELECT key,value FROM settings WHERE key IN ('settlement.seller_cycles','claims.report_window_hours')")).rows;
  const get = (key: string) => rows.find(r => r.key === key)?.value;
  const cycles = cyclesSchema.parse(get('settlement.seller_cycles'));
  const holdHours = z.number().nonnegative().parse(Number(get('claims.report_window_hours')));
  return { cycles, holdHours };
}
