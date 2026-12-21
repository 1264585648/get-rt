import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env';
import {
  decryptText,
  encryptText,
  generateId,
  generateSecureToken,
  maskAccount,
  maskToken,
  sha256Hex,
} from './lib/crypto';
import { hybridParseAccounts, validateCandidate } from './lib/parser';
import { getProviderAdapter, type ProviderConfig } from './providers/antigravity';
import type { HealthStatus, ParsedAccountCandidate, TierStatus, WorkflowStage } from '../shared/types';

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', cors());

function getMasterSecret(env: Env): string {
  return env.ENCRYPTION_SECRET || 'dev-local-master-key-change-in-prod-32b';
}

async function writeAudit(
  db: D1Database,
  actor: string,
  action: string,
  targetId = '',
  detail: Record<string, unknown> = {}
) {
  await db
    .prepare(
      'INSERT INTO audit_logs (id, actor, action, target_id, detail_json) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(generateId('aud'), actor, action, targetId, JSON.stringify(detail))
    .run();
}

async function writeAccountEvent(
  db: D1Database,
  accountId: string,
  eventType: string,
  actor: string,
  fromState: string,
  toState: string,
  note = '',
  meta: Record<string, unknown> = {}
) {
  await db
    .prepare(
      `INSERT INTO account_events (id, account_id, event_type, actor, from_state, to_state, note, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateId('evt'),
      accountId,
      eventType,
      actor,
      fromState,
      toState,
      note,
      JSON.stringify(meta)
    )
    .run();
}

async function getConfig<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  const row = await db
    .prepare('SELECT value_json FROM system_configs WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

function inferTierFromProbe(tierId?: string, tierName?: string): TierStatus {
  const combined = `${tierId || ''} ${tierName || ''}`.toLowerCase();
  if (combined.includes('ultra')) return 'ultra';
  if (combined.includes('pro')) return 'pro';
  if (combined.includes('free') || combined.includes('standard') || combined.includes('legacy')) {
    return 'free';
  }
  return tierId || tierName ? 'free' : 'unknown';
}

async function verifyAccountById(env: Env, id: string, actor = 'buyer') {
  const secret = getMasterSecret(env);
  const row = await env.DB.prepare(
    `SELECT id, provider_code, refresh_token_enc, tier_status, health_status, workflow_stage, captcha_count
     FROM accounts WHERE id = ?`
  )
    .bind(id)
    .first<{
      id: string;
      provider_code: string;
      refresh_token_enc: string;
      tier_status: TierStatus;
      health_status: HealthStatus;
      workflow_stage: WorkflowStage;
      captcha_count: number;
    }>();

  if (!row) return null;

  const providerCode = row.provider_code || 'antigravity';
  const adapter = getProviderAdapter(providerCode);
  const providerCfg = await getConfig<ProviderConfig>(env.DB, `provider_${providerCode}`, {
    code: providerCode,
    displayName: adapter.displayName,
    tokenUrl: 'https://oauth2.googleapis.com/token',
    clientId: '',
    clientSecret: '',
    probeModel: 'gemini-2.5-pro',
    probeUrl: '',
    enabled: true,
  });

  const rt = await decryptText(row.refresh_token_enc, secret);

  // Stage 1: Refresh RT
  const refreshRes = await adapter.refreshToken(rt, providerCfg, env);
  await env.DB.prepare(
    `INSERT INTO verification_logs (id, account_id, stage, success, latency_ms, error_code, detail_json)
     VALUES (?, ?, 'rt_refresh', ?, ?, ?, ?)`
  )
    .bind(
      generateId('vlog'),
      id,
      refreshRes.valid ? 1 : 0,
      refreshRes.latencyMs,
      refreshRes.errorCode || '',
      JSON.stringify({
        errorMessage: refreshRes.errorMessage,
        rotated: Boolean(refreshRes.newRefreshToken),
      })
    )
    .run();

  if (!refreshRes.valid || !refreshRes.accessToken) {
    const summary = {
      stage: 'rt_refresh',
      rt_valid: false,
      latency_ms: refreshRes.latencyMs,
      error_code: refreshRes.errorCode,
      message: refreshRes.errorMessage,
    };
    const nextHealth: HealthStatus =
      refreshRes.errorCode === 'CONFIG_INCOMPLETE' || refreshRes.errorCode === 'NETWORK_ERROR'
        ? row.health_status
        : 'rt_invalid';

    await env.DB.prepare(
      `UPDATE accounts
       SET status = 'rt_invalid', health_status = ?, verify_summary_json = ?,
           verified_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(nextHealth, JSON.stringify(summary), id)
      .run();

    await writeAccountEvent(
      env.DB,
      id,
      'verified',
      actor,
      row.health_status,
      nextHealth,
      refreshRes.errorMessage || 'RT 验证失败'
    );

    return {
      id,
      status: 'rt_invalid',
      tier_status: row.tier_status,
      health_status: nextHealth,
      workflow_stage: row.workflow_stage,
      summary,
    };
  }

  // Handle RT Rotation
  if (refreshRes.newRefreshToken && refreshRes.newRefreshToken !== rt) {
    const [newRtEnc, newRtHash] = await Promise.all([
      encryptText(refreshRes.newRefreshToken, secret),
      sha256Hex(refreshRes.newRefreshToken),
    ]);
    await env.DB.prepare(
      'UPDATE accounts SET refresh_token_enc = ?, rt_masked = ?, rt_hash = ? WHERE id = ?'
    )
      .bind(newRtEnc, maskToken(refreshRes.newRefreshToken), newRtHash, id)
      .run();
  }

  // Stage 2: High-Tier Model & Cloud Code Probe
  const probeRes = await adapter.probeHighTierModel(refreshRes.accessToken, providerCfg, env);
  await env.DB.prepare(
    `INSERT INTO verification_logs (id, account_id, stage, success, latency_ms, error_code, detail_json)
     VALUES (?, ?, 'high_model_probe', ?, ?, ?, ?)`
  )
    .bind(
      generateId('vlog'),
      id,
      probeRes.available ? 1 : 0,
      probeRes.latencyMs,
      probeRes.errorCode || '',
      JSON.stringify({
        model: probeRes.modelTested,
        tierId: probeRes.tierId,
        tierName: probeRes.tierName,
        regionCode: probeRes.regionCode,
        errorMessage: probeRes.errorMessage,
      })
    )
    .run();

  const detectedTier = inferTierFromProbe(probeRes.tierId, probeRes.tierName);
  const nextTier: TierStatus = detectedTier !== 'unknown' ? detectedTier : row.tier_status;

  let nextHealth: HealthStatus = 'normal';
  let nextCaptchaCount = row.captcha_count || 0;
  if (!probeRes.available) {
    if (probeRes.errorCode === 'BANNED') {
      nextHealth = 'banned';
    } else if (probeRes.errorCode === 'UNSUPPORTED_REGION') {
      nextHealth = 'unsupported_region';
    } else if (probeRes.errorCode === 'INELIGIBLE') {
      nextCaptchaCount += 1;
      nextHealth = nextCaptchaCount >= 2 ? 'captcha_2' : 'captcha_1';
    } else {
      nextHealth = 'captcha_1';
    }
  }

  // If this account was recharging and just verified as Ultra + normal, graduate it back to in_stock!
  let nextStage: WorkflowStage = row.workflow_stage;
  let upgradedNow = false;
  if (row.workflow_stage === 'recharging' && nextTier === 'ultra' && nextHealth === 'normal') {
    nextStage = 'in_stock';
    upgradedNow = true;
  }

  const finalLegacyStatus = probeRes.available
    ? nextStage === 'delivered'
      ? 'delivered'
      : 'verified'
    : 'model_invalid';

  const summary = {
    stage: 'high_model_probe',
    rt_valid: true,
    model_available: probeRes.available,
    model_tested: probeRes.modelTested,
    tier_id: probeRes.tierId,
    tier_name: probeRes.tierName,
    region_code: probeRes.regionCode,
    default_model: probeRes.defaultModel,
    available_models: probeRes.availableModels,
    quota_groups: probeRes.quotaGroups,
    rt_latency_ms: refreshRes.latencyMs,
    probe_latency_ms: probeRes.latencyMs,
    message: probeRes.available ? probeRes.tierInfo : probeRes.errorMessage,
    error_code: probeRes.errorCode,
  };

  await env.DB.prepare(
    `UPDATE accounts
     SET status = ?, tier_status = ?, health_status = ?, workflow_stage = ?,
         captcha_count = ?, verify_summary_json = ?,
         recharged_at = CASE WHEN ? = 1 THEN datetime('now') ELSE recharged_at END,
         verified_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(
      finalLegacyStatus,
      nextTier,
      nextHealth,
      nextStage,
      nextCaptchaCount,
      JSON.stringify(summary),
      upgradedNow ? 1 : 0,
      id
    )
    .run();

  await writeAccountEvent(
    env.DB,
    id,
    upgradedNow ? 'recharged_ultra' : 'verified',
    actor,
    `${row.tier_status}/${row.health_status}`,
    `${nextTier}/${nextHealth}`,
    upgradedNow
      ? `升级 Ultra 验收通过 · ${probeRes.tierInfo || ''}`
      : probeRes.available
      ? probeRes.tierInfo || '验证通过'
      : probeRes.errorMessage || '探测失败'
  );

  return {
    id,
    status: finalLegacyStatus,
    tier_status: nextTier,
    health_status: nextHealth,
    workflow_stage: nextStage,
    upgraded_now: upgradedNow,
    summary,
  };
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'account-hub', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Dashboard KPIs
// ---------------------------------------------------------------------------
app.get('/api/dashboard', async (c) => {
  const db = c.env.DB;
  const stats = await db
    .prepare(
      `SELECT
        COUNT(*) AS total_accounts,
        SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today_accounts,
        SUM(CASE WHEN health_status = 'pending_verify' THEN 1 ELSE 0 END) AS pending_verify,
        SUM(CASE WHEN workflow_stage = 'in_stock' AND tier_status IN ('free', 'unknown') AND health_status IN ('normal', 'unbanned') THEN 1 ELSE 0 END) AS free_in_stock,
        SUM(CASE WHEN workflow_stage = 'recharging' THEN 1 ELSE 0 END) AS recharging_count,
        SUM(CASE WHEN workflow_stage = 'in_stock' AND tier_status = 'ultra' AND health_status IN ('normal', 'unbanned') THEN 1 ELSE 0 END) AS ultra_ready,
        SUM(CASE WHEN workflow_stage = 'delivered' THEN 1 ELSE 0 END) AS delivered_count,
        SUM(CASE WHEN health_status IN ('rt_invalid', 'captcha_1', 'captcha_2', 'banned', 'unbanned', 'unsupported_region') THEN 1 ELSE 0 END) AS risk_count
      FROM accounts`
    )
    .first<Record<string, number>>();

  const linksRow = await db
    .prepare(
      `SELECT COUNT(*) AS active_links FROM collection_links
       WHERE status = 'active' AND (expires_at IS NULL OR expires_at > datetime('now'))`
    )
    .first<{ active_links: number }>();

  return c.json({
    stats: {
      total_accounts: stats?.total_accounts ?? 0,
      today_accounts: stats?.today_accounts ?? 0,
      pending_verify: stats?.pending_verify ?? 0,
      free_in_stock: stats?.free_in_stock ?? 0,
      recharging_count: stats?.recharging_count ?? 0,
      ultra_ready: stats?.ultra_ready ?? 0,
      delivered_count: stats?.delivered_count ?? 0,
      risk_count: stats?.risk_count ?? 0,
      active_links: linksRow?.active_links ?? 0,
    },
  });
});

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------
app.get('/api/suppliers', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM suppliers ORDER BY created_at DESC'
  ).all();
  return c.json({ suppliers: results });
});

app.post('/api/suppliers', async (c) => {
  const body = (await c.req.json()) as {
    name?: string;
    code?: string;
    contact?: string;
    remark?: string;
  };
  const name = (body.name || '').trim();
  if (!name) return c.json({ error: '供应商名称不能为空' }, 400);

  const id = generateId('sup');
  const code =
    (body.code || '').trim().toUpperCase() ||
    `SUP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  try {
    await c.env.DB.prepare(
      'INSERT INTO suppliers (id, name, code, contact, remark) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(id, name, code, (body.contact || '').trim(), (body.remark || '').trim())
      .run();
    const created = await c.env.DB.prepare('SELECT * FROM suppliers WHERE id = ?')
      .bind(id)
      .first();
    return c.json({ supplier: created }, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '创建供应商失败（编码可能重复）' },
      400
    );
  }
});

// ---------------------------------------------------------------------------
// Collection Links (Create, List, Edit Buyer/Supplier, Toggle, Delete)
// ---------------------------------------------------------------------------
app.get('/api/links', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT
      l.*,
      s.name AS supplier_name,
      s.code AS supplier_code,
      (SELECT COUNT(*) FROM accounts a WHERE a.link_id = l.id AND a.health_status = 'normal') AS verified_count,
      (SELECT COUNT(*) FROM accounts a WHERE a.link_id = l.id AND a.workflow_stage = 'delivered') AS delivered_count
    FROM collection_links l
    LEFT JOIN suppliers s ON s.id = l.supplier_id
    ORDER BY l.created_at DESC`
  ).all();

  const now = new Date().toISOString();
  const links = (results as Array<Record<string, unknown>>).map((row) => {
    const expiresAt = row.expires_at as string | null;
    const effectiveStatus =
      row.status === 'active' && expiresAt && expiresAt < now ? 'expired' : row.status;
    return { ...row, status: effectiveStatus };
  });

  return c.json({ links });
});

app.post('/api/links', async (c) => {
  const body = (await c.req.json()) as {
    supplier_id?: string;
    buyer_name?: string;
    provider_code?: string;
    batch_name?: string;
    expected_count?: number;
    auto_deliver?: boolean;
    expires_in_hours?: number | null;
  };

  const supplierId = (body.supplier_id || '').trim();
  const buyerName = (body.buyer_name || '').trim();
  const batchName = (body.batch_name || '').trim();
  if (!supplierId || !buyerName || !batchName) {
    return c.json({ error: '请填写采购人、供应商和批次名称' }, 400);
  }

  const id = generateId('lnk');
  const token = generateSecureToken(24);
  const providerCode = (body.provider_code || 'antigravity').trim();
  const expectedCount = Number(body.expected_count || 0);
  const autoDeliver = body.auto_deliver ? 1 : 0;

  let expiresAt: string | null = null;
  if (body.expires_in_hours && body.expires_in_hours > 0) {
    expiresAt = new Date(Date.now() + body.expires_in_hours * 3600 * 1000).toISOString();
  }

  await c.env.DB.prepare(
    `INSERT INTO collection_links
      (id, token, supplier_id, buyer_name, provider_code, batch_name, expected_count, auto_deliver, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
  )
    .bind(
      id,
      token,
      supplierId,
      buyerName,
      providerCode,
      batchName,
      expectedCount,
      autoDeliver,
      expiresAt
    )
    .run();

  await writeAudit(c.env.DB, buyerName, 'create_link', id, { batchName, supplierId, providerCode });

  const link = await c.env.DB.prepare(
    `SELECT l.*, s.name AS supplier_name, s.code AS supplier_code
     FROM collection_links l LEFT JOIN suppliers s ON s.id = l.supplier_id
     WHERE l.id = ?`
  )
    .bind(id)
    .first();

  return c.json({ link }, 201);
});

