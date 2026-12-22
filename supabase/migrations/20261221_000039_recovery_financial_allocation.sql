-- Stage 7E recovery accounting. Only newly proved terminal recoveries are booked;
-- historical orders stay unchanged and visible as reconciliation exceptions.
BEGIN;
ALTER TABLE orders ADD COLUMN recovery_settled_at timestamptz,
  ADD COLUMN recovery_fee_paise bigint,
  ADD CONSTRAINT order_recovery_settlement_shape CHECK (
    (recovery_settled_at IS NULL AND recovery_fee_paise IS NULL)
    OR (recovery_settled_at IS NOT NULL AND recovery_fee_paise IS NOT NULL
      AND recovery_fee_paise>=0 AND status IN ('completed','cancelled')));
ALTER TABLE shop_orders ADD COLUMN recovery_seller_payable_paise bigint,
  ADD COLUMN recovery_commission_paise bigint,
  ADD CONSTRAINT shop_recovery_settlement_shape CHECK (
    (recovery_seller_payable_paise IS NULL AND recovery_commission_paise IS NULL)
    OR (recovery_seller_payable_paise IS NOT NULL AND recovery_commission_paise IS NOT NULL
      AND recovery_seller_payable_paise BETWEEN 0 AND seller_payable_paise
      AND recovery_commission_paise BETWEEN 0 AND commission_paise));
INSERT INTO ledger_accounts(code,name,type)
VALUES ('REATTEMPT_FEE_INCOME','Gross booked reattempt fee (tax classification pending review)','income');
COMMIT;
