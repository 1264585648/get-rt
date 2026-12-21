import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileUp,
  History,
  Lock,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AccountStatus, ParsedAccountCandidate } from '../../shared/types';
import { api } from '../lib/api';
import { AccountStatusPill, ParseSourceBadge } from '../components/StatusPill';

const SAMPLE_MIXED_TEXT = `alice.demo01@gmail.com----Pass#2026A----JBSWY3DPEHPK3PXP----1//0gDEMO_RT_98a7bc6543210fedcba987654321
bob.demo02@gmail.com | MySecr3t! | MZXW6YTBOI====== | 1//0gDEMO_RT_11223344556677889900aabbccdd
账号: carol.demo03@gmail.com
密码: CarolPwd888
2FA: NB2HI4DTHIXS653XO4
RT: 1//0gDEMO_RT_ffeeddccbbaa998877665544332211`;

export function CollectPortal({ token }: { token: string }) {
  const [loadingChannel, setLoadingChannel] = useState(true);
  const [channelError, setChannelError] = useState('');
  const [channel, setChannel] = useState<{
    batch_name: string;
    buyer_name: string;
    supplier_name: string;
    supplier_code: string;
    provider_code: string;
    expected_count: number;
    submitted_count: number;
    expires_at: string | null;
  } | null>(null);

  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [candidates, setCandidates] = useState<ParsedAccountCandidate[]>([]);
  const [parseStats, setParseStats] = useState<{
    total: number;
    regexCount: number;
    aiCount: number;
    aiUsed: boolean;
    aiNote?: string;
    duplicateCount: number;
    warningCount: number;
  } | null>(null);

  const [history, setHistory] = useState<
    Array<{
      id: string;
      account_plain_masked: string;
      rt_masked: string;
      has_password: boolean;
      has_totp: boolean;
      status: AccountStatus;
      parse_source: 'regex' | 'workers_ai' | 'manual';
      created_at: string;
    }>
  >([]);

  const [onlyIssues, setOnlyIssues] = useState(false);
  // 首次录入默认全明文展示，方便录入人逐项对比校对
  const [revealSecrets, setRevealSecrets] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{
    inserted: number;
    skippedDuplicates: number;
    skippedInvalid: number;
    batchName: string;
  } | null>(null);

  const loadChannel = useCallback(() => {
    setLoadingChannel(true);
    api
      .getCollectChannel(token)
      .then((res) => {
        setChannel(res.channel);
        setHistory(res.history || []);
      })
      .catch((err) => setChannelError(err instanceof Error ? err.message : '无法加载采集通道'))
      .finally(() => setLoadingChannel(false));
  }, [token]);

  useEffect(() => {
    loadChannel();
  }, [loadChannel]);

  const runParse = async (forceAi = false) => {
    if (!rawText.trim()) return;
    setParseError('');
    setParsing(true);
    try {
      const res = await api.parseCollectText(token, rawText, forceAi);
      setCandidates(res.items);
      setParseStats(res.stats);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '解析失败');
    } finally {
      setParsing(false);
    }
  };

  const handleFileDrop = async (e: React.DragEvent | React.ChangeEvent<HTMLInputElement>) => {
    let file: File | null = null;
    if ('dataTransfer' in e) {
      e.preventDefault();
      file = e.dataTransfer.files?.[0] || null;
    } else {
      file = e.target.files?.[0] || null;
    }
    if (!file) return;
    const text = await file.text();
    setRawText((prev) => (prev ? `${prev}\n${text}` : text));
  };

  const updateCell = (
    id: string,
    field: 'account' | 'password' | 'totp_secret' | 'refresh_token',
    value: string
  ) => {
    setCandidates((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, [field]: value, parse_source: 'manual' as const };
        const warnings: string[] = [];
        if (!next.account.trim()) warnings.push('缺少账号');
        if (!next.password.trim()) warnings.push('缺少密码');
        if (!next.totp_secret.trim()) warnings.push('缺少 2FA 密钥');
        if (!next.refresh_token.trim()) warnings.push('缺少 RT');
        return { ...next, warnings };
      })
    );
  };

  const removeCandidate = (id: string) => {
    setCandidates((prev) => prev.filter((c) => c.id !== id));
  };

  const validSubmittable = candidates.filter(
    (c) => !c.is_duplicate && c.account.trim() && c.refresh_token.trim()
  );

  const handleConfirmSubmit = async () => {
    if (validSubmittable.length === 0) return;
    setSubmitting(true);
    setParseError('');
    try {
      const res = await api.submitCollectItems(
        token,
        validSubmittable.map((c) => ({
          account: c.account,
          password: c.password,
          totp_secret: c.totp_secret,
          refresh_token: c.refresh_token,
          parse_source: c.parse_source,
        }))
      );
      setReceipt(res);
      setCandidates([]);
      setRawText('');
      loadChannel();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '提交入库失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingChannel) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
        <div className="text-sm text-[#86868B]">正在加载专属采集通道…</div>
      </div>
    );
  }

  if (channelError || !channel) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-6">
        <div className="apple-card max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-[#1D1D1F]">链接不可用</h1>
          <p className="mt-2 text-sm text-[#6E6E73]">{channelError || '该采集链接无效'}</p>
        </div>
      </div>
    );
  }

  const displayedCandidates = onlyIssues
    ? candidates.filter((c) => c.is_duplicate || c.warnings.length > 0)
    : candidates;

  return (
    <div className="min-h-screen bg-[#F5F5F7] pb-16">
      {/* Apple Frosted Glass Top Bar */}
      <header className="apple-glass sticky top-0 z-30 border-b border-black/[0.06]">
        <div className="mx-auto flex max-w-5xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1D1D1F] text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight text-[#1D1D1F]">
                账号采集 · {channel.batch_name}
              </div>
              <div className="truncate text-[11px] text-[#86868B]">
                粘贴任意格式文本，自动识别账号 / 密码 / 2FA / RT
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
            <span className="rounded-full border border-black/[0.06] bg-white px-2.5 py-0.5 font-medium text-[#1D1D1F]">
              采购人：{channel.buyer_name}
            </span>
            <span className="rounded-full border border-black/[0.06] bg-white px-2.5 py-0.5 font-medium text-[#1D1D1F]">
              供应商：{channel.supplier_name}
            </span>
            <span className="rounded-full bg-[#AF52DE]/10 px-2.5 py-0.5 font-medium text-[#8944AB]">
              反重力 RT
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto mt-5 max-w-5xl space-y-5 px-4 sm:mt-8 sm:space-y-6 sm:px-6">
        {receipt ? (
          <div className="apple-card mx-auto max-w-xl p-10 text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#34C759]/12 text-[#34C759]">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">提交入库成功</h2>
            <p className="mt-2 text-sm text-[#6E6E73]">
              批次「{receipt.batchName}」已加密存入账号池，采购端可立即进行 RT 与高阶模型验证。
            </p>
            <div className="mt-6 grid grid-cols-3 gap-3 rounded-2xl bg-[#F5F5F7] p-4">
              <div>
                <div className="text-xs text-[#86868B]">成功入库</div>
                <div className="mt-1 text-2xl font-semibold text-[#1E8E3E] tabular-nums">
                  {receipt.inserted}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#86868B]">重复跳过</div>
                <div className="mt-1 text-2xl font-semibold text-[#FF9500] tabular-nums">
                  {receipt.skippedDuplicates}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#86868B]">无效跳过</div>
                <div className="mt-1 text-2xl font-semibold text-[#86868B] tabular-nums">
                  {receipt.skippedInvalid}
                </div>
              </div>
            </div>
            <button
              onClick={() => setReceipt(null)}
              className="mt-7 rounded-full bg-[#0071E3] px-6 py-2.5 text-sm font-medium text-white transition hover:bg-[#0077ED]"
            >
              继续粘贴提交下一批
            </button>
          </div>
        ) : (
          <>
            {/* Paste Card */}
            <section
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleFileDrop}
              className="apple-card relative overflow-hidden p-4 sm:p-6"
            >
              {parsing && <div className="ai-shimmer absolute inset-x-0 top-0 h-1" />}

              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#1D1D1F] sm:text-[16px]">
                    1. 粘贴原始账号文本
                  </h2>
                  <p className="text-xs text-[#86868B]">
                    兼容 ----、|、Tab、JSON、多行中文键值块或聊天记录
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRawText(SAMPLE_MIXED_TEXT)}
                    className="rounded-lg bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#6E6E73] transition hover:bg-black/[0.06] hover:text-[#1D1D1F]"
                  >
                    填入示例
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-black/[0.06]">
                    <FileUp className="h-3.5 w-3.5 text-[#0071E3]" />
                    导入文件
                    <input
                      type="file"
                      accept=".txt,.csv,.json"
                      className="hidden"
                      onChange={handleFileDrop}
                    />
                  </label>
                </div>
              </div>

              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    runParse(false);
                  }
                }}
                placeholder="直接粘贴账号、密码、2FA 密钥和 RT，支持多行批量粘贴…"
                className="apple-input w-full resize-y p-3.5 font-mono text-xs leading-relaxed text-[#1D1D1F] placeholder:font-sans placeholder:text-[#86868B] sm:p-4"
              />

              {parseError && (
                <div className="mt-3 rounded-xl bg-[#FF3B30]/10 px-4 py-2.5 text-xs font-medium text-[#D70015]">
                  {parseError}
                </div>
              )}

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-[#86868B]">
                  当前批次已累计入库 <strong className="text-[#1D1D1F] tabular-nums">{channel.submitted_count}</strong> 条
                  {channel.expected_count > 0 && (
                    <> / 预期 <span className="tabular-nums">{channel.expected_count}</span> 条</>
                  )}
                </div>

                <button
                  type="button"
                  disabled={parsing || !rawText.trim()}
                  onClick={() => runParse(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0071E3] px-6 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-[#0077ED] disabled:opacity-40 sm:w-auto sm:py-2"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {parsing ? '正在智能识别…' : '智能识别'}
                </button>
              </div>
            </section>

            {/* Preview & Edit Table */}
            {candidates.length > 0 && (
              <section className="apple-card overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-black/[0.06] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
                      2. 结构化校对预览
                    </h2>
                    <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-xs font-medium text-[#1D1D1F] tabular-nums">
                      共 {candidates.length} 条
                    </span>
                    <span className="rounded-full bg-[#34C759]/12 px-2.5 py-0.5 text-xs font-medium text-[#1E8E3E] tabular-nums">
                      可入库 {validSubmittable.length}
                    </span>
                    {parseStats && parseStats.duplicateCount > 0 && (
                      <span className="rounded-full bg-[#FF9500]/12 px-2.5 py-0.5 text-xs font-medium text-[#B26A00] tabular-nums">
                        重复 {parseStats.duplicateCount}
                      </span>
                    )}
                    {parseStats?.aiNote && (
                      <span className="text-[11px] text-[#86868B]">{parseStats.aiNote}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealSecrets((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                    >
                      {revealSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {revealSecrets ? '隐藏敏感列' : '展开明文'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyIssues((v) => !v)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        onlyIssues
                          ? 'bg-[#FF9500]/15 text-[#B26A00]'
                          : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      仅看异常/重复
                    </button>
                  </div>
                </div>

                {/* Mobile Card List */}
                <div className="divide-y divide-black/[0.06] md:hidden">
                  {displayedCandidates.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`space-y-2.5 p-4 ${
                        item.is_duplicate
                          ? 'bg-[#FF9500]/[0.04]'
                          : item.warnings.length > 0
                          ? 'bg-[#FF3B30]/[0.02]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-[#86868B] tabular-nums">
                            #{idx + 1}
                          </span>
                          <ParseSourceBadge source={item.parse_source} />
                          {item.is_duplicate ? (
                            <span className="whitespace-nowrap rounded-full bg-[#FF9500]/15 px-2 py-0.5 text-[11px] font-medium text-[#B26A00]">
                              {item.duplicate_reason || '重复'}
                            </span>
                          ) : item.warnings.length > 0 ? (
                            item.warnings.map((w) => (
                              <span
                                key={w}
                                className="whitespace-nowrap rounded-full bg-[#FF3B30]/10 px-2 py-0.5 text-[11px] font-medium text-[#D70015]"
                              >
                                {w}
                              </span>
                            ))
                          ) : (
                            <span className="whitespace-nowrap rounded-full bg-[#34C759]/12 px-2 py-0.5 text-[11px] font-medium text-[#1E8E3E]">
                              正常
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCandidate(item.id)}
                          className="rounded-lg p-1.5 text-[#86868B] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        <div>
                          <label className="mb-0.5 block text-[10px] text-[#86868B]">账号 / 邮箱</label>
                          <input
                            value={item.account}
                            onChange={(e) => updateCell(item.id, 'account', e.target.value)}
                            className="apple-input w-full px-3 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[10px] text-[#86868B]">密码</label>
                            <input
                              type={revealSecrets ? 'text' : 'password'}
                              value={item.password}
                              onChange={(e) => updateCell(item.id, 'password', e.target.value)}
                              placeholder="无"
                              className="apple-input w-full px-3 py-1.5 font-mono text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] text-[#86868B]">2FA 密钥</label>
                            <input
                              value={
                                revealSecrets
                                  ? item.totp_secret
                                  : item.totp_secret
                                  ? `${item.totp_secret.slice(0, 4)}••••`
                                  : ''
                              }
                              readOnly={!revealSecrets}
                              onChange={(e) => updateCell(item.id, 'totp_secret', e.target.value)}
                              placeholder="无 2FA"
                              className="apple-input w-full px-3 py-1.5 font-mono text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] text-[#86868B]">Refresh Token (RT)</label>
                          <input
                            value={
                              revealSecrets
                                ? item.refresh_token
                                : item.refresh_token
                                ? `${item.refresh_token.slice(0, 10)}…${item.refresh_token.slice(-6)}`
                                : ''
                            }
                            readOnly={!revealSecrets}
                            onChange={(e) => updateCell(item.id, 'refresh_token', e.target.value)}
                            placeholder="缺失 RT"
                            className="apple-input w-full px-3 py-1.5 font-mono text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-black/[0.06] bg-[#FAFAFC] text-[#86868B]">
                        <th className="px-4 py-3 font-medium">#</th>
                        <th className="px-4 py-3 font-medium">账号 / 邮箱</th>
                        <th className="px-4 py-3 font-medium">密码</th>
                        <th className="px-4 py-3 font-medium">2FA 密钥</th>
                        <th className="px-4 py-3 font-medium">Refresh Token (RT)</th>
                        <th className="px-4 py-3 font-medium">来源 / 状态</th>
                        <th className="px-4 py-3 text-right font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.05]">
                      {displayedCandidates.map((item, idx) => (
                        <tr
                          key={item.id}
                          className={
                            item.is_duplicate
                              ? 'bg-[#FF9500]/[0.04]'
                              : item.warnings.length > 0
                              ? 'bg-[#FF3B30]/[0.02]'
                              : 'hover:bg-[#F5F5F7]/60'
                          }
                        >
                          <td className="px-4 py-2.5 text-[#86868B] tabular-nums">{idx + 1}</td>
                          <td className="px-4 py-2.5">
                            <input
                              value={item.account}
                              onChange={(e) => updateCell(item.id, 'account', e.target.value)}
                              className="w-48 rounded-lg border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#1D1D1F] hover:border-black/10 focus:border-[#0071E3] focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              type={revealSecrets ? 'text' : 'password'}
                              value={item.password}
                              onChange={(e) => updateCell(item.id, 'password', e.target.value)}
                              placeholder="无"
                              className="w-32 rounded-lg border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#1D1D1F] hover:border-black/10 focus:border-[#0071E3] focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              value={
                                revealSecrets
                                  ? item.totp_secret
                                  : item.totp_secret
                                  ? `${item.totp_secret.slice(0, 4)}••••${item.totp_secret.slice(-4)}`
                                  : ''
                              }
                              readOnly={!revealSecrets}
                              onChange={(e) => updateCell(item.id, 'totp_secret', e.target.value)}
                              placeholder="无 2FA"
                              className="w-36 rounded-lg border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#1D1D1F] hover:border-black/10 focus:border-[#0071E3] focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              value={
                                revealSecrets
                                  ? item.refresh_token
                                  : item.refresh_token
                                  ? `${item.refresh_token.slice(0, 10)}…${item.refresh_token.slice(-6)}`
                                  : ''
                              }
                              readOnly={!revealSecrets}
                              onChange={(e) => updateCell(item.id, 'refresh_token', e.target.value)}
                              placeholder="缺失 RT"
                              className="w-44 rounded-lg border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#1D1D1F] hover:border-black/10 focus:border-[#0071E3] focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ParseSourceBadge source={item.parse_source} />
                              {item.is_duplicate ? (
                                <span className="whitespace-nowrap rounded-full bg-[#FF9500]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#B26A00]">
                                  {item.duplicate_reason || '重复'}
                                </span>
                              ) : item.warnings.length > 0 ? (
                                item.warnings.map((w) => (
                                  <span
                                    key={w}
                                    className="whitespace-nowrap rounded-full bg-[#FF3B30]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#D70015]"
                                  >
                                    {w}
                                  </span>
                                ))
                              ) : (
                                <span className="whitespace-nowrap rounded-full bg-[#34C759]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#1E8E3E]">
                                  正常
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => removeCandidate(item.id)}
                              className="rounded-lg p-1.5 text-[#86868B] transition hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                              title="移除此行"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col gap-3 border-t border-black/[0.06] bg-[#FAFAFC] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="text-xs text-[#6E6E73]">
                    首次录入默认全明文展示，可直接修改核对；提交入库后自动加密脱敏。
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setCandidates([])}
                      className="flex-1 rounded-full px-4 py-2 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05] sm:flex-none"
                    >
                      清空重来
                    </button>
                    <button
                      type="button"
                      disabled={submitting || validSubmittable.length === 0}
                      onClick={handleConfirmSubmit}
                      className="flex-1 rounded-full bg-[#34C759] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#2DB84D] disabled:opacity-40 sm:flex-none sm:px-6 sm:py-2"
                    >
                      {submitting
                        ? '正在加密入库…'
                        : `确认提交 ${validSubmittable.length} 条`}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {/* Historical Imports for this Link (Always Masked / Ciphertext) */}
        <section className="apple-card overflow-hidden">
          <div className="flex flex-col gap-2 border-b border-black/[0.06] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#6E6E73]" />
              <h2 className="text-[15px] font-semibold text-[#1D1D1F]">本通道历史导入记录</h2>
              <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-xs font-medium text-[#1D1D1F] tabular-nums">
                {history.length} 条
              </span>
            </div>
            <span className="inline-flex w-fit items-center gap-1 rounded-full bg-black/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#6E6E73]">
              <Lock className="h-3 w-3 text-[#86868B]" />
              已加密入库 · 仅密文脱敏展示
            </span>
          </div>

          {history.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#86868B]">
              当前采集链接暂无历史导入记录
            </div>
          ) : (
            <>
              {/* Mobile History Cards */}
              <div className="divide-y divide-black/[0.05] md:hidden">
                {history.map((row, idx) => (
                  <div key={row.id} className="space-y-1.5 p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono font-medium text-[#1D1D1F]">
                        #{idx + 1} {row.account_plain_masked}
                      </span>
                      <AccountStatusPill status={row.status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#6E6E73]">
                      <span className="truncate">RT: {row.rt_masked}</span>
                      <ParseSourceBadge source={row.parse_source} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#86868B]">
                      <span>
                        密码 {row.has_password ? '••••' : '—'} · 2FA {row.has_totp ? '••••' : '—'}
                      </span>
                      <span className="font-mono">{row.created_at}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop History Table */}
              <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/[0.06] bg-[#FAFAFC] text-[#86868B]">
                    <th className="px-5 py-3 font-medium">#</th>
                    <th className="px-4 py-3 font-medium">账号（脱敏）</th>
                    <th className="px-4 py-3 font-medium">密码</th>
                    <th className="px-4 py-3 font-medium">2FA 密钥</th>
                    <th className="px-4 py-3 font-medium">Refresh Token（脱敏）</th>
                    <th className="px-4 py-3 font-medium">来源 / 状态</th>
                    <th className="px-5 py-3 font-medium">入库时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05]">
                  {history.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-[#F5F5F7]/50">
                      <td className="px-5 py-3 text-[#86868B] tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-3 font-mono font-medium text-[#1D1D1F]">
                        {row.account_plain_masked}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#86868B]">
                        {row.has_password ? '••••••••' : '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#86868B]">
                        {row.has_totp ? '••••••••' : '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#6E6E73]">{row.rt_masked}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <ParseSourceBadge source={row.parse_source} />
                          <AccountStatusPill status={row.status} />
                        </div>
                      </td>
                      <td className="px-5 py-3 font-mono text-[11px] text-[#86868B]">
                        {row.created_at}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