app.patch('/api/links/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as {
    status?: string;
    auto_deliver?: boolean;
    supplier_id?: string;
    buyer_name?: string;
    batch_name?: string;
    expected_count?: number;
    sync_accounts?: boolean;
  };

  const existing = await c.env.DB.prepare('SELECT * FROM collection_links WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: '采集链接不存在' }, 404);

  const nextSupplierId = body.supplier_id?.trim() || String(existing.supplier_id);
  const nextBuyerName = body.buyer_name?.trim() || String(existing.buyer_name);
  const nextBatchName = body.batch_name?.trim() || String(existing.batch_name);
  const nextExpected =
    typeof body.expected_count === 'number' ? body.expected_count : Number(existing.expected_count);
  const nextStatus =
    body.status && ['active', 'disabled'].includes(body.status)
      ? body.status
      : String(existing.status);
  const nextAutoDeliver =
    typeof body.auto_deliver === 'boolean'
      ? body.auto_deliver
        ? 1
        : 0
      : Number(existing.auto_deliver);

  await c.env.DB.prepare(
    `UPDATE collection_links
     SET supplier_id = ?, buyer_name = ?, batch_name = ?, expected_count = ?, status = ?, auto_deliver = ?
     WHERE id = ?`
  )
    .bind(nextSupplierId, nextBuyerName, nextBatchName, nextExpected, nextStatus, nextAutoDeliver, id)
    .run();

  if (body.sync_accounts) {
    await c.env.DB.prepare(
      `UPDATE accounts SET supplier_id = ?, buyer_name = ?, updated_at = datetime('now') WHERE link_id = ?`
    )
      .bind(nextSupplierId, nextBuyerName, id)
      .run();
  }

  await writeAudit(c.env.DB, nextBuyerName, 'update_link', id, {
    supplier_id: nextSupplierId,
    buyer_name: nextBuyerName,
    batch_name: nextBatchName,
    sync_accounts: Boolean(body.sync_accounts),
  });

  const updated = await c.env.DB.prepare(
    `SELECT l.*, s.name AS supplier_name, s.code AS supplier_code
     FROM collection_links l LEFT JOIN suppliers s ON s.id = l.supplier_id
     WHERE l.id = ?`
  )
    .bind(id)
    .first();
  return c.json({ link: updated });
});

