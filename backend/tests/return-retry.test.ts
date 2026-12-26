import { expect, it } from 'vitest';
import { createScratchDatabase } from './helpers/db.js';
import { recoverReturns, retryResolution } from '../src/services/recovery.js';
import { transaction } from '../src/services/dispatch.js';

const MINUTE = 60_000;

it('backs off, stops after five failures, and resumes after an operations retry', async () => {
  const db = await createScratchDatabase();
  try {
    const q = db.pool.query.bind(db.pool);
    const customer = (await q("INSERT INTO users(phone) VALUES('+919000004700') RETURNING id")).rows[0].id;
    const order = (await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,delivery_lat,delivery_lng,
      rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,delivery_fee_paise,gst_paise,total_payable_paise)
      VALUES($1,'on_demand','placed','paid','Test',0,0,1,100,true,500,100,300,0,900) RETURNING id`, [customer])).rows[0].id;
    const delivery = (await q("INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise) VALUES($1,'on_demand','failed',300,0) RETURNING id", [order])).rows[0].id;
    const attempt = (await q("INSERT INTO delivery_attempts(delivery_id,attempt_no,status,proof_ok,failure_kind) VALUES($1,1,'failed_customer_unavailable',true,'refused') RETURNING id", [delivery])).rows[0].id;
    // Make the final cancellation fail until the trigger is removed.
    await q(`CREATE FUNCTION block_cancel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private detail'; END $$;
      CREATE TRIGGER block_cancel BEFORE UPDATE ON orders FOR EACH ROW WHEN (NEW.status='cancelled') EXECUTE FUNCTION block_cancel();`);
    let now = Date.parse('2026-12-25T06:00:00Z');
    const run = () => recoverReturns(db.pool, () => now);
    const state = async () => (await q('SELECT resolve_failures AS n,resolve_stopped_at AS stopped,resolve_error AS error,resolved_at FROM delivery_attempts WHERE id=$1', [attempt])).rows[0];
    const retry = () => transaction(db.pool, (c) => retryResolution(c, attempt));

    await run();
    expect(await state()).toMatchObject({ n: 1, stopped: null, error: 'Database error P0001' });
    await expect(retry()).rejects.toThrow(); // still retrying by itself
    for (const [index, minutes] of [1, 5, 15, 60].entries()) {
      now += minutes * MINUTE - 1000;
      await run();
      expect((await state()).n).toBe(index + 1); // too early
      now += 1000;
      await run();
      expect((await state()).n).toBe(index + 2);
    }
    expect((await state()).stopped).not.toBeNull();
    now += 24 * 60 * MINUTE;
    await run();
    expect((await state()).n).toBe(5);

    await q('DROP TRIGGER block_cancel ON orders');
    await retry();
    await run();
    expect(await state()).toMatchObject({ n: 0, stopped: null, error: null });
    expect((await state()).resolved_at).not.toBeNull();
  } finally { await db.cleanup(); }
});
