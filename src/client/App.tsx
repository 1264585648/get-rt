import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Link2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AccountItem, CollectionLink, DashboardStats, Supplier } from '../shared/types';
import { api } from './lib/api';
import { AccountStatusPill, LinkStatusPill, ParseSourceBadge } from './components/StatusPill';
import { CreateLinkModal } from './components/CreateLinkModal';
import { AccountInspector } from './components/AccountInspector';
import { CollectPortal } from './pages/CollectPortal';
import { SettingsView } from './pages/SettingsView';

type TabKey = 'dashboard' | 'accounts' | 'settings';

export default function App() {
  // Standalone Public Supplier Collection Portal route: /collect/:token
  const collectMatch = window.location.pathname.match(/^\/collect\/([^/]+)/);
  if (collectMatch) {
    return <CollectPortal token={decodeURIComponent(collectMatch[1])} />;
  }

  return <ProcurementConsole />;
}

function ProcurementConsole() {
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [links, setLinks] = useState<CollectionLink[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  // Account filters & selection
  const [statusFilter, setStatusFilter] = useState('all');
  const [linkFilter, setLinkFilter] = useState('all');
  const [searchQ, setSearchQ] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectingAccount, setInspectingAccount] = useState<AccountItem | null>(null);

  // Chunk verification progress
  const [verifyingProgress, setVerifyingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, sRes, lRes] = await Promise.all([
        api.getDashboard(),
        api.getSuppliers(),
        api.getLinks(),
      ]);
      setStats(dRes.stats);
      setSuppliers(sRes.suppliers);
      setLinks(lRes.links);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    const res = await api.getAccounts({
      status: statusFilter,
      link_id: linkFilter,
      q: searchQ,
    });
    setAccounts(res.accounts);
    if (inspectingAccount) {
      const refreshed = res.accounts.find((a) => a.id === inspectingAccount.id);
      if (refreshed) setInspectingAccount(refreshed);
    }
  }, [statusFilter, linkFilter, searchQ, inspectingAccount]);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (tab === 'accounts') {
      loadAccounts();
    }
  }, [tab, statusFilter, linkFilter, searchQ]);

  const copyLinkUrl = async (link: CollectionLink) => {
    const url = `${window.location.origin}/collect/${link.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(''), 1600);
  };

  const toggleLinkActive = async (link: CollectionLink) => {
    const nextStatus = link.status === 'active' ? 'disabled' : 'active';
    await api.updateLink(link.id, { status: nextStatus });
    loadCore();
  };

  const runVerifyChunked = async (ids: string[]) => {
    if (ids.length === 0) return;
    setVerifyingProgress({ done: 0, total: ids.length });
    const chunkSize = 10;
    try {
      for (let i = 0; i < ids.length; i += chunkSize) {
        const slice = ids.slice(i, i + chunkSize);
        await api.verifyChunk(slice);
        setVerifyingProgress({ done: Math.min(i + slice.length, ids.length), total: ids.length });
      }
      await Promise.all([loadCore(), loadAccounts()]);
      setSelectedIds(new Set());
    } finally {
      setVerifyingProgress(null);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === accounts.length && accounts.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(accounts.map((a) => a.id)));
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] pb-24">
      {/* Apple Frosted Glass Navigation */}
      <header className="apple-glass sticky top-0 z-30 border-b border-black/[0.06]">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6 sm:py-3.5">
          <div className="flex items-center justify-between gap-3">
            {/* Brand */}
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1D1D1F] text-white shadow-sm">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <div className="text-[15px] font-semibold tracking-tight text-[#1D1D1F]">
                  AccountHub
                </div>
                <div className="hidden text-[11px] text-[#86868B] sm:block">
                  采购端 · 反重力 RT 采集与验证
                </div>
              </div>
            </div>

            {/* Desktop Segmented Control Navigation */}
            <nav className="hidden items-center rounded-full bg-black/[0.05] p-1 md:flex">
              {(
                [
                  { key: 'dashboard', label: '工作台与链接', icon: <Link2 className="h-3.5 w-3.5" /> },
                  { key: 'accounts', label: '账号池与验证', icon: <Database className="h-3.5 w-3.5" /> },
                  { key: 'settings', label: '系统配置', icon: <Settings className="h-3.5 w-3.5" /> },
                ] as const
              ).map((item) => {
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => setTab(item.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-white text-[#1D1D1F] shadow-xs'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Primary CTA */}
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-[#0077ED] sm:px-4"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>生成链接</span>
            </button>
          </div>

          {/* Mobile Segmented Control */}
          <nav className="mt-2.5 grid grid-cols-3 rounded-xl bg-black/[0.05] p-1 md:hidden">
            {(
              [
                { key: 'dashboard', label: '工作台' },
                { key: 'accounts', label: '账号池' },
                { key: 'settings', label: '配置' },
              ] as const
            ).map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`rounded-lg py-1.5 text-xs font-medium transition ${
                    active ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto mt-5 max-w-6xl px-4 sm:mt-7 sm:px-6">
        {/* TAB 1: DASHBOARD & LINKS */}
        {tab === 'dashboard' && (
          <div className="space-y-6">
            {/* 4 KPI Cards */}
            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[
                {
                  label: '累计入库账号',
                  value: stats?.total_accounts ?? 0,
                  sub: `今日新增 +${stats?.today_accounts ?? 0}`,
                  accent: 'text-[#1D1D1F]',
                },
                {
                  label: '待验证 RT',
                  value: stats?.pending_verify ?? 0,
                  sub: '等待 RT + 高阶模型探活',
                  accent: 'text-[#FF9500]',
                },
                {
                  label: '验证通过（可交付）',
                  value: stats?.verified_count ?? 0,
                  sub: `已交付 ${stats?.delivered_count ?? 0} 条`,
                  accent: 'text-[#1E8E3E]',
                },
                {
                  label: '活跃采集链接',
                  value: stats?.active_links ?? 0,
                  sub: `异常失效 ${stats?.invalid_count ?? 0} 条`,
                  accent: 'text-[#0071E3]',
                },
              ].map((kpi) => (
                <div key={kpi.label} className="apple-card p-4 sm:p-5">
                  <div className="text-[11px] font-medium text-[#86868B] sm:text-xs">{kpi.label}</div>
                  <div
                    className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums sm:mt-2 sm:text-3xl ${kpi.accent}`}
                  >
                    {kpi.value}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#86868B]">{kpi.sub}</div>
                </div>
              ))}
            </section>

            {/* Links & Batches Section */}
            <section className="apple-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
                <div>
                  <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F]">
                    采购批次与专属采集链接
                  </h2>
                  <p className="text-xs text-[#86868B]">
                    把链接发给供应商或采购人，直接粘贴任意格式文本即可自动识别入库
                  </p>
                </div>
                <button
                  onClick={loadCore}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.06] hover:text-[#1D1D1F]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  刷新
                </button>
              </div>

              {links.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                    <Link2 className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#1D1D1F]">还没有创建采集链接</h3>
                  <p className="mt-1 text-xs text-[#86868B]">
                    点击右上角「生成采集链接」，绑定采购人与供应商后即可开始粘贴导入测试 RT。
                  </p>
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    创建第一条采集链接
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {links.map((link) => {
                    const submitted = link.submitted_count || 0;
                    const verified = link.verified_count || 0;
                    const expected = link.expected_count || 0;
                    const pct = expected > 0 ? Math.min(100, Math.round((submitted / expected) * 100)) : 100;

                    return (
                      <div
                        key={link.id}
                        className="flex flex-col justify-between gap-3 px-4 py-4 transition hover:bg-[#F5F5F7]/50 sm:flex-row sm:items-center sm:gap-4 sm:px-6"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#1D1D1F]">
                              {link.batch_name}
                            </span>
                            <LinkStatusPill status={link.status} />
                            <span className="rounded-full bg-[#AF52DE]/10 px-2 py-0.5 text-[11px] font-medium text-[#8944AB]">
                              反重力 RT
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#6E6E73]">
                            <span>采购人：{link.buyer_name}</span>
                            <span>·</span>
                            <span>供应商：{link.supplier_name}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              已入库 <strong className="text-[#1D1D1F]">{submitted}</strong>
                              {expected > 0 ? ` / ${expected}` : ''} 条 · 已验证{' '}
                              <strong className="text-[#1E8E3E]">{verified}</strong> 条
                            </span>
                          </div>
                          {expected > 0 && (
                            <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-black/[0.06]">
                              <div
                                className="h-full rounded-full bg-[#0071E3] transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => copyLinkUrl(link)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                          >
                            {copiedId === link.id ? (
                              <Check className="h-3.5 w-3.5 text-[#34C759]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-[#6E6E73]" />
                            )}
                            {copiedId === link.id ? '已复制' : '复制链接'}
                          </button>

                          <a
                            href={`/collect/${link.token}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-full bg-[#0071E3]/10 px-3 py-1.5 text-xs font-medium text-[#0071E3] hover:bg-[#0071E3]/15"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            粘贴页
                          </a>

                          <button
                            onClick={() => {
                              setLinkFilter(link.id);
                              setTab('accounts');
                            }}
                            className="rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                          >
                            查看账号
                          </button>

                          <button
                            onClick={() => toggleLinkActive(link)}
                            className="rounded-full px-2.5 py-1.5 text-xs font-medium text-[#86868B] hover:bg-black/[0.05] hover:text-[#1D1D1F]"
                          >
                            {link.status === 'active' ? '关闭' : '重新启用'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: ACCOUNTS VAULT & VERIFICATION */}
        {tab === 'accounts' && (
          <div className="space-y-4">
            {/* Filter bar */}
            <div className="apple-card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'all', label: '全部' },
                  { key: 'pending_verify', label: '待验证' },
                  { key: 'verified', label: '验证通过' },
                  { key: 'invalid', label: '验证失败' },
                  { key: 'delivered', label: '已交付' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setStatusFilter(f.key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      statusFilter === f.key
                        ? 'bg-[#1D1D1F] text-white'
                        : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <select
                  value={linkFilter}
                  onChange={(e) => setLinkFilter(e.target.value)}
                  className="apple-input w-full px-3 py-1.5 text-xs sm:w-auto"
                >
                  <option value="all">全部批次</option>
                  {links.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.batch_name}
                    </option>
                  ))}
                </select>

                <div className="relative w-full sm:w-52">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
                  <input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="搜索账号 / 批次 / 采购人"
                    className="apple-input w-full py-1.5 pr-3 pl-8 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Verification Progress Banner */}
            {verifyingProgress && (
              <div className="apple-card flex items-center justify-between gap-4 border-[#0071E3]/25 bg-[#0071E3]/[0.04] px-5 py-3.5">
                <div className="flex items-center gap-2.5 text-xs font-medium text-[#0071E3]">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  正在分片验证 RT 与高阶模型可用性（{verifyingProgress.done} / {verifyingProgress.total}）…
                </div>
                <div className="h-1.5 w-48 overflow-hidden rounded-full bg-[#0071E3]/15">
                  <div
                    className="h-full rounded-full bg-[#0071E3] transition-all"
                    style={{
                      width: `${Math.round((verifyingProgress.done / verifyingProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Accounts Table */}
            <div className="apple-card overflow-hidden">
              {accounts.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.04] text-[#86868B]">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-[#1D1D1F]">暂无符合条件的账号资产</p>
                  <p className="mt-1 text-xs text-[#86868B]">
                    打开任意采集链接粘贴账号后，数据将加密入库并显示在这里。
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Accounts Card List */}
                  <div className="divide-y divide-black/[0.05] md:hidden">
                    {accounts.map((acc) => (
                      <div
                        key={acc.id}
                        onClick={() => setInspectingAccount(acc)}
                        className="flex items-start gap-3 p-4 active:bg-[#F5F5F7]"
                      >
                        <div
                          className="pt-0.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(acc.id);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.has(acc.id)}
                            onChange={() => {}}
                            className="h-4 w-4 rounded accent-[#0071E3]"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-xs font-medium text-[#1D1D1F]">
                              {acc.account_plain_masked}
                            </span>
                            <AccountStatusPill status={acc.status} />
                          </div>
                          <div className="truncate font-mono text-[11px] text-[#6E6E73]">
                            RT: {acc.rt_masked}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#86868B]">
                            <span className="truncate">
                              {acc.batch_name || '-'} · {acc.supplier_name || '-'}
                            </span>
                            <ParseSourceBadge source={acc.parse_source} />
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
                        <th className="w-10 px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.size === accounts.length && accounts.length > 0}
                            onChange={toggleSelectAll}
                            className="h-3.5 w-3.5 rounded accent-[#0071E3]"
                          />
                        </th>
                        <th className="px-4 py-3 font-medium">账号（脱敏）</th>
                        <th className="px-4 py-3 font-medium">RT（脱敏）</th>
                        <th className="px-4 py-3 font-medium">批次 / 供应商</th>
                        <th className="px-4 py-3 font-medium">解析方式</th>
                        <th className="px-4 py-3 font-medium">状态</th>
                        <th className="px-4 py-3 font-medium">入库时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.05]">
                      {accounts.map((acc) => (
                        <tr
                          key={acc.id}
                          onClick={() => setInspectingAccount(acc)}
                          className="cursor-pointer transition hover:bg-[#F5F5F7]/70"
                        >
                          <td
                            className="px-4 py-3"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelect(acc.id);
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={selectedIds.has(acc.id)}
                              onChange={() => {}}
                              className="h-3.5 w-3.5 rounded accent-[#0071E3]"
                            />
                          </td>
                          <td className="px-4 py-3 font-mono font-medium text-[#1D1D1F]">
                            {acc.account_plain_masked}
                            <div className="mt-0.5 flex gap-1.5 font-sans text-[10px] text-[#86868B]">
                              <span>{acc.has_password ? '含密码' : '无密码'}</span>
                              <span>·</span>
                              <span>{acc.has_totp ? '含 2FA' : '无 2FA'}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#6E6E73]">{acc.rt_masked}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#1D1D1F]">{acc.batch_name || '-'}</div>
                            <div className="text-[11px] text-[#86868B]">
                              {acc.supplier_name || '-'} · {acc.buyer_name}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <ParseSourceBadge source={acc.parse_source} />
                          </td>
                          <td className="px-4 py-3">
                            <AccountStatusPill status={acc.status} />
                            {typeof acc.verify_summary?.message === 'string' && (
                              <div className="mt-0.5 max-w-[180px] truncate text-[10px] text-[#86868B]">
                                {acc.verify_summary.message}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#86868B]">
                            {acc.created_at}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: SETTINGS */}
        {tab === 'settings' && (
          <SettingsView suppliers={suppliers} onSuppliersChanged={loadCore} />
        )}
      </main>

      {/* Floating Apple Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed inset-x-4 bottom-5 z-40 sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:-translate-x-1/2">
          <div className="apple-glass flex items-center justify-between gap-2 rounded-full border border-black/[0.08] px-4 py-2.5 shadow-[0_12px_40px_rgba(0,0,0,0.14)] sm:gap-3 sm:px-5">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#1D1D1F] tabular-nums">
              <CheckCircle2 className="h-4 w-4 text-[#0071E3]" />
              已选 {selectedIds.size}
            </span>
            <div className="hidden h-4 w-px bg-black/10 sm:block" />
            <div className="flex items-center gap-1.5">
              <button
                disabled={Boolean(verifyingProgress)}
                onClick={() => runVerifyChunked(Array.from(selectedIds))}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#0077ED] disabled:opacity-50 sm:px-4"
              >
                <Play className="h-3 w-3" />
                批量验证
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="rounded-full px-2.5 py-1.5 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05] sm:px-3"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Link Modal */}
      {showCreateModal && (
        <CreateLinkModal
          suppliers={suppliers}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            loadCore();
          }}
        />
      )}

      {/* Account Inspector Drawer */}
      {inspectingAccount && (
        <AccountInspector
          account={inspectingAccount}
          onClose={() => setInspectingAccount(null)}
          onUpdated={() => {
            loadCore();
            loadAccounts();
          }}
          onVerifySingle={async (id) => {
            await runVerifyChunked([id]);
          }}
        />
      )}
    </div>
  );
}
