import type { Env } from '../env';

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
  tierId?: string;
  tierName?: string;
  regionCode?: string;
  defaultModel?: string;
  availableModels?: string[];
  quotaGroups?: Array<{
    name: string;
    buckets: Array<{ window: string; remainingPct: number; resetTime: string }>;
  }>;
  tierInfo?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProviderAdapter {
  readonly code: string;
  readonly displayName: string;
  refreshToken(rt: string, config: ProviderConfig, env: Env): Promise<RefreshResult>;
  probeHighTierModel(accessToken: string, config: ProviderConfig, env: Env): Promise<ProbeResult>;
}

const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_AGY_CLIENT_ID =
  '1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com';

const CLOUDCODE_DAILY = 'https://daily-cloudcode-pa.googleapis.com';
const CLOUDCODE_SANDBOX = 'https://daily-cloudcode-pa.sandbox.googleapis.com';
const CLOUDCODE_PROD = 'https://cloudcode-pa.googleapis.com';

const CLOUDCODE_HOSTS: Record<string, string[]> = {
  loadCodeAssist: [CLOUDCODE_DAILY, CLOUDCODE_SANDBOX, CLOUDCODE_PROD],
  fetchUserInfo: [CLOUDCODE_DAILY, CLOUDCODE_PROD],
  retrieveUserQuotaSummary: [CLOUDCODE_DAILY, CLOUDCODE_SANDBOX],
  fetchAvailableModels: [CLOUDCODE_DAILY, CLOUDCODE_SANDBOX],
};

const AGY_USER_AGENT =
  'antigravity/cli/1.5.18 (aidev_client; os_type=windows; arch=amd64; cl=1030252320; auth_method=consumer)';

const TRY_NEXT_HOST = new Set([404, 408, 429, 500, 502, 503, 504]);

const REGION_REFUSAL_RE = /not (?:currently )?available in your location|unsupported_location/i;
const BANNED_REFUSAL_RE =
  /tos_violation|violation of terms of service|service has been disabled|account (?:has been )?suspended|account is disabled/i;
