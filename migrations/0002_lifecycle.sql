-- 0002_lifecycle.sql: 3-dimensional account lifecycle + Upgrade Supplier Orders & Event Timeline

ALTER TABLE accounts ADD COLUMN tier_status TEXT NOT NULL DEFAULT 'unknown'; -- unknown | free | pro | ultra
ALTER TABLE accounts ADD COLUMN health_status TEXT NOT NULL DEFAULT 'pending_verify'; -- pending_verify | normal | rt_invalid | captcha_1 | captcha_2 | banned | unbanned | unsupported_region
ALTER TABLE accounts ADD COLUMN workflow_stage TEXT NOT NULL DEFAULT 'in_stock'; -- in_stock | recharging | delivered | returned
ALTER TABLE accounts ADD COLUMN recharge_supplier_id TEXT DEFAULT NULL;
ALTER TABLE accounts ADD COLUMN recharge_order_id TEXT DEFAULT NULL;
ALTER TABLE accounts ADD COLUMN recharge_dispatched_at TEXT DEFAULT NULL;
ALTER TABLE accounts ADD COLUMN recharged_at TEXT DEFAULT NULL;
ALTER TABLE accounts ADD COLUMN upgrade_note TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN delivered_to TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN captcha_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS upgrade_orders (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  recharge_supplier_id TEXT NOT NULL,
  buyer_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active | completed | disabled
  expires_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (recharge_supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE IF NOT EXISTS account_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  event_type TEXT NOT NULL, -- imported | verified | dispatch_recharge | upgrade_feedback | recharged_ultra | delivered | status_change | link_sync
  actor TEXT NOT NULL DEFAULT 'buyer',
  from_state TEXT DEFAULT '',
  to_state TEXT DEFAULT '',
  note TEXT DEFAULT '',
  meta_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_accounts_tier ON accounts(tier_status);
CREATE INDEX IF NOT EXISTS idx_accounts_health ON accounts(health_status);
CREATE INDEX IF NOT EXISTS idx_accounts_stage ON accounts(workflow_stage);
CREATE INDEX IF NOT EXISTS idx_accounts_recharge_sup ON accounts(recharge_supplier_id);
CREATE INDEX IF NOT EXISTS idx_accounts_recharge_ord ON accounts(recharge_order_id);
CREATE INDEX IF NOT EXISTS idx_upgrade_orders_token ON upgrade_orders(token);
CREATE INDEX IF NOT EXISTS idx_account_events_acc ON account_events(account_id, created_at DESC);

-- Backfill existing rows from legacy status
UPDATE accounts SET health_status = 'normal' WHERE status = 'verified';
UPDATE accounts SET health_status = 'rt_invalid' WHERE status = 'rt_invalid';
UPDATE accounts SET health_status = 'normal', workflow_stage = 'delivered' WHERE status = 'delivered';
