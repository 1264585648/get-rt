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
import type { ParsedAccountCandidate } from '../shared/types';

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
        SUM(CASE WHEN status = 'pending_verify' THEN 1 ELSE 0 END) AS pending_verify,
        SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) AS verified_count,
        SUM(CASE WHEN status IN ('rt_invalid', 'model_invalid') THEN 1 ELSE 0 END) AS invalid_count,
        SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_count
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
      verified_count: stats?.verified_count ?? 0,
      invalid_count: stats?.invalid_count ?? 0,
      delivered_count: stats?.delivered_count ?? 0,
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
// Collection Links (Procurement Side)
// ---------------------------------------------------------------------------
app.get('/api/links', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT
      l.*,
      s.name AS supplier_name,
      s.code AS supplier_code,
      (SELECT COUNT(*) FROM accounts a WHERE a.link_id = l.id AND a.status IN ('verified', 'delivered')) AS verified_count,
      (SELECT COUNT(*) FROM accounts a WHERE a.link_id = l.id AND a.status = 'delivered') AS delivered_count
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
  const body = (await c.req.json()) as { status?: string; auto_deliver?: boolean };

  if (body.status && ['active', 'disabled'].includes(body.status)) {
    await c.env.DB.prepare('UPDATE collection_links SET status = ? WHERE id = ?')
      .bind(body.status, id)
      .run();
  }
  if (typeof body.auto_deliver === 'boolean') {
    await c.env.DB.prepare('UPDATE collection_links SET auto_deliver = ? WHERE id = ?')
      .bind(body.auto_deliver ? 1 : 0, id)
      .run();
  }

  const updated = await c.env.DB.prepare('SELECT * FROM collection_links WHERE id = ?')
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
      id,
      account_plain_masked,
      rt_masked,
      (CASE WHEN password_enc != '' THEN 1 ELSE 0 END) AS has_password,
      (CASE WHEN totp_secret_enc != '' THEN 1 ELSE 0 END) AS has_totp,
      status,
      parse_source,
      created_at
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

  // Check duplicates against existing D1 accounts + intra-batch duplicates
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
        status, parse_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_verify', ?)`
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

    inserted++;
  }

  if (inserted > 0) {
    await c.env.DB.prepare(
      'UPDATE collection_links SET submitted_count = submitted_count + ? WHERE id = ?'
    )
      .bind(inserted, link.id)
      .run();
    await writeAudit(c.env.DB, String(link.supplier_name || 'supplier'), 'submit_accounts', String(link.id), {
      inserted,
      skippedDuplicates,
      skippedInvalid,
    });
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
// Account Vault (Procurement Management)
// ---------------------------------------------------------------------------
app.get('/api/accounts', async (c) => {
  const status = c.req.query('status');
  const linkId = c.req.query('link_id');
  const providerCode = c.req.query('provider_code');
  const q = (c.req.query('q') || '').trim();

  const where: string[] = [];
  const params: unknown[] = [];

  if (status && status !== 'all') {
    if (status === 'invalid') {
      where.push(`a.status IN ('rt_invalid', 'model_invalid')`);
    } else {
      where.push('a.status = ?');
      params.push(status);
    }
  }
  if (linkId && linkId !== 'all') {
    where.push('a.link_id = ?');
    params.push(linkId);
  }
  if (providerCode && providerCode !== 'all') {
    where.push('a.provider_code = ?');
    params.push(providerCode);
  }
  if (q) {
    where.push('(a.account_plain_masked LIKE ? OR a.buyer_name LIKE ? OR l.batch_name LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const sql = `
    SELECT
      a.id, a.link_id, l.batch_name, a.supplier_id, s.name AS supplier_name,
      a.buyer_name, a.provider_code, a.account_plain_masked, a.rt_masked,
      (CASE WHEN a.password_enc != '' THEN 1 ELSE 0 END) AS has_password,
      (CASE WHEN a.totp_secret_enc != '' THEN 1 ELSE 0 END) AS has_totp,
      a.status, a.parse_source, a.verify_summary_json, a.delivery_receipt_json,
      a.verified_at, a.delivered_at, a.created_at, a.updated_at
    FROM accounts a
    LEFT JOIN collection_links l ON l.id = a.link_id
    LEFT JOIN suppliers s ON s.id = a.supplier_id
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
      rt_masked = ?, rt_hash = ?, status = 'pending_verify', updated_at = datetime('now')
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

// ---------------------------------------------------------------------------
// RT + High-Tier Model Verification (Chunked for Free Plan 50 subrequest limit)
// ---------------------------------------------------------------------------
app.post('/api/accounts/verify-chunk', async (c) => {
  const body = (await c.req.json()) as { accountIds?: string[] };
  const ids = Array.isArray(body.accountIds) ? body.accountIds.slice(0, 10) : [];
  if (ids.length === 0) return c.json({ error: '请选择需要验证的账号' }, 400);

  const secret = getMasterSecret(c.env);
  const results: Array<{
    id: string;
    status: string;
    summary: Record<string, unknown>;
  }> = [];

  for (const id of ids) {
    const row = await c.env.DB.prepare(
      'SELECT id, provider_code, refresh_token_enc FROM accounts WHERE id = ?'
    )
      .bind(id)
      .first<Record<string, string>>();
    if (!row) continue;

    const providerCode = row.provider_code || 'antigravity';
    const adapter = getProviderAdapter(providerCode);
    const providerCfg = await getConfig<ProviderConfig>(c.env.DB, `provider_${providerCode}`, {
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
    const refreshRes = await adapter.refreshToken(rt, providerCfg, c.env);
    await c.env.DB.prepare(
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
      await c.env.DB.prepare(
        `UPDATE accounts SET status = 'rt_invalid', verify_summary_json = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      )
        .bind(JSON.stringify(summary), id)
        .run();
      results.push({ id, status: 'rt_invalid', summary });
      continue;
    }

    // Handle RT Rotation if upstream issued a new RT
    if (refreshRes.newRefreshToken && refreshRes.newRefreshToken !== rt) {
      const [newRtEnc, newRtHash] = await Promise.all([
        encryptText(refreshRes.newRefreshToken, secret),
        sha256Hex(refreshRes.newRefreshToken),
      ]);
      await c.env.DB.prepare(
        'UPDATE accounts SET refresh_token_enc = ?, rt_masked = ?, rt_hash = ? WHERE id = ?'
      )
        .bind(newRtEnc, maskToken(refreshRes.newRefreshToken), newRtHash, id)
        .run();
    }

    // Stage 2: High-Tier Model & Cloud Code Probe
    const probeRes = await adapter.probeHighTierModel(refreshRes.accessToken, providerCfg, c.env);
    await c.env.DB.prepare(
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
          skipped: probeRes.skipped,
          tierInfo: probeRes.tierInfo,
          errorMessage: probeRes.errorMessage,
        })
      )
      .run();

    const finalStatus = probeRes.available ? 'verified' : 'model_invalid';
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

    await c.env.DB.prepare(
      `UPDATE accounts SET status = ?, verify_summary_json = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    )
      .bind(finalStatus, JSON.stringify(summary), id)
      .run();

    results.push({ id, status: finalStatus, summary });
  }

  return c.json({ ok: true, results });
});

// ---------------------------------------------------------------------------
// System Configs & Audit Logs
// ---------------------------------------------------------------------------
app.get('/api/configs', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT key, value_json, updated_at FROM system_configs').all();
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
