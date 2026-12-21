import type {
  AccountEventItem,
  AccountItem,
  CollectionLink,
  DashboardStats,
  DecryptedAccountSecret,
  HealthStatus,
  ParsedAccountCandidate,
  Supplier,
  TierStatus,
  UpgradeOrder,
  UpgradePortalItem,
  WorkflowStage,
} from '../../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || `请求失败 (${res.status})`));
  }
  return data as T;
}

export const api = {
  getDashboard: () => request<{ stats: DashboardStats }>('/api/dashboard'),

  getSuppliers: () => request<{ suppliers: Supplier[] }>('/api/suppliers'),
  createSupplier: (payload: { name: string; code?: string; contact?: string; remark?: string }) =>
    request<{ supplier: Supplier }>('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLinks: () => request<{ links: CollectionLink[] }>('/api/links'),
  createLink: (payload: {
    supplier_id: string;
    buyer_name: string;
    provider_code: string;
    batch_name: string;
    expected_count?: number;
    auto_deliver?: boolean;
    expires_in_hours?: number | null;
  }) =>
    request<{ link: CollectionLink }>('/api/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateLink: (
    id: string,
    payload: {
      status?: string;
      auto_deliver?: boolean;
      supplier_id?: string;
      buyer_name?: string;
      batch_name?: string;
      expected_count?: number;
      sync_accounts?: boolean;
    }
  ) =>
    request<{ link: CollectionLink }>(`/api/links/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteLink: (id: string) => request<{ ok: boolean }>(`/api/links/${id}`, { method: 'DELETE' }),

  // Upgrade Supplier Orders
  getUpgradeOrders: () => request<{ orders: UpgradeOrder[] }>('/api/upgrade-orders'),
  createUpgradeOrder: (payload: {
    accountIds: string[];
    recharge_supplier_id: string;
    buyer_name: string;
    title: string;
    expires_in_hours?: number | null;
  }) =>
    request<{ order: UpgradeOrder }>('/api/upgrade-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUpgradeOrder: (id: string, payload: { status?: string; title?: string }) =>
    request<{ order: UpgradeOrder }>(`/api/upgrade-orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Public Upgrade Supplier Portal
  getUpgradePortal: (token: string) =>
    request<{
      order: {
        id: string;
        title: string;
        buyer_name: string;
        recharge_supplier_name: string;
        status: string;
        expires_at: string | null;
        created_at: string;
      };
      items: UpgradePortalItem[];
    }>(`/api/upgrade/${token}`),

  updateUpgradeItemStatus: (
    token: string,
    accountId: string,
    payload: { health_status?: HealthStatus; tier_status?: TierStatus; note?: string }
  ) =>
    request<{ ok: boolean }>(`/api/upgrade/${token}/accounts/${accountId}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyUpgradeItem: (token: string, accountId: string) =>
    request<{ ok: boolean; result: Record<string, unknown> }>(
      `/api/upgrade/${token}/accounts/${accountId}/verify`,
      { method: 'POST' }
    ),

  // Public Supplier Collection Portal
  getCollectChannel: (token: string) =>
    request<{
      channel: {
        batch_name: string;
        buyer_name: string;
        supplier_name: string;
        supplier_code: string;
        provider_code: string;
        expected_count: number;
        submitted_count: number;
        expires_at: string | null;
      };
      history: Array<{
        id: string;
        account_plain_masked: string;
        rt_masked: string;
        has_password: boolean;
        has_totp: boolean;
        status: AccountItem['status'];
        tier_status?: TierStatus;
        health_status?: HealthStatus;
        parse_source: 'regex' | 'workers_ai' | 'manual';
        created_at: string;
      }>;
    }>(`/api/collect/${token}`),

  parseCollectText: (token: string, rawText: string, forceAi = false) =>
    request<{
      items: ParsedAccountCandidate[];
      stats: {
        total: number;
        regexCount: number;
        aiCount: number;
        aiUsed: boolean;
        aiNote?: string;
        duplicateCount: number;
        warningCount: number;
      };
    }>(`/api/collect/${token}/parse`, {
      method: 'POST',
      body: JSON.stringify({ rawText, forceAi }),
    }),

  submitCollectItems: (
    token: string,
    items: Array<{
      account: string;
      password: string;
      totp_secret: string;
      refresh_token: string;
      parse_source: 'regex' | 'workers_ai' | 'manual';
    }>
  ) =>
    request<{
      ok: boolean;
      inserted: number;
      skippedDuplicates: number;
      skippedInvalid: number;
      batchName: string;
    }>(`/api/collect/${token}/submit`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  // Accounts Vault
  getAccounts: (params?: { view?: string; link_id?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.view) qs.set('view', params.view);
    if (params?.link_id) qs.set('link_id', params.link_id);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ accounts: AccountItem[] }>(`/api/accounts${suffix}`);
  },
  getAccountEvents: (id: string) =>
    request<{ events: AccountEventItem[] }>(`/api/accounts/${id}/events`),
  revealAccount: (id: string) =>
    request<{ secret: DecryptedAccountSecret }>(`/api/accounts/${id}/reveal`),
  updateAccount: (
    id: string,
    payload: { account?: string; password?: string; totp_secret?: string; refresh_token?: string }
  ) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),

  verifyChunk: (accountIds: string[]) =>
    request<{
      ok: boolean;
      results: Array<{ id: string; status: string; summary: Record<string, unknown> }>;
    }>('/api/accounts/verify-chunk', {
      method: 'POST',
      body: JSON.stringify({ accountIds }),
    }),

  markDelivered: (payload: { accountIds: string[]; delivered_to: string; note?: string }) =>
    request<{ ok: boolean; count: number }>('/api/accounts/mark-delivered', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateLifecycle: (payload: {
    accountIds: string[];
    tier_status?: TierStatus;
    health_status?: HealthStatus;
    workflow_stage?: WorkflowStage;
    delivered_to?: string;
    note?: string;
  }) =>
    request<{ ok: boolean; count: number }>('/api/accounts/update-lifecycle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Configs
  getConfigs: () => request<{ configs: Record<string, Record<string, unknown>> }>('/api/configs'),
  updateConfig: (key: string, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/configs/${key}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
