import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Link2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AccountItem,
  CollectionLink,
  DashboardStats,
  Supplier,
  UpgradeOrder,
} from '../shared/types';
import { api } from './lib/api';
import { HealthPill, LinkStatusPill, StagePill, TierPill } from './components/StatusPill';
import { CreateLinkModal } from './components/CreateLinkModal';
import { EditLinkModal } from './components/EditLinkModal';
import {
  BatchStatusModal,
  DispatchUpgradeModal,
  MarkDeliveredModal,
} from './components/LifecycleModals';
import { AccountInspector } from './components/AccountInspector';
import { CollectPortal } from './pages/CollectPortal';
import { UpgradePortal } from './pages/UpgradePortal';
import { SettingsView } from './pages/SettingsView';

type TabKey = 'dashboard' | 'accounts' | 'settings';

export default function App() {
  // 1. Standalone Public Supplier Collection Portal: /collect/:token
  const collectMatch = window.location.pathname.match(/^\/collect\/([^/]+)/);
  if (collectMatch) {
    return <CollectPortal token={decodeURIComponent(collectMatch[1])} />;
  }

  // 2. Standalone Public Upgrade Supplier Portal: /upgrade/:token
  const upgradeMatch = window.location.pathname.match(/^\/upgrade\/([^/]+)/);
  if (upgradeMatch) {
    return <UpgradePortal token={decodeURIComponent(upgradeMatch[1])} />;
  }

  return <ProcurementConsole />;
}

