-- Stage 7A: seller bills close like a card statement, with a fixed payment deadline.
--   Friday 13:00 IST  -> pay by Saturday 10:00 IST
--   Tuesday 19:00 IST -> pay by Wednesday 19:00 IST
-- A missed deadline has no fee; it only shows as overdue.
INSERT INTO settings(key,value,description) VALUES
  ('settlement.seller_cycles',
   '[{"billDay":"fri","billTime":"13:00","dueDay":"sat","dueTime":"10:00"},{"billDay":"tue","billTime":"19:00","dueDay":"wed","dueTime":"19:00"}]',
   'Seller bill cut-offs and payment deadlines (IST)');
DELETE FROM settings WHERE key = 'payout.seller_run_days';