const VALIDATION_REFUSAL_RE = /validation_required|verify your account|not eligible|ineligible/i;
const VERIFY_URL_RE = /https:\/\/accounts\.google\.com\/[^\s"'\\]+/;

function detectRefusal(text: string): { code: string; message: string } | null {
  if (REGION_REFUSAL_RE.test(text)) {
    return { code: 'UNSUPPORTED_REGION', message: '账号所在地区暂不支持 Antigravity 服务' };
  }
  if (BANNED_REFUSAL_RE.test(text)) {
    return { code: 'BANNED', message: '账号已被封禁或违反服务条款 (TOS_VIOLATION)' };
  }
  if (VALIDATION_REFUSAL_RE.test(text)) {
    const urlMatch = text.match(VERIFY_URL_RE);
    return {
      code: 'INELIGIBLE',
      message: urlMatch ? `账号需要验证资格: ${urlMatch[0]}` : '账号无使用资格或需要人工验证',
    };
  }
  return null;
}

async function callCloudCode(
  accessToken: string,
  method: keyof typeof CLOUDCODE_HOSTS,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; text: string; json: Record<string, unknown> | null }> {
  const hosts = CLOUDCODE_HOSTS[method];
  let lastRes: { ok: boolean; status: number; text: string; json: Record<string, unknown> | null } = {
    ok: false,
    status: 0,
    text: 'Cloud Code unreachable',
    json: null,
  };

  for (const host of hosts) {
    try {
      const res = await fetch(`${host}/v1internal:${method}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'User-Agent': AGY_USER_AGENT,
        },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      let json: Record<string, unknown> | null = null;
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = null;
      }
      lastRes = { ok: res.ok, status: res.status, text, json };
      if (!TRY_NEXT_HOST.has(res.status)) {
        return lastRes;
      }
    } catch (err) {
      lastRes = {
        ok: false,
        status: 0,
        text: err instanceof Error ? err.message : 'Network error',
        json: null,
      };
    }
  }
  return lastRes;
}

function parseTier(assist: Record<string, unknown> | null): { tierId: string; tierName: string } {
  if (!assist) return { tierId: '', tierName: '' };
  for (const key of ['paidTier', 'currentTier'] as const) {
    const t = assist[key] as Record<string, unknown> | undefined;
    if (t && typeof t === 'object') {
      const id = typeof t.id === 'string' ? t.id.trim() : '';
      const name = typeof t.name === 'string' ? t.name.trim() : '';
      if (id || name) return { tierId: id, tierName: name };
    }
  }
  return { tierId: '', tierName: '' };
}

function parseQuotaGroups(summary: Record<string, unknown> | null) {
  const groups = Array.isArray(summary?.groups) ? summary.groups : [];
  return groups
    .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
    .map((g) => {
      const buckets = Array.isArray(g.buckets) ? g.buckets : [];
      return {
        name: String(g.displayName || 'Unknown'),
        buckets: buckets
          .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
          .map((b) => ({
            window: String(b.window || ''),
            remainingPct: Math.round(
              (typeof b.remainingFraction === 'number' ? b.remainingFraction : 0) * 100
            ),
            resetTime: String(b.resetTime || ''),
          })),
      };
    });
}

function parseAgentModels(payload: Record<string, unknown> | null): {
  defaultModel: string;
  models: string[];
} {
  if (!payload) return { defaultModel: '', models: [] };
  const defaultModel =
    typeof payload.defaultAgentModelId === 'string' ? payload.defaultAgentModelId : '';
  const modelsMap =
    payload.models && typeof payload.models === 'object'
      ? (payload.models as Record<string, Record<string, unknown>>)
      : {};
  const sorts = Array.isArray(payload.agentModelSorts) ? payload.agentModelSorts : [];
  const ids: string[] = [];
  for (const s of sorts) {
    const groups = Array.isArray((s as Record<string, unknown>)?.groups)
      ? ((s as Record<string, unknown>).groups as Array<Record<string, unknown>>)
      : [];
    for (const g of groups) {
      const mIds = Array.isArray(g?.modelIds) ? (g.modelIds as string[]) : [];
      for (const id of mIds) {
        if (typeof id === 'string' && !ids.includes(id)) ids.push(id);
      }
    }
  }
  const names = ids
    .map((id) => {
      const disp = modelsMap[id]?.displayName;
      return typeof disp === 'string' && disp.trim() ? disp.trim() : id;
    })
    .filter(Boolean);
  return { defaultModel, models: names };
}

/**
 * Antigravity RT Provider Adapter (aligned with agy-tools-win google_api.py + cloudcode.py)
 */
export const AntigravityAdapter: ProviderAdapter = {
  code: 'antigravity',
  displayName: '反重力 RT (Antigravity)',

  async refreshToken(rt: string, config: ProviderConfig, env: Env): Promise<RefreshResult> {
    const start = Date.now();
    const tokenUrl = config.tokenUrl?.trim() || DEFAULT_TOKEN_URL;
    const clientId =
      config.clientId?.trim() || env.AGY_OAUTH_CLIENT_ID?.trim() || DEFAULT_AGY_CLIENT_ID;
    const clientSecret = config.clientSecret?.trim() || env.AGY_OAUTH_CLIENT_SECRET?.trim() || '';

    if (!clientSecret) {
      return {
        valid: false,
        latencyMs: Date.now() - start,
        errorCode: 'CONFIG_INCOMPLETE',
        errorMessage:
          '缺少 OAuth Client Secret（请在 Workers Secret 配置 AGY_OAUTH_CLIENT_SECRET 或在系统设置中填写）',
      };
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: rt,
        client_id: clientId,
        client_secret: clientSecret,
      });

      const res = await fetch(tokenUrl, {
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
          errorMessage: String(
            data.error_description || data.message || 'RT 已失效或被撤销 (invalid_grant)'
          ),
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
    const modelTested = config.probeModel || 'Cloud Code (Antigravity)';

    // 1. loadCodeAssist: tier, project, eligibility
    const loaded = await callCloudCode(accessToken, 'loadCodeAssist', {
      metadata: { ideType: 'ANTIGRAVITY' },
    });
    if (!loaded.ok) {
      const refusal = detectRefusal(loaded.text);
      return {
        available: false,
        modelTested,
        latencyMs: Date.now() - start,
        errorCode: refusal?.code || `HTTP_${loaded.status}`,
        errorMessage: refusal?.message || `loadCodeAssist 返回 HTTP ${loaded.status}`,
      };
    }

    const { tierId, tierName } = parseTier(loaded.json);
    const project =
      typeof loaded.json?.cloudaicompanionProject === 'string'
        ? loaded.json.cloudaicompanionProject
        : undefined;

    if (loaded.json?.ineligibleTiers) {
      const refusal = detectRefusal(JSON.stringify(loaded.json.ineligibleTiers));
      if (refusal || !tierId) {
        return {
          available: false,
          modelTested,
          tierId,
          tierName,
          latencyMs: Date.now() - start,
          errorCode: refusal?.code || 'INELIGIBLE',
          errorMessage: refusal?.message || '账号当前无 Antigravity 使用资格',
        };
      }
    }

    const projectPayload = project ? { project } : {};

    // 2. Parallel: fetchUserInfo + retrieveUserQuotaSummary + fetchAvailableModels
    const [infoRes, quotaRes, modelsRes] = await Promise.all([
      callCloudCode(accessToken, 'fetchUserInfo', projectPayload),
      callCloudCode(accessToken, 'retrieveUserQuotaSummary', projectPayload),
      callCloudCode(accessToken, 'fetchAvailableModels', projectPayload),
    ]);

    const regionCode =
      infoRes.ok && typeof infoRes.json?.regionCode === 'string' ? infoRes.json.regionCode : '';

    if (!quotaRes.ok) {
      const refusal = detectRefusal(quotaRes.text);
      return {
        available: false,
        modelTested,
        tierId,
        tierName,
        regionCode,
        latencyMs: Date.now() - start,
        errorCode: refusal?.code || `HTTP_${quotaRes.status}`,
        errorMessage: refusal?.message || `查询额度失败 (HTTP ${quotaRes.status})`,
      };
    }

    if (!modelsRes.ok) {
      const refusal = detectRefusal(modelsRes.text);
      if (refusal || modelsRes.status === 403) {
        return {
          available: false,
          modelTested,
          tierId,
          tierName,
          regionCode,
          latencyMs: Date.now() - start,
          errorCode: refusal?.code || 'FORBIDDEN',
          errorMessage: refusal?.message || '高阶模型列表访问被拒绝 (403)',
        };
      }
    }

    const quotaGroups = parseQuotaGroups(quotaRes.json);
    const { defaultModel, models } = parseAgentModels(modelsRes.json);
    const latencyMs = Date.now() - start;

    const quotaBrief = quotaGroups
      .map((g) => {
        const minPct = g.buckets.length ? Math.min(...g.buckets.map((b) => b.remainingPct)) : 0;
        return `${g.name} ${minPct}%`;
      })
      .join(' · ');

    const tierLabel = tierName || tierId || 'Standard';
    return {
      available: true,
      modelTested: defaultModel || modelTested,
      latencyMs,
      tierId,
      tierName,
      regionCode,
      defaultModel,
      availableModels: models,
      quotaGroups,
      tierInfo: `${tierLabel}${regionCode ? ` (${regionCode})` : ''}${quotaBrief ? ` · ${quotaBrief}` : ''} · 可用模型 ${models.length} 个`,
    };
  },
};

const registry: Record<string, ProviderAdapter> = {
  [AntigravityAdapter.code]: AntigravityAdapter,
};

export function getProviderAdapter(code: string): ProviderAdapter {
  return registry[code] || AntigravityAdapter;
}
