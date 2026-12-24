-- New V1 operational accounting accounts. No historical balance is fabricated.
-- Seller and driver liability accounts are created per owner by the backend.
INSERT INTO ledger_accounts(code,name,type) VALUES
 ('DELIVERY_FEE_INCOME','Gross booked delivery fee (before driver compensation)','income'),
 ('DRIVER_EARNING_COST','Earned delivery compensation, accrued per attempt','expense'),
 ('CUSTOMER_CLAIM_COST','Platform-funded customer claim expense','expense');