app.delete('/api/links/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM collection_links WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Upgrade Supplier Orders (Allocate Free Accounts -> Upgrade to Ultra Portal)
// ---------------------------------------------------------------------------
app.get('/api/upgrade-orders', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT
      o.*,
      s.name AS recharge_supplier_name,
      (SELECT COUNT(*) FROM accounts a WHERE a.recharge_order_id = o.id) AS total_count,
      (SELECT COUNT(*) FROM accounts a WHERE a.recharge_order_id = o.id AND a.tier_status = 'ultra') AS upgraded_count,
      (SELECT COUNT(*) FROM accounts a WHERE a.recharge_order_id = o.id AND a.health_status IN ('captcha_1', 'captcha_2', 'banned', 'rt_invalid')) AS risk_count
    FROM upgrade_orders o
    LEFT JOIN suppliers s ON s.id = o.recharge_supplier_id
    ORDER BY o.created_at DESC`
  ).all();

  return c.json({ orders: results });
});

app.post('/api/upgrade-orders', async (c) => {
  const body = (await c.req.json()) as {
    accountIds?: string[];
    recharge_supplier_id?: string;
    buyer_name?: string;
    title?: string;
    expires_in_hours?: number | null;
  };

  const ids = Array.isArray(body.accountIds) ? body.accountIds : [];
  const rechargeSupplierId = (body.recharge_supplier_id || '').trim();
  const title = (body.title || '').trim();
  const buyerName = (body.buyer_name || '采购专员').trim();

  if (ids.length === 0) return c.json({ error: '请先勾选需要划拨升级的账号' }, 400);
  if (!rechargeSupplierId) return c.json({ error: '请选择升级订阅供应商' }, 400);
  if (!title) return c.json({ error: '请填写升级派单名称' }, 400);

  const sup = await c.env.DB.prepare('SELECT name FROM suppliers WHERE id = ?')
    .bind(rechargeSupplierId)
    .first<{ name: string }>();

  const id = generateId('upg');
  const token = generateSecureToken(24);
  let expiresAt: string | null = null;
  if (body.expires_in_hours && body.expires_in_hours > 0) {
    expiresAt = new Date(Date.now() + body.expires_in_hours * 3600 * 1000).toISOString();
  }

  await c.env.DB.prepare(
    `INSERT INTO upgrade_orders (id, token, recharge_supplier_id, buyer_name, title, status, expires_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?)`
  )
    .bind(id, token, rechargeSupplierId, buyerName, title, expiresAt)
    .run();

  for (const accId of ids) {
    await c.env.DB.prepare(
      `UPDATE accounts
       SET workflow_stage = 'recharging',
           recharge_supplier_id = ?,
           recharge_order_id = ?,
           recharge_dispatched_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(rechargeSupplierId, id, accId)
      .run();

    await writeAccountEvent(
      c.env.DB,
      accId,
      'dispatch_recharge',
      buyerName,
      'in_stock',
      'recharging',
      `划拨给升级供应商「${sup?.name || rechargeSupplierId}」· 派单：${title}`,
      { orderId: id, rechargeSupplierId }
    );
  }

  await writeAudit(c.env.DB, buyerName, 'create_upgrade_order', id, {
    title,
    rechargeSupplierId,
    count: ids.length,
  });

  const order = await c.env.DB.prepare(
    `SELECT o.*, s.name AS recharge_supplier_name,
      (SELECT COUNT(*) FROM accounts a WHERE a.recharge_order_id = o.id) AS total_count,
      0 AS upgraded_count,
      0 AS risk_count
     FROM upgrade_orders o LEFT JOIN suppliers s ON s.id = o.recharge_supplier_id
     WHERE o.id = ?`
  )
    .bind(id)
    .first();

  return c.json({ order }, 201);
});

