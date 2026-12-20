-- An additive claim workflow. Legacy issue reports remain unchanged.
ALTER TABLE issue_reports ADD COLUMN claim_kind text,
  ADD COLUMN claim_qty integer,
  ADD COLUMN approved_qty integer,
  ADD COLUMN evidence_cipher bytea,
  ADD COLUMN decision_due_at timestamptz,
  ADD CONSTRAINT issue_structured_claim CHECK (
    (claim_kind IS NULL AND claim_qty IS NULL AND approved_qty IS NULL AND evidence_cipher IS NULL AND decision_due_at IS NULL)
    OR (claim_kind IS NOT NULL AND claim_kind IN ('missing_item','damaged')
      AND claim_qty IS NOT NULL AND claim_qty>0
      AND shop_order_id IS NOT NULL AND order_item_id IS NOT NULL
      AND refund_paise IS NOT NULL AND evidence_cipher IS NOT NULL
      AND octet_length(evidence_cipher) BETWEEN 32 AND 150028
      AND decision_due_at IS NOT NULL AND decision_due_at>=created_at
      AND ((status IN ('open','rejected') AND approved_qty IS NULL)
        OR (status IN ('approved','resolved') AND approved_qty IS NOT NULL AND approved_qty BETWEEN 1 AND claim_qty)))
  );
CREATE UNIQUE INDEX issue_one_structured_claim_per_item ON issue_reports(order_item_id) WHERE claim_kind IS NOT NULL;
ALTER TABLE refunds ADD COLUMN issue_report_id uuid UNIQUE REFERENCES issue_reports(id),
  ADD CONSTRAINT refund_linked_claim_scope CHECK (issue_report_id IS NULL OR
    (reason IN ('missing_item','damaged') AND payment_id IS NOT NULL AND shop_order_id IS NOT NULL AND order_item_id IS NOT NULL));
