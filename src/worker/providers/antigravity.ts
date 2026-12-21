export interface ProviderConfig {
  code: string;
  displayName: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  probeModel: string;
  probeUrl: string;
  enabled: boolean;
}

export interface RefreshResult {
  valid: boolean;
  accessToken?: string;
  newRefreshToken?: string;
  expiresIn?: number;
  latencyMs: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProbeResult {
  available: boolean;
  skipped?: boolean;
  modelTested: string;
  latencyMs: number;
  tierInfo?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProviderAdapter {
  readonly code: string;
  readonly displayName: string;
  refreshToken(rt: string, config: ProviderConfig): Promise<RefreshResult>;
  probeHighTierModel(accessToken: string, config: ProviderConfig): Promise<ProbeResult>;
}

/**
 * Antigravity RT (Google OAuth Refresh Token) Provider Adapter
 * Phase 1 default provider; future providers can implement ProviderAdapter and register below.
 */
export const AntigravityAdapter: ProviderAdapter = {
  code: 'antigravity',
  displayName: '反重力 RT (Antigravity)',

  async refreshToken(rt: string, config: ProviderConfig): Promise<RefreshResult> {
    const start = Date.now();
    if (!config.tokenUrl || !config.clientId) {
      return {
        valid: false,
        latencyMs: Date.now() - start,
        errorCode: 'CONFIG_INCOMPLETE',
        errorMessage: '请先在「系统设置 → 反重力 RT 验证」中配置 Client ID / Token URL',
      };
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: rt,
        client_id: config.clientId,
      });
      if (config.clientSecret) {
        body.set('client_secret', config.clientSecret);
      }

      const res = await fetch(config.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      const latencyMs = Date.now() - start;
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

      if (!res.ok || !data.access_token) {
        return {
          valid: false,
          latencyMs,
          errorCode: String(data.error || `HTTP_${res.status}`),
          errorMessage: String(data.error_description || data.message || 'RT 换取 Access Token 失败'),
        };
      }

      return {
        valid: true,
        accessToken: String(data.access_token),
        newRefreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
        expiresIn: typeof data.expires_in === 'number' ? data.expires_in : undefined,
        latencyMs,
      };
    } catch (err) {
      return {
        valid: false,
        latencyMs: Date.now() - start,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : '网络请求异常',
      };
    }
  },

  async probeHighTierModel(accessToken: string, config: ProviderConfig): Promise<ProbeResult> {
    const start = Date.now();
    const modelTested = config.probeModel || 'gemini-2.5-pro';

    if (!config.probeUrl) {
      return {
        available: true,
        skipped: true,
        modelTested,
        latencyMs: 0,
        tierInfo: '未配置高阶模型探活 URL，仅完成 RT 有效性校验',
      };
    }

    try {
      const res = await fetch(config.probeUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelTested,
          contents: [{ role: 'user', parts: [{ text: '1' }] }],
          generationConfig: { maxOutputTokens: 1 },
        }),
      });

      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          available: true,
          modelTested,
          latencyMs,
          tierInfo: `HTTP ${res.status} · 高阶模型可用`,
        };
      }

      const text = await res.text().catch(() => '');
      return {
        available: false,
        modelTested,
        latencyMs,
        errorCode: `HTTP_${res.status}`,
        errorMessage: text.slice(0, 300) || `探活返回 HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        available: false,
        modelTested,
        latencyMs: Date.now() - start,
        errorCode: 'PROBE_NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : '高阶模型探活网络异常',
      };
    }
  },
};

const registry: Record<string, ProviderAdapter> = {
  [AntigravityAdapter.code]: AntigravityAdapter,
};

export function getProviderAdapter(code: string): ProviderAdapter {
  return registry[code] || AntigravityAdapter;
}