function ProcurementConsole() {
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [dashSubTab, setDashSubTab] = useState<'collect' | 'upgrade'>('collect');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [links, setLinks] = useState<CollectionLink[]>([]);
  const [upgradeOrders, setUpgradeOrders] = useState<UpgradeOrder[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingLink, setEditingLink] = useState<CollectionLink | null>(null);
  const [copiedId, setCopiedId] = useState('');

  // Account filters & selection
  const [viewFilter, setViewFilter] = useState('all');
  const [linkFilter, setLinkFilter] = useState('all');
  const [searchQ, setSearchQ] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectingAccount, setInspectingAccount] = useState<AccountItem | null>(null);

  // Bulk action modals
  const [showDispatchUpgrade, setShowDispatchUpgrade] = useState(false);
  const [showMarkDelivered, setShowMarkDelivered] = useState(false);
  const [showBatchStatus, setShowBatchStatus] = useState(false);

  const [verifyingProgress, setVerifyingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, sRes, lRes, uRes] = await Promise.all([
        api.getDashboard(),
        api.getSuppliers(),
        api.getLinks(),
        api.getUpgradeOrders(),
      ]);
      setStats(dRes.stats);
      setSuppliers(sRes.suppliers);
      setLinks(lRes.links);
      setUpgradeOrders(uRes.orders);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    const res = await api.getAccounts({
      view: viewFilter,
      link_id: linkFilter,
      q: searchQ,
    });
    setAccounts(res.accounts);
    if (inspectingAccount) {
      const refreshed = res.accounts.find((a) => a.id === inspectingAccount.id);
      if (refreshed) setInspectingAccount(refreshed);
    }
  }, [viewFilter, linkFilter, searchQ, inspectingAccount]);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (tab === 'accounts') {
      loadAccounts();
    }
  }, [tab, viewFilter, linkFilter, searchQ]);

  const copyUrl = async (id: string, path: string) => {
    const url = `${window.location.origin}${path}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(id);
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
    <div className="min-h-screen bg-[#F5F5F7] pb-28">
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
                  采购端 · 采集 / 升 Ultra 派单 / 交付全链路
                </div>
              </div>
            </div>

            {/* Desktop Segmented Control Navigation */}
            <nav className="hidden items-center rounded-full bg-black/[0.05] p-1 md:flex">
              {(
                [
                  { key: 'dashboard', label: '工作台与派单', icon: <Link2 className="h-3.5 w-3.5" /> },
                  { key: 'accounts', label: '账号池与流转', icon: <Database className="h-3.5 w-3.5" /> },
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
              <span>生成采集链接</span>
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
        {/* TAB 1: DASHBOARD & LINKS / UPGRADE ORDERS */}
        {tab === 'dashboard' && (
          <div className="space-y-6">
            {/* 4 Workflow KPI Cards */}
            <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {[
                {
                  label: 'Free 待充值',
                  value: stats?.free_in_stock ?? 0,
                  sub: `待首验 ${stats?.pending_verify ?? 0} · 总入库 ${stats?.total_accounts ?? 0}`,
                  accent: 'text-[#1D1D1F]',
                  jump: 'free_pending',
                },
                {
                  label: '升级中（派单）',
                  value: stats?.recharging_count ?? 0,
                  sub: `共 ${upgradeOrders.length} 个升级派单`,
                  accent: 'text-[#5856D6]',
                  jump: 'recharging',
                },
                {
                  label: 'Ultra 母号待交付',
                  value: stats?.ultra_ready ?? 0,
                  sub: `累计已交付 ${stats?.delivered_count ?? 0} 个`,
                  accent: 'text-[#1E8E3E]',
                  jump: 'ultra_ready',
                },
                {
                  label: '风控异常 / 活跃链接',
                  value: stats?.risk_count ?? 0,
                  sub: `活跃采集链接 ${stats?.active_links ?? 0} 条`,
                  accent: 'text-[#FF9500]',
                  jump: 'risk',
                },
              ].map((kpi) => (
                <button
                  key={kpi.label}
                  onClick={() => {
                    setViewFilter(kpi.jump);
                    setTab('accounts');
                  }}
                  className="apple-card p-4 text-left transition hover:shadow-md sm:p-5"
                >
                  <div className="text-[11px] font-medium text-[#86868B] sm:text-xs">{kpi.label}</div>
                  <div
                    className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums sm:mt-2 sm:text-3xl ${kpi.accent}`}
                  >
                    {kpi.value}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#86868B]">{kpi.sub}</div>
                </button>
              ))}
            </section>

            {/* Links vs Upgrade Orders Switcher */}
            <section className="apple-card overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-black/[0.06] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div className="flex items-center gap-1 rounded-full bg-black/[0.05] p-1 w-fit">
                  <button
                    onClick={() => setDashSubTab('collect')}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      dashSubTab === 'collect'
                        ? 'bg-white text-[#1D1D1F] shadow-xs'
                        : 'text-[#6E6E73]'
                    }`}
                  >
                    采购采集链接 ({links.length})
                  </button>
                  <button
                    onClick={() => setDashSubTab('upgrade')}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                      dashSubTab === 'upgrade'
                        ? 'bg-white text-[#1D1D1F] shadow-xs'
                        : 'text-[#6E6E73]'
                    }`}
                  >
                    升级订阅派单 ({upgradeOrders.length})
                  </button>
                </div>

                <button
                  onClick={loadCore}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  刷新
                </button>
              </div>

              {dashSubTab === 'collect' ? (
                links.length === 0 ? (
                  <div className="px-6 py-16 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071E3]/10 text-[#0071E3]">
                      <Link2 className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#1D1D1F]">还没有创建采集链接</h3>
                    <p className="mt-1 text-xs text-[#86868B]">
                      点击右上角「生成采集链接」，绑定采购人与供应商后即可开始粘贴导入。
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-black/[0.05]">
                    {links.map((link) => {
                      const submitted = link.submitted_count || 0;
                      const verified = link.verified_count || 0;
                      const expected = link.expected_count || 0;
                      const pct =
                        expected > 0 ? Math.min(100, Math.round((submitted / expected) * 100)) : 100;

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
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6E6E73]">
                              <span>采购人：{link.buyer_name}</span>
                              <span>·</span>
                              <span>供应商：{link.supplier_name}</span>
                              <span>·</span>
                              <span className="tabular-nums">
                                入库 <strong className="text-[#1D1D1F]">{submitted}</strong>
                                {expected > 0 ? `/${expected}` : ''} · 正常{' '}
                                <strong className="text-[#1E8E3E]">{verified}</strong>
                              </span>
                            </div>
                            {expected > 0 && (
                              <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-black/[0.06]">
                                <div
                                  className="h-full rounded-full bg-[#0071E3]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <button
                              onClick={() => setEditingLink(link)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                            >
                              <Pencil className="h-3 w-3 text-[#6E6E73]" />
                              编辑
                            </button>

                            <button
                              onClick={() => copyUrl(link.id, `/collect/${link.token}`)}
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
                                setViewFilter('all');
                                setTab('accounts');
                              }}
                              className="rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                            >
                              看账号
                            </button>

                            <button
                              onClick={() => toggleLinkActive(link)}
                              className="rounded-full px-2.5 py-1.5 text-xs font-medium text-[#86868B] hover:bg-black/[0.05] hover:text-[#1D1D1F]"
                            >
                              {link.status === 'active' ? '关闭' : '启用'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : upgradeOrders.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#AF52DE]/10 text-[#8944AB]">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#1D1D1F]">暂无升级订阅派单</h3>
                  <p className="mt-1 text-xs text-[#86868B]">
                    在「账号池」中勾选 Free 普号，点击底部「划拨升 Ultra」即可自动生成发给升级供应商的专属链接。
                  </p>
                  <button
                    onClick={() => {
                      setViewFilter('free_pending');
                      setTab('accounts');
                    }}
                    className="mt-4 rounded-full bg-[#AF52DE] px-5 py-2 text-xs font-medium text-white hover:bg-[#9B42C9]"
                  >
                    去账号池划拨普号
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {upgradeOrders.map((ord) => {
                    const pct =
                      ord.total_count > 0
                        ? Math.round((ord.upgraded_count / ord.total_count) * 100)
                        : 0;
                    return (
                      <div
                        key={ord.id}
                        className="flex flex-col justify-between gap-3 px-4 py-4 transition hover:bg-[#F5F5F7]/50 sm:flex-row sm:items-center sm:px-6"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#1D1D1F]">{ord.title}</span>
                            <span className="rounded-full bg-[#5856D6]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#4338CA]">
                              升级商：{ord.recharge_supplier_name}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-[#6E6E73] tabular-nums">
                            <span>采购人：{ord.buyer_name}</span>
                            <span>·</span>
                            <span>
                              进度：<strong className="text-[#1E8E3E]">{ord.upgraded_count}</strong> /{' '}
                              {ord.total_count} 已升 Ultra
                            </span>
                            {ord.risk_count > 0 && (
                              <span className="text-[#FF9500]">· 异常 {ord.risk_count}</span>
                            )}
                          </div>
                          <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-black/[0.06]">
                            <div
                              className="h-full rounded-full bg-[#34C759]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => copyUrl(ord.id, `/upgrade/${ord.token}`)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                          >
                            {copiedId === ord.id ? (
                              <Check className="h-3.5 w-3.5 text-[#34C759]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-[#6E6E73]" />
                            )}
                            {copiedId === ord.id ? '已复制' : '复制升级链接'}
                          </button>
                          <a
                            href={`/upgrade/${ord.token}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-full bg-[#AF52DE]/10 px-3 py-1.5 text-xs font-medium text-[#8944AB] hover:bg-[#AF52DE]/15"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            打开升级工作台
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: ACCOUNTS VAULT & LIFECYCLE */}
        {tab === 'accounts' && (
          <div className="space-y-4">
            {/* Workflow Filter Bar */}
            <div className="apple-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {[
                  { key: 'all', label: '全部' },
                  { key: 'pending_verify', label: '待验证' },
                  { key: 'free_pending', label: 'Free 待充值' },
                  { key: 'recharging', label: '升级中' },
                  { key: 'ultra_ready', label: 'Ultra 待交付' },
                  { key: 'delivered', label: '已交付' },
                  { key: 'risk', label: '风控异常' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setViewFilter(f.key)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      viewFilter === f.key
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
                  <option value="all">全部采集批次</option>
                  {links.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.batch_name}
                    </option>
                  ))}
                </select>

                <div className="relative w-full sm:w-48">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
                  <input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="搜账号 / 批次 / 交付对象"
                    className="apple-input w-full py-1.5 pr-3 pl-8 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Verification Progress */}
            {verifyingProgress && (
              <div className="apple-card flex items-center justify-between gap-4 border-[#0071E3]/25 bg-[#0071E3]/[0.04] px-5 py-3.5">
                <div className="flex items-center gap-2.5 text-xs font-medium text-[#0071E3]">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  正在分片验证 RT 与 Cloud Code 等级（{verifyingProgress.done} / {verifyingProgress.total}）…
                </div>
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-[#0071E3]/15">
                  <div
                    className="h-full rounded-full bg-[#0071E3]"
                    style={{
                      width: `${Math.round((verifyingProgress.done / verifyingProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Accounts Table / Mobile Cards */}
            <div className="apple-card overflow-hidden">
              {accounts.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.04] text-[#86868B]">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-[#1D1D1F]">当前筛选下暂无账号</p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards */}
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
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-xs font-medium text-[#1D1D1F]">
                              {acc.account_plain_masked}
                            </span>
                            <TierPill tier={acc.tier_status} />
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <HealthPill status={acc.health_status} />
                            <StagePill
                              stage={acc.workflow_stage}
                              rechargeSupplierName={acc.recharge_supplier_name}
                              deliveredTo={acc.delivered_to}
                            />
                          </div>
                          <div className="truncate text-[11px] text-[#86868B]">
                            {acc.batch_name || '-'} · {acc.supplier_name || '-'}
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
                          <th className="px-4 py-3 font-medium">形态 / 健康</th>
                          <th className="px-4 py-3 font-medium">流转归属</th>
                          <th className="px-4 py-3 font-medium">批次 / 原号供应商</th>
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
                              <div className="mt-0.5 font-mono text-[10px] text-[#86868B]">
                                {acc.rt_masked}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                <TierPill tier={acc.tier_status} />
                                <HealthPill status={acc.health_status} />
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <StagePill
                                stage={acc.workflow_stage}
                                rechargeSupplierName={acc.recharge_supplier_name}
                                deliveredTo={acc.delivered_to}
                              />
                              {acc.upgrade_note && (
                                <div className="mt-0.5 max-w-[180px] truncate text-[10px] text-[#86868B]">
                                  备注：{acc.upgrade_note}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#1D1D1F]">{acc.batch_name || '-'}</div>
                              <div className="text-[11px] text-[#86868B]">
                                {acc.supplier_name || '-'} · {acc.buyer_name}
                              </div>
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
        {tab === 'settings' && <SettingsView suppliers={suppliers} onSuppliersChanged={loadCore} />}
      </main>

      {/* Floating Apple Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed inset-x-3 bottom-4 z-40 sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:-translate-x-1/2">
          <div className="apple-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.08] px-3.5 py-2.5 shadow-[0_12px_40px_rgba(0,0,0,0.14)] sm:flex-nowrap sm:rounded-full sm:px-5">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#1D1D1F] tabular-nums">
              <CheckCircle2 className="h-4 w-4 text-[#0071E3]" />
              已选 {selectedIds.size}
            </span>
            <div className="hidden h-4 w-px bg-black/10 sm:block" />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                disabled={Boolean(verifyingProgress)}
                onClick={() => runVerifyChunked(Array.from(selectedIds))}
                className="inline-flex items-center gap-1 rounded-full bg-[#0071E3] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                验证
              </button>
              <button
                onClick={() => setShowDispatchUpgrade(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#AF52DE] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#9B42C9]"
              >
                <ArrowUpRight className="h-3 w-3" />
                划拨升 Ultra
              </button>
              <button
                onClick={() => setShowMarkDelivered(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#34C759] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2DB84D]"
              >
                <Send className="h-3 w-3" />
                交付
              </button>
              <button
                onClick={() => setShowBatchStatus(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#1D1D1F] px-3 py-1.5 text-xs font-medium text-white hover:bg-black/80"
              >
                <ShieldAlert className="h-3 w-3" />
                改状态
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="rounded-full px-2.5 py-1.5 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05]"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showCreateModal && (
        <CreateLinkModal
          suppliers={suppliers}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => loadCore()}
        />
      )}

      {editingLink && (
        <EditLinkModal
          link={editingLink}
          suppliers={suppliers}
          onClose={() => setEditingLink(null)}
          onSaved={() => {
            loadCore();
            if (tab === 'accounts') loadAccounts();
          }}
        />
      )}

      {showDispatchUpgrade && (
        <DispatchUpgradeModal
          accountIds={Array.from(selectedIds)}
          suppliers={suppliers}
          onClose={() => setShowDispatchUpgrade(false)}
          onDone={() => {
            setSelectedIds(new Set());
            loadCore();
            loadAccounts();
          }}
        />
      )}

      {showMarkDelivered && (
        <MarkDeliveredModal
          accountIds={Array.from(selectedIds)}
          onClose={() => setShowMarkDelivered(false)}
          onDone={() => {
            setSelectedIds(new Set());
            loadCore();
            loadAccounts();
          }}
        />
      )}

      {showBatchStatus && (
        <BatchStatusModal
          accountIds={Array.from(selectedIds)}
          onClose={() => setShowBatchStatus(false)}
          onDone={() => {
            setSelectedIds(new Set());
            loadCore();
            loadAccounts();
          }}
        />
      )}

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
