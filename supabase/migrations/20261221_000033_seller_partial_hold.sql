-- Stage 7A correction: seller orders may release their remaining balance in a later bill.
-- Existing rows remain immutable. All other references (including refunds and driver
-- earnings) retain global uniqueness; a seller order may appear only once per bill.
ALTER TABLE payout_lines DROP CONSTRAINT payout_lines_ref_type_ref_id_key;
CREATE UNIQUE INDEX payout_lines_other_ref_unique ON payout_lines(ref_type,ref_id)
  WHERE ref_type <> 'shop_order';
CREATE UNIQUE INDEX payout_lines_shop_order_per_bill ON payout_lines(payout_id,ref_id)
  WHERE ref_type = 'shop_order';
CREATE INDEX payout_lines_shop_order_lookup ON payout_lines(ref_id)
  WHERE ref_type = 'shop_order';
