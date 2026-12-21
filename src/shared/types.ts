export type AccountStatus =
  | 'pending_verify'
  | 'verified'
  | 'rt_invalid'
  | 'model_invalid'
  | 'delivered'
  | 'delivery_failed';

export type LinkStatus = 'active' | 'disabled' | 'expired';

export interface Supplier {
  id: string;
  name: string;
  code: string;
  contact: string;
  remark: string;
  created_at: string;
}

export interface CollectionLink {
  id: string;
  token: string;
  supplier_id: string;
  supplier_name?: string;
  supplier_code?: string;
  buyer_name: string;
  provider_code: string;
  batch_name: string;
  expected_count: number;
  auto_deliver: number;
  status: LinkStatus;
  expires_at: string | null;
  submitted_count: number;
  verified_count?: number;
  delivered_count?: number;
  created_at: string;
}

export interface ParsedAccountCandidate {
  id: string;
  account: string;
  password: string;
  totp_secret: string;
  refresh_token: string;
  parse_source: 'regex' | 'workers_ai' | 'manual';
  confidence: number;
  warnings: string[];
  is_duplicate?: boolean;
  duplicate_reason?: string;
}

export interface AccountItem {
  id: string;
  link_id: string | null;
  batch_name?: string;
  supplier_id: string | null;
  supplier_name?: string;
  buyer_name: string;
  provider_code: string;
  account_plain_masked: string;
  rt_masked: string;
  has_password: boolean;
  has_totp: boolean;
  status: AccountStatus;
  parse_source: 'regex' | 'workers_ai' | 'manual';
  verify_summary: Record<string, unknown>;
  delivery_receipt: Record<string, unknown>;
  verified_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DecryptedAccountSecret {
  id: string;
  account: string;
  password: string;
  totp_secret: string;
  refresh_token: string;
}

export interface DashboardStats {
  total_accounts: number;
  today_accounts: number;
  pending_verify: number;
  verified_count: number;
  invalid_count: number;
  delivered_count: number;
  active_links: number;
}