app.patch('/api/upgrade-orders/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as { status?: string; title?: string };
  if (body.status && ['active', 'completed', 'disabled'].includes(body.status)) {
    await c.env.DB.prepare('UPDATE upgrade_orders SET status = ? WHERE id = ?')
      .bind(body.status, id)
      .run();
  }
  if (body.title?.trim()) {
    await c.env.DB.prepare('UPDATE upgrade_orders SET title = ? WHERE id = ?')
      .bind(body.title.trim(), id)
      .run();
  }
  const updated = await c.env.DB.prepare('SELECT * FROM upgrade_orders WHERE id = ?')
    .bind(id)
    .first();
  return c.json({ order: updated });
});

// ---------------------------------------------------------------------------
// Public Upgrade Supplier Portal (/api/upgrade/:token)
// ---------------------------------------------------------------------------
async function findActiveUpgradeOrder(db: D1Database, token: string) {
  const order = await db
    .prepare(
      `SELECT o.*, s.name AS recharge_supplier_name
       FROM upgrade_orders o
       LEFT JOIN suppliers s ON s.id = o.recharge_supplier_id
       WHERE o.token = ?`
    )
    .bind(token)
    .first<Record<string, unknown>>();

  if (!order) return { error: '升级派单链接不存在或已失效', status: 404 as const };
  if (order.status === 'disabled') return { error: '该升级派单链接已被采购方关闭', status: 403 as const };
  const expiresAt = order.expires_at as string | null;
  if (expiresAt && expiresAt < new Date().toISOString()) {
    return { error: '该升级派单链接已过期', status: 410 as const };
  }
  return { order };
}

