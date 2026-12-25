import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashCredential } from '../src/services/credentials.js';
import { createScratchDatabase,type ScratchDatabase } from './helpers/db.js';

vi.mock('../src/services/credentials.js',async(importOriginal)=>{
  const actual=await importOriginal<typeof import('../src/services/credentials.js')>();
  return {...actual,hashCredential:vi.fn(actual.hashCredential)};
});

const secret='ab'.repeat(32);
const phone='+919876542111',password='A unique synthetic password phrase 7!',pin='4286';
const body={phone,confirmPhone:phone,fullName:'Test customer',password,pin,deviceId:'owner-browser'};
const registerRoute='/auth/customer/register',loginRoute='/auth/customer/login';
describe('customer authentication abuse controls',()=>{
  let db:ScratchDatabase,app:FastifyInstance,now:number;
  beforeEach(async()=>{
    db=await createScratchDatabase(true);now=Date.now();
    app=db.registerApp(await buildApp({pool:db.pool,corsOrigin:'http://localhost:3000',
      otpPepper:'fixture-customer-otp-pepper',authTokenPepper:'fixture-customer-auth-pepper',
      logLevel:'silent',nowFn:()=>now,bridgeIpSecret:secret}));
  });
  afterEach(async()=>{vi.mocked(hashCredential).mockClear();await db?.cleanup()});
  const post=(url:string,payload:unknown,remoteAddress='192.0.2.1',headers:Record<string,string>={})=>
    app.inject({method:'POST',url,payload,headers,remoteAddress});
  it('grows delays only on the attempted phone/device pair; valid password and trusted PIN elsewhere keep working',async()=>{
    const created=await post(registerRoute,body);
    expect(created.statusCode,created.body).toBe(201);
    const login={phone,password:'incorrect',deviceId:'untrusted-device'};
    for(const seconds of [1,2,4,8,16,16]){
      expect((await post(loginRoute,login)).statusCode).toBe(401);
      const blocked=await post(loginRoute,{...login,password});
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers['retry-after']).toBe(String(seconds));
      if(seconds===16){
        const owner=await post(loginRoute,{phone,password,deviceId:'another-owner-device'},'192.0.2.2');
        expect(owner.statusCode,owner.body).toBe(200);
      }
      now+=seconds*1000;
    }
    // Attack and correct PIN remain independent even under a current delay.
    expect((await post(loginRoute,login)).statusCode).toBe(401);
    const quick=await post('/auth/customer/login/pin',{deviceToken:created.json().deviceToken,pin},'192.0.2.3');
    expect(quick.statusCode,quick.body).toBe(200);
    expect((await post(loginRoute,{...login,password})).statusCode).toBe(429);
    now+=16_000;
    expect((await post(loginRoute,{...login,password})).statusCode).toBe(200);
    expect((await post(loginRoute,login)).statusCode).toBe(401);
    expect((await post(loginRoute,login)).headers['retry-after']).toBe('1');
  });
  it('applies identical adaptive delays to missing accounts',async()=>{
    expect((await post(registerRoute,body)).statusCode).toBe(201);
    for(const number of [phone,'+919876542112']){
      const input={phone:number,password:'incorrect',deviceId:'same-device'};
      expect((await post(loginRoute,input)).statusCode).toBe(401);
      const blocked=await post(loginRoute,input);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers['retry-after']).toBe('1');
    }
  });
  it('rejects 28 excess registrations while two hashes are in progress; duplicates do not hash',async()=>{
    const mock=vi.mocked(hashCredential);
    const original=(await vi.importActual<typeof import('../src/services/credentials.js')>('../src/services/credentials.js')).hashCredential;
    let active=0,peak=0,release!:()=>void,started!:()=>void;
    const gate=new Promise<void>(r=>{release=r});
    const twoStarted=new Promise<void>(r=>{started=r});
    mock.mockImplementation(async(value)=>{
      active++;peak=Math.max(peak,active);
      if(active===2)started();
      try {await gate;return await original(value);}finally{active--;}
    });
    const input=(i:number)=>{const n='+919876543'+String(i).padStart(3,'0');return {...body,phone:n,confirmPhone:n,deviceId:'browser-'+i}};
    await db.pool.query('INSERT INTO users(phone) VALUES($1)',[input(40).phone]);
    const pending=[0,1].map(i=>post(registerRoute,input(i),'198.51.100.'+(i+1)));
    try {
      await twoStarted;
      const overflow=await Promise.all(Array.from({length:28},(_,i)=>post(registerRoute,input(i+2),'198.51.100.'+(i+3))));
      expect(overflow.map(r=>r.statusCode)).toEqual(Array(28).fill(429));
      expect((await post(registerRoute,input(40),'198.51.100.41')).statusCode).toBe(409);
      expect(mock).toHaveBeenCalledTimes(2);
    } finally {
      release();
      await Promise.all(pending);
      mock.mockImplementation(original);
    }
    const successful=await Promise.all(pending);
    expect(successful.map(r=>r.statusCode)).toEqual([201,201]);
    expect(peak).toBe(2);expect(mock).toHaveBeenCalledTimes(4);
    expect((await post(registerRoute,input(0),'198.51.100.51')).statusCode).toBe(409);
    expect(mock).toHaveBeenCalledTimes(4);
    // Capacity recovers when the accepted requests finish.
    expect((await post(registerRoute,input(31),'198.51.100.52')).statusCode).toBe(201);
    expect((await db.pool.query('SELECT count(*)::int AS n FROM customer_auth_accounts')).rows[0].n).toBe(3);
  },30_000);
  it('uses the signed visitor bucket rather than the bridge socket for hourly registration limits',async()=>{
    const send=(ip:string,i:number)=>{
      const timestamp=String(now),number='+919876544'+String(i).padStart(3,'0');
      const headers={'x-nijomart-client-ip':ip,'x-nijomart-client-ts':timestamp,
        'x-nijomart-client-signature':createHmac('sha256',Buffer.from(secret,'hex'))
          .update(JSON.stringify(['nm-bridge-ip-v1',ip,timestamp,'POST',registerRoute])).digest('hex')};
      // Invalid password consumes the registration budget without hashing.
      return post(registerRoute,{...body,phone:number,confirmPhone:number,password:'short'},'192.0.2.90',headers);
    };
    for(let i=0;i<30;i++){
      if(i%10===0)now+=61_000;
      expect((await send('203.0.113.1',i)).statusCode).toBe(400);
    }
    now+=61_000;
    expect((await send('203.0.113.1',30)).statusCode).toBe(429);
    expect((await send('203.0.113.2',31)).statusCode).toBe(400);
  });
});
