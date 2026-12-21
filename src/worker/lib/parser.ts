import type { ParsedAccountCandidate } from '../../shared/types';
import type { Env } from '../env';

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const BASE32_TOTP_RE = /^[A-Z2-7]{16,64}=*$/;

function isLikelyRefreshToken(val: string): boolean {
  const v = val.trim();
  if (v.length < 24) return false;
  if (/^(1\/\/|rt_|refresh_|eyJ|ya29\.|ATATT|ghr_)/i.test(v)) return true;
  if (v.length >= 40 && !/\s/.test(v) && !EMAIL_RE.test(v)) return true;
  return false;
}

function isLikelyTotp(val: string): boolean {
  const cleaned = val.replace(/[\s-]/g, '').toUpperCase();
  if (cleaned.length < 16 || cleaned.length > 64) return false;
  if (!BASE32_TOTP_RE.test(cleaned)) return false;
  // Avoid mistaking normal lowercase passwords or Google RT (which contains 1// or lowercase)
  return /[A-Z]/.test(cleaned) && !/[0189]/.test(cleaned);
}

export function validateCandidate(
  item: Omit<ParsedAccountCandidate, 'id' | 'warnings'>,
  idx: number
): ParsedAccountCandidate {
  const warnings: string[] = [];
  const account = (item.account || '').trim();
  const password = (item.password || '').trim();
  const totp = (item.totp_secret || '').replace(/\s+/g, '').toUpperCase();
  const rt = (item.refresh_token || '').trim();

  if (!account) {
    warnings.push('缺少账号');
  } else if (!EMAIL_RE.test(account) && account.length < 3) {
    warnings.push('账号格式疑似异常');
  }
  if (!password) {
    warnings.push('缺少密码');
  }
  if (!totp) {
    warnings.push('缺少 2FA 密钥');
  } else if (!BASE32_TOTP_RE.test(totp)) {
    warnings.push('2FA 非标准 Base32');
  }
  if (!rt) {
    warnings.push('缺少 RT');
  } else if (rt.length < 20) {
    warnings.push('RT 长度偏短');
  }

  return {
    id: `cand_${idx + 1}_${Math.random().toString(36).slice(2, 7)}`,
    account,
    password,
    totp_secret: totp,
    refresh_token: rt,
    parse_source: item.parse_source,
    confidence: item.confidence,
    warnings,
  };
}

function tryParseJsonInput(raw: string): ParsedAccountCandidate[] | null {
  const trimmed = raw.trim();
  if (!(trimmed.startsWith('[') || trimmed.startsWith('{'))) return null;
  try {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.accounts)
      ? parsed.accounts
      : Array.isArray(parsed?.items)
      ? parsed.items
      : [parsed];
    if (!arr.length || typeof arr[0] !== 'object') return null;

    const results: ParsedAccountCandidate[] = [];
    for (let i = 0; i < arr.length; i++) {
      const obj = arr[i] as Record<string, unknown>;
      const account = String(obj.email ?? obj.account ?? obj.username ?? obj.user ?? '');
      const password = String(obj.password ?? obj.pass ?? obj.pwd ?? '');
      const totp_secret = String(
        obj.totp_secret ?? obj.totp ?? obj['2fa'] ?? obj.twofa ?? obj.secret ?? obj.mfa ?? ''
      );
      const refresh_token = String(
        obj.refresh_token ?? obj.rt ?? obj.refreshToken ?? obj.token ?? ''
      );
      if (account || refresh_token) {
        results.push(
          validateCandidate(
            {
              account,
              password,
              totp_secret,
              refresh_token,
              parse_source: 'regex',
              confidence: 0.99,
            },
            i
          )
        );
      }
    }
    return results.length > 0 ? results : null;
  } catch {
    return null;
  }
}

