import { afterEach, describe, expect, it } from 'vitest';
import { createScratchDatabase,type ScratchDatabase } from './helpers/db.js';
import { transaction } from '../src/services/dispatch.js';
import { postLedger } from '../src/services/ledger.js';
import { allocateDeliveredOrder,postFinancialJournal,reconcileFinancialLedger,reserveAllocatedClaim } from '../src/services/financial-ledger.js';
import { randomUUID } from 'node:crypto';

// All values are synthetic; no payment provider or bank is used. The integration
// test in seller-orders.test.ts separately exercises the real checkout/OTP flow.
describe('V1 operational ledger (real Postgres)',()=>{
  let db:ScratchDatabase;
  afterEach(async()=>{await db?.cleanup()});
  async function fixture(attempt=1,withCapture=true) {
    db=await createScratchDatabase();
    const q=db.pool.query.bind(db.pool);
    const ids:string[]=[];
    for(let i=0;i<4;i++)ids.push((await q('INSERT INTO users(phone) VALUES($1) RETURNING id',['+91912300000'+i])).rows[0].id);
    const [customer,a,b,c]=ids as [string,string,string,string];
    const order=(await q(`INSERT INTO orders(customer_id,mode,status,payment_status,delivery_address_text,
      delivery_lat,delivery_lng,rule_version,distance_m,town_pricing,items_total_paise,platform_fee_paise,
      delivery_fee_paise,gst_paise,total_payable_paise,completed_at)
      VALUES($1,'on_demand','completed','partially_refunded','Synthetic',0,0,1,100,true,120000,1000,3000,720,124720,now()) RETURNING id`,[customer])).rows[0].id as string;
    const shops:string[]=[];
    for(const [owner,total,commission,state] of [[a,60000,6000,'delivered'],[b,40000,2000,'delivered'],[c,20000,1000,'rejected']] as const) {
      const shop=(await q("INSERT INTO shops(seller_user_id,name,address_text,lat,lng,onboarding_status) VALUES($1,'Synthetic','Test',0,0,'approved') RETURNING id",[owner])).rows[0].id;
      shops.push((await q(`INSERT INTO shop_orders(order_id,shop_id,status,items_total_paise,commission_paise,seller_payable_paise)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[order,shop,state,total,commission,total-commission])).rows[0].id);
    }
    await q(`INSERT INTO deliveries(order_id,mode,status,full_fee_paise,driver_earning_paise,delivered_at,attempt_no)
      VALUES($1,'on_demand','delivered',3000,0,now(),$2)`,[order,attempt]);
    const payment=(await q(`INSERT INTO payments(order_id,gateway,gateway_order_id,gateway_payment_id,amount_paise,status,captured_at)
      VALUES($1,'mock','synthetic-order','synthetic-payment',124720,'captured',now()) RETURNING id`,[order])).rows[0].id;
    const refund=(await q(`INSERT INTO refunds(order_id,shop_order_id,payment_id,amount_paise,reason,status)
      VALUES($1,$2,$3,20000,'shop_rejected','completed') RETURNING id`,[order,shops[2],payment])).rows[0].id;
    if(withCapture)await transaction(db.pool,async cx=>{
      await postLedger(cx,{kind:'customer_payment',orderId:order,key:'capture:mock:synthetic-payment',
        debit:'GATEWAY_CLEARING',credit:'ORDER_HOLD',amountPaise:124720});
      await postLedger(cx,{kind:'order_cancelled',orderId:order,key:'reject:'+shops[2],
        debit:'ORDER_HOLD',credit:'CUSTOMER_REFUND_PAYABLE',amountPaise:20000});
      await postLedger(cx,{kind:'refund_paid',orderId:order,key:'refund:'+refund,
        debit:'CUSTOMER_REFUND_PAYABLE',credit:'GATEWAY_CLEARING',amountPaise:20000});
    });
    return {order,a,b,c,shops};
  }
  it('allocates two delivered sellers after one rejected shop refund, and never posts the allocation twice',async()=>{
    const w=await fixture();
    expect(await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order))).toBe(true);
    expect(await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order))).toBe(true);
    const entries=(await db.pool.query(`SELECT a.owner_id,e.credit_paise FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id=t.id
      JOIN ledger_accounts a ON a.id=e.account_id WHERE t.kind='order_allocated' AND a.code='SELLER_PAYABLE' ORDER BY e.credit_paise`)).rows;
    expect(entries).toEqual([{owner_id:w.b,credit_paise:'38000'},{owner_id:w.a,credit_paise:'54000'}]);
    expect(await reconcileFinancialLedger(db.pool)).toMatchObject({internalOk:true,externalBankReconciled:false,taxReviewRequired:true,
      totals:{gatewayClearing:'104720',orderHold:'0',refundPayable:'0',sellerPayable:'92000',commissionIncome:'8000',
        platformFeeIncome:'1000',deliveryFeeIncome:'3000',bookedGst:'720'}});
    expect((await db.pool.query("SELECT count(*)::int AS n FROM ledger_transactions WHERE kind='order_allocated'")).rows[0].n).toBe(1);
  });
  it('rejects a conflicting replay, detects balanced but incorrect allocations, and refuses to invent missing history',async()=>{
    const w=await fixture();
    await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order));
    await expect(transaction(db.pool,c=>postFinancialJournal(c,{key:'order-allocation:'+w.order,kind:'order_allocated',
      refType:'order',refId:w.order,lines:[{code:'ORDER_HOLD',debit:1n},{code:'GST_PAYABLE',credit:1n}]}))).rejects.toThrow(/Conflicting/);
    // A synthetically injected extra balanced journal has no unpaid-seller discrepancy,
    // yet the order allocation checks must identify the wrong tax/revenue split.
    await transaction(db.pool,c=>postFinancialJournal(c,{key:'fixture-wrong-allocation',kind:'order_allocated',
      refType:'order',refId:w.order,lines:[{code:'DELIVERY_FEE_INCOME',debit:1n},{code:'GST_PAYABLE',credit:1n}]}));
    expect(await reconcileFinancialLedger(db.pool)).toMatchObject({internalOk:false,checks:{unbalancedTransactions:0,orderAllocationMismatches:1}});
  });
  it('leaves a retry with retained funds unallocated and reports the exception',async()=>{
    const w=await fixture(2);
    expect(await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order))).toBe(false);
    expect(await reconcileFinancialLedger(db.pool)).toMatchObject({internalOk:false,checks:{unallocatedCompletedOrders:1,terminalOrNegativeHolds:1},
      totals:{orderHold:'104720',sellerPayable:'0'}});
  });
  it('does not allocate an apparently completed historical order without a matched capture',async()=>{
    const w=await fixture(1,false);
    expect(await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order))).toBe(false);
    expect(await reconcileFinancialLedger(db.pool)).toMatchObject({internalOk:false,checks:{captureMismatches:1,refundMismatches:1,unallocatedCompletedOrders:1}});
  });
  it('charges a platform-funded claim to claim cost and not seller liability or order hold',async()=>{
    const w=await fixture();
    await transaction(db.pool,c=>allocateDeliveredOrder(c,w.order));
    const claim=randomUUID();
    await transaction(db.pool,c=>reserveAllocatedClaim(c,w.order,claim,w.shops[0]!,'platform',1000n));
    const report=await reconcileFinancialLedger(db.pool);
    expect(report.totals).toMatchObject({sellerPayable:'92000',orderHold:'0',refundPayable:'1000',platformClaimCost:'1000'});
    // This unit-level posting deliberately has no refund row, so the independent
    // reconciliation must flag it. Production approval inserts the row atomically.
    expect(report.checks.refundLiabilityMismatch).toBe(1);
  });
});
