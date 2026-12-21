-- 0001_init.sql: AccountHub Procurement & Delivery Core Schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  contact TEXT DEFAULT '',
  remark TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collection_links (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  supplier_id TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  provider_code TEXT NOT NULL DEFAULT 'antigravity',
  batch_name TEXT NOT NULL,
  expected_count INTEGER DEFAULT 0,
  auto_deliver INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', -- active | disabled | expired
  expires_at TEXT,
  submitted_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  link_id TEXT,
  supplier_id TEXT,
  buyer_name TEXT NOT NULL DEFAULT '',
  provider_code TEXT NOT NULL DEFAULT 'antigravity',
  account_plain_masked TEXT NOT NULL,
  account_enc TEXT NOT NULL,
  account_hash TEXT NOT NULL UNIQUE,
  password_enc TEXT NOT NULL DEFAULT '',
  totp_secret_enc TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT NOT NULL,
  rt_masked TEXT NOT NULL,
  rt_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending_verify', -- pending_verify | verified | rt_invalid | model_invalid | delivered | delivery_failed
  parse_source TEXT NOT NULL DEFAULT 'regex', -- regex | workers_ai | manual
  verify_summary_json TEXT DEFAULT '{}',
  delivery_receipt_json TEXT DEFAULT '{}',
  verified_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (link_id) REFERENCES collection_links(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);

CREATE TABLE IF NOT EXISTS verification_logs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  stage TEXT NOT NULL, -- rt_refresh | high_model_probe
  success INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error_code TEXT DEFAULT '',
  detail_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS system_configs (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL DEFAULT 'buyer',
  action TEXT NOT NULL,
  target_id TEXT DEFAULT '',
  detail_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_links_token ON collection_links(token);
CREATE INDEX IF NOT EXISTS idx_links_supplier ON collection_links(supplier_id);
CREATE INDEX IF NOT EXISTS idx_accounts_link ON accounts(link_id);
CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status);
CREATE INDEX IF NOT EXISTS idx_accounts_provider ON accounts(provider_code);
CREATE INDEX IF NOT EXISTS idx_verify_logs_account ON verification_logs(account_id);

-- Seed default supplier & initial platform configs
INSERT OR IGNORE INTO suppliers (id, name, code, contact, remark)
VALUES ('sup_default_01', '默认测试供应商', 'SUP-TEST-01', 'TG @test_supplier', '首期反重力 RT 测试通道');

INSERT OR IGNORE INTO system_configs (key, value_json)
VALUES
  ('provider_antigravity', '{"code":"antigravity","displayName":"反重力 RT (Antigravity)","tokenUrl":"https://oauth2.googleapis.com/token","clientId":"","clientSecret":"","probeModel":"gemini-2.5-pro","probeUrl":"","enabled":true}'),
  ('consumer_platform', '{"name":"使用端默认平台","loginUrl":"","username":"","passwordEnc":"","tokenField":"data.token","authHeader":"Authorization","authPrefix":"Bearer ","deliverUrl":"","batchMode":true,"jsonTemplate":"{\\n  \\"source\\": \\"procurement\\",\\n  \\"batch\\": \\"{{batch_name}}\\",\\n  \\"accounts\\": [\\n    {\\n      \\"email\\": \\"{{account}}\\",\\n      \\"password\\": \\"{{password}}\\",\\n      \\"totp\\": \\"{{totp_secret}}\\",\\n      \\"refresh_token\\": \\"{{refresh_token}}\\"\\n    }\\n  ]\\n}"}'),
  ('ai_parser', '{"enabled":true,"model":"@cf/meta/llama-3.1-8b-instruct-fast","maxLinesPerRequest":300}');