app.get('/api/upgrade/:token', async (c) => {
  const token = c.req.param('token');
  const res = await findActiveUpgradeOrder(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const order = res.order;
  const { results } = await c.env.DB.prepare(
    `SELECT id, account_enc, password_enc, totp_secret_enc, rt_masked,
            tier_status, health_status, workflow_stage, upgrade_note,
            verify_summary_json, recharged_at, updated_at
     FROM accounts
     WHERE recharge_order_id = ?
     ORDER BY created_at ASC`
  )
    .bind(order.id)
    .all();

  const secret = getMasterSecret(c.env);
  const items = await Promise.all(
    (results as Array<Record<string, unknown>>).map(async (r) => ({
      id: String(r.id),
      account: await decryptText(String(r.account_enc || ''), secret),
      password: await decryptText(String(r.password_enc || ''), secret),
      totp_secret: await decryptText(String(r.totp_secret_enc || ''), secret),
      rt_masked: String(r.rt_masked || ''),
      tier_status: r.tier_status as TierStatus,
      health_status: r.health_status as HealthStatus,
      workflow_stage: r.workflow_stage as WorkflowStage,
      upgrade_note: String(r.upgrade_note || ''),
      verify_summary: JSON.parse(String(r.verify_summary_json || '{}')),
      recharged_at: (r.recharged_at as string | null) || null,
      updated_at: String(r.updated_at || ''),
    }))
  );

  return c.json({
    order: {
      id: order.id,
      title: order.title,
      buyer_name: order.buyer_name,
      recharge_supplier_name: order.recharge_supplier_name,
      status: order.status,
      expires_at: order.expires_at,
      created_at: order.created_at,
    },
    items,
  });
});

app.post('/api/upgrade/:token/accounts/:id/status', async (c) => {
  const token = c.req.param('token');
  const accId = c.req.param('id');
  const res = await findActiveUpgradeOrder(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const order = res.order;
  const acc = await c.env.DB.prepare(
    'SELECT id, tier_status, health_status, workflow_stage, captcha_count FROM accounts WHERE id = ? AND recharge_order_id = ?'
  )
    .bind(accId, order.id)
    .first<{
      id: string;
      tier_status: TierStatus;
      health_status: HealthStatus;
      workflow_stage: WorkflowStage;
      captcha_count: number;
    }>();

  if (!acc) return c.json({ error: '该账号不属于此升级派单' }, 404);

  const body = (await c.req.json()) as {
    health_status?: HealthStatus;
    tier_status?: TierStatus;
    note?: string;
  };

  const nextHealth = body.health_status || acc.health_status;
  const nextTier = body.tier_status || acc.tier_status;
  const note = (body.note || '').trim();
  const nextCaptchaCount =
    nextHealth === 'captcha_2'
      ? Math.max(2, acc.captcha_count)
      : nextHealth === 'captcha_1'
      ? Math.max(1, acc.captcha_count)
      : acc.captcha_count;

  const nextStage: WorkflowStage =
    nextTier === 'ultra' && nextHealth === 'normal' ? 'in_stock' : acc.workflow_stage;

  await c.env.DB.prepare(
    `UPDATE accounts
     SET health_status = ?, tier_status = ?, workflow_stage = ?,
         captcha_count = ?, upgrade_note = ?,
         recharged_at = CASE WHEN ? = 'ultra' AND recharged_at IS NULL THEN datetime('now') ELSE recharged_at END,
         updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(nextHealth, nextTier, nextStage, nextCaptchaCount, note, nextTier, accId)
    .run();

  await writeAccountEvent(
    c.env.DB,
    accId,
    'upgrade_feedback',
    String(order.recharge_supplier_name || '升级供应商'),
    `${acc.tier_status}/${acc.health_status}`,
    `${nextTier}/${nextHealth}`,
    note || '升级供应商更新状态'
  );

  return c.json({ ok: true, tier_status: nextTier, health_status: nextHealth, workflow_stage: nextStage });
});

app.post('/api/upgrade/:token/accounts/:id/verify', async (c) => {
  const token = c.req.param('token');
  const accId = c.req.param('id');
  const res = await findActiveUpgradeOrder(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const order = res.order;
  const acc = await c.env.DB.prepare(
    'SELECT id FROM accounts WHERE id = ? AND recharge_order_id = ?'
  )
    .bind(accId, order.id)
    .first();
  if (!acc) return c.json({ error: '该账号不属于此升级派单' }, 404);

  const result = await verifyAccountById(
    c.env,
    accId,
    String(order.recharge_supplier_name || '升级供应商')
  );
  return c.json({ ok: true, result });
});

// ---------------------------------------------------------------------------
// Public Supplier Collection Portal (/api/collect/:token)
// ---------------------------------------------------------------------------
async function findActiveLinkByToken(db: D1Database, token: string) {
  const link = await db
    .prepare(
      `SELECT l.*, s.name AS supplier_name, s.code AS supplier_code
       FROM collection_links l
       LEFT JOIN suppliers s ON s.id = l.supplier_id
       WHERE l.token = ?`
    )
    .bind(token)
    .first<Record<string, unknown>>();

  if (!link) return { error: '采集链接不存在或已失效', status: 404 as const };
  if (link.status !== 'active') return { error: '该采集链接已被采购方关闭', status: 403 as const };
  const expiresAt = link.expires_at as string | null;
  if (expiresAt && expiresAt < new Date().toISOString()) {
    return { error: '该采集链接已过期，请联系采购人重新生成', status: 410 as const };
  }
  return { link };
}

app.get('/api/collect/:token', async (c) => {
  const token = c.req.param('token');
  const res = await findActiveLinkByToken(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const l = res.link;
  const { results: historyRows } = await c.env.DB.prepare(
    `SELECT
      id, account_plain_masked, rt_masked,
      (CASE WHEN password_enc != '' THEN 1 ELSE 0 END) AS has_password,
      (CASE WHEN totp_secret_enc != '' THEN 1 ELSE 0 END) AS has_totp,
      status, tier_status, health_status, workflow_stage, parse_source, created_at
    FROM accounts
    WHERE link_id = ?
    ORDER BY created_at DESC
    LIMIT 200`
  )
    .bind(l.id)
    .all();

  const history = (historyRows as Array<Record<string, unknown>>).map((r) => ({
    ...r,
    has_password: Boolean(r.has_password),
    has_totp: Boolean(r.has_totp),
  }));

  return c.json({
    channel: {
      batch_name: l.batch_name,
      buyer_name: l.buyer_name,
      supplier_name: l.supplier_name,
      supplier_code: l.supplier_code,
      provider_code: l.provider_code,
      expected_count: l.expected_count,
      submitted_count: l.submitted_count,
      expires_at: l.expires_at,
    },
    history,
  });
});

app.post('/api/collect/:token/parse', async (c) => {
  const token = c.req.param('token');
  const res = await findActiveLinkByToken(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const body = (await c.req.json()) as { rawText?: string; forceAi?: boolean };
  const rawText = (body.rawText || '').trim();
  if (!rawText) return c.json({ error: '请先粘贴账号内容' }, 400);
  if (rawText.length > 500_000) return c.json({ error: '单次粘贴内容过大（上限 500KB）' }, 413);

  const aiCfg = await getConfig(c.env.DB, 'ai_parser', {
    enabled: true,
    model: c.env.AI_MODEL || '@cf/meta/llama-3.1-8b-instruct-fast',
    maxLinesPerRequest: 300,
  });

  const parsed = await hybridParseAccounts(c.env, rawText, {
    forceAi: Boolean(body.forceAi),
    model: aiCfg.model,
  });

  const seenAccounts = new Set<string>();
  const seenRts = new Set<string>();
  const enriched: ParsedAccountCandidate[] = [];

  for (const item of parsed.items) {
    const normAcc = item.account.trim().toLowerCase();
    const normRt = item.refresh_token.trim();
    let isDup = false;
    let dupReason = '';

    if (normAcc && seenAccounts.has(normAcc)) {
      isDup = true;
      dupReason = '本次粘贴内重复账号';
    } else if (normRt && seenRts.has(normRt)) {
      isDup = true;
      dupReason = '本次粘贴内重复 RT';
    } else {
      const accHash = normAcc ? await sha256Hex(normAcc) : '';
      const rtHash = normRt ? await sha256Hex(normRt) : '';
      if (accHash || rtHash) {
        const existing = await c.env.DB.prepare(
          'SELECT id FROM accounts WHERE account_hash = ? OR rt_hash = ? LIMIT 1'
        )
          .bind(accHash || '__none__', rtHash || '__none__')
          .first();
        if (existing) {
          isDup = true;
          dupReason = '库内已存在相同账号或 RT';
        }
      }
    }

    if (normAcc) seenAccounts.add(normAcc);
    if (normRt) seenRts.add(normRt);

    enriched.push({
      ...item,
      is_duplicate: isDup,
      duplicate_reason: dupReason || undefined,
    });
  }

  return c.json({
    items: enriched,
    stats: {
      ...parsed.stats,
      duplicateCount: enriched.filter((i) => i.is_duplicate).length,
      warningCount: enriched.filter((i) => i.warnings.length > 0).length,
    },
  });
});

app.post('/api/collect/:token/submit', async (c) => {
  const token = c.req.param('token');
  const res = await findActiveLinkByToken(c.env.DB, token);
  if ('error' in res) return c.json({ error: res.error }, res.status);

  const link = res.link;
  const body = (await c.req.json()) as {
    items?: Array<{
      account: string;
      password?: string;
      totp_secret?: string;
      refresh_token: string;
      parse_source?: 'regex' | 'workers_ai' | 'manual';
    }>;
  };

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) return c.json({ error: '没有可提交的账号数据' }, 400);
  if (items.length > 300) return c.json({ error: '单次最多提交 300 条账号' }, 400);

  const secret = getMasterSecret(c.env);
  let inserted = 0;
  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    const validated = validateCandidate(
      {
        account: raw.account || '',
        password: raw.password || '',
        totp_secret: raw.totp_secret || '',
        refresh_token: raw.refresh_token || '',
        parse_source: raw.parse_source || 'regex',
        confidence: 1,
      },
      i
    );

    if (!validated.account || !validated.refresh_token) {
      skippedInvalid++;
      continue;
    }

    const accountHash = await sha256Hex(validated.account.toLowerCase());
    const rtHash = await sha256Hex(validated.refresh_token);

    const existing = await c.env.DB.prepare(
      'SELECT id FROM accounts WHERE account_hash = ? OR rt_hash = ? LIMIT 1'
    )
      .bind(accountHash, rtHash)
      .first();

    if (existing) {
      skippedDuplicates++;
      continue;
    }

    const [accountEnc, passwordEnc, totpEnc, rtEnc] = await Promise.all([
      encryptText(validated.account, secret),
      encryptText(validated.password, secret),
      encryptText(validated.totp_secret, secret),
      encryptText(validated.refresh_token, secret),
    ]);

    const id = generateId('acc');
    await c.env.DB.prepare(
      `INSERT INTO accounts (
        id, link_id, supplier_id, buyer_name, provider_code,
        account_plain_masked, account_enc, account_hash,
        password_enc, totp_secret_enc, refresh_token_enc, rt_masked, rt_hash,
        status, tier_status, health_status, workflow_stage, parse_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_verify', 'unknown', 'pending_verify', 'in_stock', ?)`
    )
      .bind(
        id,
        link.id,
        link.supplier_id,
        link.buyer_name,
        link.provider_code,
        maskAccount(validated.account),
        accountEnc,
        accountHash,
        passwordEnc,
        totpEnc,
        rtEnc,
        maskToken(validated.refresh_token),
        rtHash,
        validated.parse_source
      )
      .run();

    await writeAccountEvent(
      c.env.DB,
      id,
      'imported',
      String(link.supplier_name || 'supplier'),
      '',
      'pending_verify',
      `通过采集批次「${link.batch_name}」入库`
    );

    inserted++;
  }

  if (inserted > 0) {
    await c.env.DB.prepare(
      'UPDATE collection_links SET submitted_count = submitted_count + ? WHERE id = ?'
    )
      .bind(inserted, link.id)
      .run();
    await writeAudit(
      c.env.DB,
      String(link.supplier_name || 'supplier'),
      'submit_accounts',
      String(link.id),
      { inserted, skippedDuplicates, skippedInvalid }
    );
  }

  return c.json({
    ok: true,
    inserted,
    skippedDuplicates,
    skippedInvalid,
    batchName: link.batch_name,
  });
});

// ---------------------------------------------------------------------------
// Account Vault (Procurement Management + Lifecycle Operations)
// ---------------------------------------------------------------------------
app.get('/api/accounts', async (c) => {
  const view = c.req.query('view') || 'all';
  const linkId = c.req.query('link_id');
  const q = (c.req.query('q') || '').trim();

  const where: string[] = [];
  const params: unknown[] = [];

  if (view === 'pending_verify') {
    where.push(`a.health_status = 'pending_verify'`);
  } else if (view === 'free_pending') {
    where.push(
      `a.workflow_stage = 'in_stock' AND a.tier_status IN ('free', 'unknown') AND a.health_status IN ('normal', 'unbanned')`
    );
  } else if (view === 'recharging') {
    where.push(`a.workflow_stage = 'recharging'`);
  } else if (view === 'ultra_ready') {
    where.push(
      `a.workflow_stage = 'in_stock' AND a.tier_status = 'ultra' AND a.health_status IN ('normal', 'unbanned')`
    );
  } else if (view === 'delivered') {
    where.push(`a.workflow_stage = 'delivered'`);
  } else if (view === 'risk') {
    where.push(
      `a.health_status IN ('rt_invalid', 'captcha_1', 'captcha_2', 'banned', 'unbanned', 'unsupported_region')`
    );
  }

  if (linkId && linkId !== 'all') {
    where.push('a.link_id = ?');
    params.push(linkId);
  }
  if (q) {
    where.push(
      '(a.account_plain_masked LIKE ? OR a.buyer_name LIKE ? OR l.batch_name LIKE ? OR a.delivered_to LIKE ?)'
    );
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const sql = `
    SELECT
      a.id, a.link_id, l.batch_name, a.supplier_id, s.name AS supplier_name,
      a.buyer_name, a.provider_code, a.account_plain_masked, a.rt_masked,
      (CASE WHEN a.password_enc != '' THEN 1 ELSE 0 END) AS has_password,
      (CASE WHEN a.totp_secret_enc != '' THEN 1 ELSE 0 END) AS has_totp,
      a.status, a.tier_status, a.health_status, a.workflow_stage,
      a.recharge_supplier_id, rs.name AS recharge_supplier_name,
      a.recharge_order_id, a.recharge_dispatched_at, a.recharged_at,
      a.upgrade_note, a.delivered_to, a.captcha_count,
      a.parse_source, a.verify_summary_json, a.delivery_receipt_json,
      a.verified_at, a.delivered_at, a.created_at, a.updated_at
    FROM accounts a
    LEFT JOIN collection_links l ON l.id = a.link_id
    LEFT JOIN suppliers s ON s.id = a.supplier_id
    LEFT JOIN suppliers rs ON rs.id = a.recharge_supplier_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY a.created_at DESC
    LIMIT 300
  `;

  const { results } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all();

  const accounts = (results as Array<Record<string, unknown>>).map((r) => ({
    ...r,
    has_password: Boolean(r.has_password),
    has_totp: Boolean(r.has_totp),
    verify_summary: JSON.parse(String(r.verify_summary_json || '{}')),
    delivery_receipt: JSON.parse(String(r.delivery_receipt_json || '{}')),
  }));

  return c.json({ accounts });
});

app.get('/api/accounts/:id/events', async (c) => {
  const id = c.req.param('id');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM account_events WHERE account_id = ? ORDER BY created_at DESC LIMIT 50'
  )
    .bind(id)
    .all();
  const events = (results as Array<Record<string, unknown>>).map((r) => ({
    ...r,
    meta: JSON.parse(String(r.meta_json || '{}')),
  }));
  return c.json({ events });
});

app.get('/api/accounts/:id/reveal', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT id, account_enc, password_enc, totp_secret_enc, refresh_token_enc FROM accounts WHERE id = ?'
  )
    .bind(id)
    .first<Record<string, string>>();

  if (!row) return c.json({ error: '账号不存在' }, 404);

  const secret = getMasterSecret(c.env);
  const [account, password, totp_secret, refresh_token] = await Promise.all([
    decryptText(row.account_enc, secret),
    decryptText(row.password_enc, secret),
    decryptText(row.totp_secret_enc, secret),
    decryptText(row.refresh_token_enc, secret),
  ]);

  await writeAudit(c.env.DB, 'buyer', 'reveal_secret', id, {});

  return c.json({
    secret: { id, account, password, totp_secret, refresh_token },
  });
});

