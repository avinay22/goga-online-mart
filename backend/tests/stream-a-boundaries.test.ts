import { expect, it } from 'vitest';
import { createScratchDatabase } from './helpers/db.js';
import { adminSession } from './helpers/admin.js';
import { buildApp } from '../src/app.js';
import { MockGateway } from '../src/services/gateway.js';
import { generateOpaqueToken } from '../src/services/crypto.js';
import { evaluatePair, type PairScenario } from '../src/services/batch-preview.js';

it('resets verified exemptions at midnight IST across the year and respects a changed reset day', async () => {
  const db = await createScratchDatabase();
  try {
    let now = Date.parse('2026-12-31T18:29:59.999Z');
    const pepper = 'test-auth-pepper-0123456789abcdef';
    const app = db.registerApp(await buildApp({
      pool: db.pool, corsOrigin: 'http://localhost:3000', logLevel: 'silent',
      otpPepper: 'test-otp-pepper-0123456789abcdef', authTokenPepper: pepper,
      nowFn: () => now, paymentGateway: new MockGateway(generateOpaqueToken()),
    }));
    const users = await db.pool.query("INSERT INTO users(phone) VALUES('+919000004011'),('+919000004012') RETURNING id");
    const driver = users.rows[0].id;
    const headers = { authorization: 'Bearer ' + await adminSession(db.pool, pepper, users.rows[1].id, now) };
    await db.pool.query("INSERT INTO driver_profiles(user_id,vehicle_type,bag_capacity_units,status) VALUES($1,'bike',3,'approved')",[driver]);
    const trip = (await db.pool.query(`INSERT INTO trips(kind,status,driver_id,bag_units_total,assigned_at)
      VALUES('on_demand','assigned',$1,1,$2) RETURNING id`, [driver,new Date(now)])).rows[0].id;
    await db.pool.query(`INSERT INTO trips(kind,status,driver_id,bag_units_total,cancelled_at,emergency_decision)
      VALUES ('on_demand','cancelled',$1,1,$2,'exempt'),('on_demand','cancelled',$1,1,$2,'override')`,
      [driver,new Date(now)]);
    const read = async () => {
      const response = await app.inject({url:'/admin/dispatch/'+trip+'/emergency-release',headers});
      expect(response.statusCode,response.body).toBe(200);
      return response.json();
    };
    expect(await read()).toMatchObject({used:1,cap:2,resetsAt:'2026-12-31T18:30:00.000Z'});
    now++;
    expect(await read()).toMatchObject({used:0,resetsAt:'2027-01-31T18:30:00.000Z'});
    await db.pool.query("UPDATE settings SET value='2' WHERE key='driver.emergency_reset_day'");
    expect(await read()).toMatchObject({used:1,resetsAt:'2027-01-01T18:30:00.000Z'});
  } finally { await db.cleanup(); }
});

function preview(): PairScenario {
  const p = {lat:0,lng:0};
  const order = { id:'a', mode:'window', zone:'test', payment:'paid', status:'placed',
    assigned:false, hotFood:false, start:0, end:7200000, totalGrams:1000, handling:null,
    pickups:[{...p,shop:'one',ready:true}], drop:p };
  return {now:0, driver:p, orders:[order,{...order,id:'b',pickups:[{...p,shop:'two',ready:true}]}],
    config:{maxOrders:6,capacity:2,occupied:0,maxLoadG:2000,occupiedG:0,speedKmh:20,
      maxMeters:null,distanceFactor:1.3,bagMinutes:90,detourMinutes:30,serviceSeconds:300}};
}

it('enforces both pilot time ceilings even when legacy limits are higher, and honours tighter settings',async()=>{
  const s=preview();
  expect((await evaluatePair(s)).compatible).toBe(true);
  s.config.detourMinutes=9;
  expect((await evaluatePair(s)).reasons).toContain('detour');
  s.config.detourMinutes=30;
  s.config.serviceSeconds=301;
  expect((await evaluatePair(s)).reasons).toContain('detour');
  s.orders[1].pickups=s.orders[0].pickups;
  s.orders[0].start=s.orders[1].start=1800000;
  s.config.serviceSeconds=450;
  expect((await evaluatePair(s)).compatible).toBe(true);
  s.config.serviceSeconds++;
  expect((await evaluatePair(s)).reasons).toContain('time_in_bag');
});

it('keeps an in-flight snapshot isolated and rejects a later assignment or lost readiness',async()=>{
  const s=preview();
  const before=evaluatePair(s);
  s.orders[1].assigned=true;
  const taken=evaluatePair(s);
  s.orders[1].assigned=false;
  s.orders[1].pickups[0]!.ready=false;
  const late=evaluatePair(s);
  const [original,stale,unready]=await Promise.all([before,taken,late]);
  expect(original.compatible).toBe(true);
  expect(stale.reasons).toContain('already_dispatched');
  expect(unready.reasons).toContain('not_ready');
});