function tryParseDelimitedLine(line: string, idx: number): ParsedAccountCandidate | null {
  // Common delimiters: ----, ---, |, \t, ;, ,
  let parts: string[] = [];
  if (line.includes('----')) {
    parts = line.split('----').map((s) => s.trim());
  } else if (line.includes('---')) {
    parts = line.split('---').map((s) => s.trim());
  } else if (line.includes('|')) {
    parts = line.split('|').map((s) => s.trim());
  } else if (line.includes('\t')) {
    parts = line.split('\t').map((s) => s.trim());
  } else if (line.includes(';')) {
    parts = line.split(';').map((s) => s.trim());
  } else if (line.includes(',') && line.split(',').length >= 3 && line.split(',').length <= 6) {
    parts = line.split(',').map((s) => s.trim());
  } else {
    return null;
  }

  parts = parts.filter((p) => p.length > 0);
  if (parts.length < 2 || parts.length > 6) return null;

  let account = '';
  let password = '';
  let totp_secret = '';
  let refresh_token = '';
  const unassigned: string[] = [];

  for (const part of parts) {
    if (!account && EMAIL_RE.test(part)) {
      account = part;
    } else if (!refresh_token && isLikelyRefreshToken(part)) {
      refresh_token = part;
    } else if (!totp_secret && isLikelyTotp(part)) {
      totp_secret = part.replace(/[\s-]/g, '').toUpperCase();
    } else {
      unassigned.push(part);
    }
  }

  // Fill remaining slots positionally if account + rt were identified
  if (!account && unassigned.length > 0) {
    account = unassigned.shift()!;
  }
  if (!password && unassigned.length > 0) {
    password = unassigned.shift()!;
  }
  if (!totp_secret && unassigned.length > 0) {
    totp_secret = unassigned.shift()!;
  }
  if (!refresh_token && unassigned.length > 0) {
    refresh_token = unassigned.shift()!;
  }

  // Require at least an email or a recognizable RT to trust regex fast-path
  if (!EMAIL_RE.test(account) && !isLikelyRefreshToken(refresh_token)) {
    return null;
  }

  return validateCandidate(
    {
      account,
      password,
      totp_secret,
      refresh_token,
      parse_source: 'regex',
      confidence: account && refresh_token ? 0.95 : 0.8,
    },
    idx
  );
}

function tryParseKeyValueBlocks(text: string): ParsedAccountCandidate[] {
  const lines = text.split(/\r?\n/);
  const results: ParsedAccountCandidate[] = [];
  let current: { account: string; password: string; totp_secret: string; refresh_token: string } = {
    account: '',
    password: '',
    totp_secret: '',
    refresh_token: '',
  };

  const flush = () => {
    if (current.account || current.refresh_token) {
      results.push(
        validateCandidate(
          {
            ...current,
            parse_source: 'regex',
            confidence: 0.9,
          },
          results.length
        )
      );
    }
    current = { account: '', password: '', totp_secret: '', refresh_token: '' };
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (current.account && (current.refresh_token || current.password)) {
        flush();
      }
      continue;
    }

    const match = line.match(
      /^(账号|邮箱|用户名|email|account|user|username|密码|口令|pass|password|pwd|2fa|totp|二步验证|双重验证|密钥|secret|mfa|rt|refresh_token|refreshtoken|token)\s*[:：=]\s*(.+)$/i
    );
    if (!match) continue;

    const key = match[1].toLowerCase();
    const val = match[2].trim();

    if (/^(账号|邮箱|用户名|email|account|user|username)$/.test(key)) {
      if (current.account) flush();
      current.account = val;
    } else if (/^(密码|口令|pass|password|pwd)$/.test(key)) {
      current.password = val;
    } else if (/^(2fa|totp|二步验证|双重验证|密钥|secret|mfa)$/.test(key)) {
      current.totp_secret = val;
    } else if (/^(rt|refresh_token|refreshtoken|token)$/.test(key)) {
      current.refresh_token = val;
    }
  }
  flush();
  return results;
}

async function parseWithWorkersAi(
  env: Env,
  rawText: string,
  model: string
): Promise<{ items: ParsedAccountCandidate[]; aiUsed: boolean; aiError?: string }> {
  if (!env.AI) {
    return {
      items: [],
      aiUsed: false,
      aiError: 'Workers AI 绑定未启用（本地无登录态时自动降级为规则解析）',
    };
  }

  const systemPrompt = [
    '你是账号凭证结构化提取助手。',
    '从用户粘贴的杂乱文本中提取所有账号记录，每条包含 4 个字段：',
    '- account: 登录邮箱或账号',
    '- password: 登录密码（若无则空字符串）',
    '- totp_secret: 2FA / TOTP Base32 密钥（若无则空字符串）',
    '- refresh_token: Refresh Token / RT（例如 1//0g... 或 rt_...，若无则空字符串）',
    '严格只输出 JSON 对象，格式为 {"items":[{"account":"","password":"","totp_secret":"","refresh_token":""}]}，不要输出任何解释文字或 Markdown 标记。',
  ].join('\n');

  try {
    const response = (await env.AI.run(model, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: rawText.slice(0, 12000) },
      ],
      temperature: 0,
      max_tokens: 4096,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'extracted_accounts',
          schema: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    account: { type: 'string' },
                    password: { type: 'string' },
                    totp_secret: { type: 'string' },
                    refresh_token: { type: 'string' },
                  },
                  required: ['account', 'password', 'totp_secret', 'refresh_token'],
                },
              },
            },
            required: ['items'],
          },
        },
      },
    })) as { response?: string | { items?: Array<Record<string, string>> } };

    let parsedObj: { items?: Array<Record<string, string>> } | null = null;
    if (typeof response?.response === 'string') {
      const cleaned = response.response
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      parsedObj = JSON.parse(cleaned);
    } else if (response?.response && typeof response.response === 'object') {
      parsedObj = response.response;
    }

    const rawItems = Array.isArray(parsedObj?.items) ? parsedObj.items : [];
    const items = rawItems
      .filter((it) => it && (it.account || it.refresh_token))
      .map((it, idx) =>
        validateCandidate(
          {
            account: String(it.account ?? ''),
            password: String(it.password ?? ''),
            totp_secret: String(it.totp_secret ?? ''),
            refresh_token: String(it.refresh_token ?? ''),
            parse_source: 'workers_ai',
            confidence: 0.92,
          },
          idx
        )
      );

    return { items, aiUsed: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Workers AI 调用失败';
    const friendly =
      rawMsg.includes('Network connection lost') || rawMsg.includes('fetch')
        ? 'Workers AI 远程连接波动，已自动回退规则解析'
        : rawMsg.split('\n')[0].slice(0, 80);
    return {
      items: [],
      aiUsed: false,
      aiError: friendly,
    };
  }
}