app.patch('/api/accounts/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as {
    account?: string;
    password?: string;
    totp_secret?: string;
    refresh_token?: string;
  };

  const existing = await c.env.DB.prepare('SELECT * FROM accounts WHERE id = ?')
    .bind(id)
    .first<Record<string, string>>();
  if (!existing) return c.json({ error: '账号不存在' }, 404);

  const secret = getMasterSecret(c.env);
  const nextAcc = (body.account ?? (await decryptText(existing.account_enc, secret))).trim();
  const nextPwd = (body.password ?? (await decryptText(existing.password_enc, secret))).trim();
  const nextTotp = (body.totp_secret ?? (await decryptText(existing.totp_secret_enc, secret)))
    .replace(/\s+/g, '')
    .toUpperCase();
  const nextRt = (body.refresh_token ?? (await decryptText(existing.refresh_token_enc, secret))).trim();

  if (!nextAcc || !nextRt) {
    return c.json({ error: '账号与 RT 不能为空' }, 400);
  }

  const [accEnc, pwdEnc, totpEnc, rtEnc, accHash, rtHash] = await Promise.all([
    encryptText(nextAcc, secret),
    encryptText(nextPwd, secret),
    encryptText(nextTotp, secret),
    encryptText(nextRt, secret),
    sha256Hex(nextAcc.toLowerCase()),
    sha256Hex(nextRt),
  ]);

  await c.env.DB.prepare(
    `UPDATE accounts SET
      account_plain_masked = ?, account_enc = ?, account_hash = ?,
      password_enc = ?, totp_secret_enc = ?, refresh_token_enc = ?,
      rt_masked = ?, rt_hash = ?, status = 'pending_verify', health_status = 'pending_verify',
      updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(
      maskAccount(nextAcc),
      accEnc,
      accHash,
      pwdEnc,
      totpEnc,
      rtEnc,
      maskToken(nextRt),
      rtHash,
      id
    )
    .run();

  await writeAudit(c.env.DB, 'buyer', 'update_account', id, {});
  return c.json({ ok: true });
});

app.delete('/api/accounts/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id).run();
  await writeAudit(c.env.DB, 'buyer', 'delete_account', id, {});
  return c.json({ ok: true });
});

app.post('/api/accounts/verify-chunk', async (c) => {
  const body = (await c.req.json()) as { accountIds?: string[] };
  const ids = Array.isArray(body.accountIds) ? body.accountIds.slice(0, 10) : [];
  if (ids.length === 0) return c.json({ error: '请选择需要验证的账号' }, 400);

  const results = [];
  for (const id of ids) {
    const r = await verifyAccountById(c.env, id, 'buyer');
    if (r) results.push(r);
  }
  return c.json({ ok: true, results });
});

app.post('/api/accounts/mark-delivered', async (c) => {
  const body = (await c.req.json()) as {
    accountIds?: string[];
    delivered_to?: string;
    note?: string;
  };
  const ids = Array.isArray(body.accountIds) ? body.accountIds : [];
  const deliveredTo = (body.delivered_to || '').trim();
  const note = (body.note || '').trim();
  if (ids.length === 0) return c.json({ error: '请选择要标记交付的账号' }, 400);
  if (!deliveredTo) return c.json({ error: '请填写交付给谁（使用端/客户名称）' }, 400);

  for (const id of ids) {
    await c.env.DB.prepare(
      `UPDATE accounts
       SET workflow_stage = 'delivered', status = 'delivered',
           delivered_to = ?, delivered_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(deliveredTo, id)
      .run();

    await writeAccountEvent(
      c.env.DB,
      id,
      'delivered',
      'buyer',
      'in_stock',
      `delivered:${deliveredTo}`,
      note || `交付给「${deliveredTo}」`
    );
  }

  return c.json({ ok: true, count: ids.length });
});

