export type AccountStatus =
  | 'pending_verify'
  | 'verified'
  | 'rt_invalid'
  | 'model_invalid'
  | 'delivered'
  | 'delivery_failed';

export type TierStatus = 'unknown' | 'free' | 'pro' | 'ultra';

export type HealthStatus =
  | 'pending_verify'
  | 'normal'
  | 'rt_invalid'
  | 'captcha_1'
  | 'captcha_2'
  | 'banned'
  | 'unbanned'
  | 'unsupported_region';

export type WorkflowStage = 'in_stock' | 'recharging' | 'delivered' | 'returned';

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

export interface UpgradeOrder {
  id: string;
  token: string;
  recharge_supplier_id: string;
  recharge_supplier_name?: string;
  buyer_name: string;
  title: string;
  status: 'active' | 'completed' | 'disabled';
  expires_at: string | null;
  total_count: number;
  upgraded_count: number;
  risk_count: number;
  created_at: string;
}

export interface UpgradePortalItem {
  id: string;
  account: string;
  password: string;
  totp_secret: string;
  rt_masked: string;
  tier_status: TierStatus;
  health_status: HealthStatus;
  workflow_stage: WorkflowStage;
  upgrade_note: string;
  verify_summary: Record<string, unknown>;
  recharged_at: string | null;
  updated_at: string;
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
  tier_status: TierStatus;
  health_status: HealthStatus;
  workflow_stage: WorkflowStage;
  recharge_supplier_id: string | null;
  recharge_supplier_name?: string | null;
  recharge_order_id: string | null;
  recharge_dispatched_at: string | null;
  recharged_at: string | null;
  upgrade_note: string;
  delivered_to: string;
  captcha_count: number;
  parse_source: 'regex' | 'workers_ai' | 'manual';
  verify_summary: Record<string, unknown>;
  delivery_receipt: Record<string, unknown>;
  verified_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountEventItem {
  id: string;
  account_id: string;
  event_type: string;
  actor: string;
  from_state: string;
  to_state: string;
  note: string;
  meta: Record<string, unknown>;
  created_at: string;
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
  free_in_stock: number;
  recharging_count: number;
  ultra_ready: number;
  delivered_count: number;
  risk_count: number;
  active_links: number;
}
