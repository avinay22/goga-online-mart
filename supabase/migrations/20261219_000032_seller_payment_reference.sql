-- Stage 7A-3: a bank reference identifies one real seller payment. The same reference can never
-- be recorded against two bills, so a copy-paste slip cannot mark a second bill as paid.
CREATE UNIQUE INDEX seller_payment_reference ON payouts (utr_ref)
  WHERE kind = 'seller' AND utr_ref IS NOT NULL;