app.post('/api/accounts/update-lifecycle', async (c) => {
  const body = (await c.req.json()) as {
    accountIds?: string[];
    tier_status?: TierStatus;
    health_status?: HealthStatus;
    workflow_stage?: WorkflowStage;
    delivered_to?: string;
    note?: string;
  };
  const ids = Array.isArray(body.accountIds) ? body.accountIds : [];
  if (ids.length === 0) return c.json({ error: '请选择需要更新状态的账号' }, 400);

  for (const id of ids) {
    const row = await c.env.DB.prepare(
      'SELECT tier_status, health_status, workflow_stage, delivered_to, captcha_count FROM accounts WHERE id = ?'
    )
      .bind(id)
      .first<{
        tier_status: TierStatus;
        health_status: HealthStatus;
        workflow_stage: WorkflowStage;
        delivered_to: string;
        captcha_count: number;
      }>();
    if (!row) continue;

    const nextTier = body.tier_status || row.tier_status;
    const nextHealth = body.health_status || row.health_status;
    const nextStage = body.workflow_stage || row.workflow_stage;
    const nextDeliveredTo =
      typeof body.delivered_to === 'string' ? body.delivered_to.trim() : row.delivered_to;
    const nextCaptcha =
      nextHealth === 'captcha_2'
        ? Math.max(2, row.captcha_count)
        : nextHealth === 'captcha_1'
        ? Math.max(1, row.captcha_count)
        : row.captcha_count;

    await c.env.DB.prepare(
      `UPDATE accounts
       SET tier_status = ?, health_status = ?, workflow_stage = ?,
           delivered_to = ?, captcha_count = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(nextTier, nextHealth, nextStage, nextDeliveredTo, nextCaptcha, id)
      .run();

    await writeAccountEvent(
      c.env.DB,
      id,
      'status_change',
      'buyer',
      `${row.tier_status}/${row.health_status}/${row.workflow_stage}`,
      `${nextTier}/${nextHealth}/${nextStage}`,
      (body.note || '').trim() || '人工更新生命周期状态'
    );
  }

  return c.json({ ok: true, count: ids.length });
});

// ---------------------------------------------------------------------------
// System Configs & Audit Logs
// ---------------------------------------------------------------------------
app.get('/api/configs', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT key, value_json, updated_at FROM system_configs'
  ).all();
  const map: Record<string, unknown> = {};
  for (const row of results as Array<{ key: string; value_json: string }>) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (row.key === 'consumer_platform' && parsed.passwordEnc) {
        parsed.hasPassword = true;
        delete parsed.passwordEnc;
      }
      map[row.key] = parsed;
    } catch {
      map[row.key] = {};
    }
  }
  return c.json({ configs: map });
});

app.put('/api/configs/:key', async (c) => {
  const key = c.req.param('key');
  const body = (await c.req.json()) as Record<string, unknown>;

  if (key === 'consumer_platform' && typeof body.password === 'string' && body.password.trim()) {
    body.passwordEnc = await encryptText(body.password.trim(), getMasterSecret(c.env));
    delete body.password;
  } else if (key === 'consumer_platform') {
    const existing = await getConfig<Record<string, unknown>>(c.env.DB, key, {});
    if (existing.passwordEnc) {
      body.passwordEnc = existing.passwordEnc;
    }
    delete body.password;
  }

  await c.env.DB.prepare(
    `INSERT INTO system_configs (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  )
    .bind(key, JSON.stringify(body))
    .run();

  await writeAudit(c.env.DB, 'admin', 'update_config', key, {});
  return c.json({ ok: true });
});

app.get('/api/audit-logs', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50'
  ).all();
  return c.json({ logs: results });
});

export default app;