export async function hybridParseAccounts(
  env: Env,
  rawText: string,
  options: { forceAi?: boolean; model?: string } = {}
): Promise<{
  items: ParsedAccountCandidate[];
  stats: {
    total: number;
    regexCount: number;
    aiCount: number;
    aiUsed: boolean;
    aiNote?: string;
  };
}> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      items: [],
      stats: { total: 0, regexCount: 0, aiCount: 0, aiUsed: false },
    };
  }

  const model = options.model || env.AI_MODEL || '@cf/meta/llama-3.1-8b-instruct-fast';

  // If user explicitly requests AI deep parsing
  if (options.forceAi) {
    const aiRes = await parseWithWorkersAi(env, trimmed, model);
    if (aiRes.items.length > 0) {
      return {
        items: aiRes.items,
        stats: {
          total: aiRes.items.length,
          regexCount: 0,
          aiCount: aiRes.items.length,
          aiUsed: true,
        },
      };
    }
    // Fall through to regex if AI failed (e.g. local dev without remote AI login)
    const fallback = await hybridParseAccounts(env, trimmed, { forceAi: false, model });
    return {
      ...fallback,
      stats: {
        ...fallback.stats,
        aiNote: aiRes.aiError || 'AI 未返回结果，已自动回退规则解析',
      },
    };
  }

  // Tier 1A: JSON input
  const jsonItems = tryParseJsonInput(trimmed);
  if (jsonItems && jsonItems.length > 0) {
    return {
      items: jsonItems,
      stats: {
        total: jsonItems.length,
        regexCount: jsonItems.length,
        aiCount: 0,
        aiUsed: false,
      },
    };
  }

  // Tier 1B: Line-by-line delimited fast-path
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const regexItems: ParsedAccountCandidate[] = [];
  const unresolvedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const parsed = tryParseDelimitedLine(lines[i], i);
    if (parsed) {
      regexItems.push(parsed);
    } else {
      unresolvedLines.push(lines[i]);
    }
  }

  // Tier 1C: Key-value multi-line blocks for unresolved lines
  if (unresolvedLines.length > 0) {
    const kvItems = tryParseKeyValueBlocks(unresolvedLines.join('\n'));
    if (kvItems.length > 0) {
      regexItems.push(...kvItems);
      return {
        items: regexItems,
        stats: {
          total: regexItems.length,
          regexCount: regexItems.length,
          aiCount: 0,
          aiUsed: false,
        },
      };
    }
  }

  // Tier 2: Send unresolved messy lines to Cloudflare Workers AI
  let aiItems: ParsedAccountCandidate[] = [];
  let aiUsed = false;
  let aiNote: string | undefined;

  if (unresolvedLines.length > 0) {
    const aiRes = await parseWithWorkersAi(env, unresolvedLines.join('\n'), model);
    aiItems = aiRes.items;
    aiUsed = aiRes.aiUsed;
    aiNote = aiRes.aiError;
  }

  const allItems = [...regexItems, ...aiItems];
  return {
    items: allItems,
    stats: {
      total: allItems.length,
      regexCount: regexItems.length,
      aiCount: aiItems.length,
      aiUsed,
      aiNote,
    },
  };
}
