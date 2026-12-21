import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { HealthStatus, UpgradePortalItem } from '../../shared/types';
import { api } from '../lib/api';
import { HealthPill, StagePill, TierPill } from '../components/StatusPill';

export function UpgradePortal({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<{
    id: string;
    title: string;
    buyer_name: string;
    recharge_supplier_name: string;
    status: string;
    expires_at: string | null;
    created_at: string;
  } | null>(null);
  const [items, setItems] = useState<UpgradePortalItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'todo' | 'done' | 'risk'>('all');
  const [copiedKey, setCopiedKey] = useState('');
  const [busyId, setBusyId] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const load = useCallback(() => {
    setLoading(true);
    api
      .getUpgradePortal(token)
      .then((res) => {
        setOrder(res.order);
        setItems(res.items);
        const initNotes: Record<string, string> = {};
        for (const it of res.items) {
          initNotes[it.id] = it.upgrade_note || '';
        }
        setNotes(initNotes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : '无法加载升级派单'))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1400);
  };

  const handleStatusChange = async (
    item: UpgradePortalItem,
    health: HealthStatus,
    tier?: 'free' | 'ultra'
  ) => {
    setBusyId(item.id);
    try {
      await api.updateUpgradeItemStatus(token, item.id, {
        health_status: health,
        tier_status: tier,
        note: notes[item.id] || '',
      });
      showToast('状态已同步给采购方');
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失败');
    } finally {
      setBusyId('');
    }
  };

  const handleVerifyUpgrade = async (item: UpgradePortalItem) => {
    setBusyId(item.id);
    try {
      const res = await api.verifyUpgradeItem(token, item.id);
      const r = res.result as { tier_status?: string; health_status?: string; upgraded_now?: boolean };
      if (r?.upgraded_now || r?.tier_status === 'ultra') {
        showToast('验收通过！已确认为 Ultra 母号并回流交付池');
      } else {
        showToast(`当前探测结果：${r?.tier_status || 'free'} / ${r?.health_status || '已更新'}`);
      }
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '验收失败');
    } finally {
      setBusyId('');
    }
  };

  if (loading && !order) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
        <div className="text-sm text-[#86868B]">正在加载订阅升级工作台…</div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-6">
        <div className="apple-card max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-[#1D1D1F]">升级派单链接不可用</h1>
          <p className="mt-2 text-sm text-[#6E6E73]">{error || '链接无效或已过期'}</p>
        </div>
      </div>
    );
  }

  const totalCount = items.length;
  const doneCount = items.filter((i) => i.tier_status === 'ultra').length;
  const riskCount = items.filter((i) =>
    ['captcha_1', 'captcha_2', 'banned', 'rt_invalid'].includes(i.health_status)
  ).length;
  const todoItems = items.filter((i) => i.tier_status !== 'ultra' && i.health_status !== 'banned');

  const filtered = items.filter((i) => {
    if (filter === 'todo') return i.tier_status !== 'ultra' && i.health_status !== 'banned';
    if (filter === 'done') return i.tier_status === 'ultra';
    if (filter === 'risk')
      return ['captcha_1', 'captcha_2', 'banned', 'unbanned', 'rt_invalid'].includes(
        i.health_status
      );
    return true;
  });

  const copyAllTodo = () => {
    const text = todoItems
      .map((i) => [i.account, i.password, i.totp_secret].filter(Boolean).join('----'))
      .join('\n');
    copyText('all_todo', text);
    showToast(`已复制 ${todoItems.length} 条待升级账号`);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] pb-16">
      {/* Sticky Toast */}
      {toast && (
        <div className="fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#1D1D1F] px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {/* Frosted Top Bar */}
      <header className="apple-glass sticky top-0 z-30 border-b border-black/[0.06]">
        <div className="mx-auto flex max-w-5xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#AF52DE] to-[#0071E3] text-white shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[#1D1D1F]">
                订阅升级派单 · {order.title}
              </div>
              <div className="truncate text-[11px] text-[#86868B]">
                将以下普号升级为 Ultra 母号，完成后点「立即验收」或反馈异常状态
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
            <span className="rounded-full border border-black/[0.06] bg-white px-2.5 py-0.5 font-medium text-[#1D1D1F]">
              升级商：{order.recharge_supplier_name}
            </span>
            <span className="rounded-full border border-black/[0.06] bg-white px-2.5 py-0.5 font-medium text-[#6E6E73]">
              采购人：{order.buyer_name}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto mt-5 max-w-5xl space-y-4 px-4 sm:mt-6 sm:px-6">
        {/* Progress & Quick Actions */}
        <section className="apple-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="grid grid-cols-3 gap-4 sm:flex sm:items-center sm:gap-8">
            <div>
              <div className="text-[11px] text-[#86868B]">划拨总数</div>
              <div className="text-xl font-semibold text-[#1D1D1F] tabular-nums">{totalCount}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#86868B]">已升 Ultra</div>
              <div className="text-xl font-semibold text-[#1E8E3E] tabular-nums">{doneCount}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#86868B]">异常/人机/封禁</div>
              <div className="text-xl font-semibold text-[#FF9500] tabular-nums">{riskCount}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={copyAllTodo}
              disabled={todoItems.length === 0}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1D1D1F] px-4 py-2 text-xs font-medium text-white hover:bg-black/80 disabled:opacity-40 sm:flex-none"
            >
              {copiedKey === 'all_todo' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              复制待升级清单 ({todoItems.length})
            </button>
            <button
              onClick={load}
              className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-3.5 py-2 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </section>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { key: 'all', label: `全部 (${totalCount})` },
            { key: 'todo', label: `待升级 (${todoItems.length})` },
            { key: 'done', label: `已升 Ultra (${doneCount})` },
            { key: 'risk', label: `风控/异常 (${riskCount})` },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key as typeof filter)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                filter === f.key
                  ? 'bg-[#1D1D1F] text-white'
                  : 'bg-white text-[#6E6E73] border border-black/[0.06] hover:text-[#1D1D1F]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Account Cards */}
        <div className="space-y-3">
          {filtered.map((item, idx) => {
            const isBusy = busyId === item.id;
            const isUltra = item.tier_status === 'ultra';
            return (
              <div
                key={item.id}
                className={`apple-card space-y-3.5 p-4 sm:p-5 ${
                  isUltra ? 'border-[#34C759]/30 bg-[#34C759]/[0.02]' : ''
                }`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#86868B] tabular-nums">
                      #{idx + 1}
                    </span>
                    <TierPill tier={item.tier_status} />
                    <HealthPill status={item.health_status} />
                    <StagePill stage={item.workflow_stage} />
                  </div>
                  <button
                    onClick={() =>
                      copyText(
                        `line_${item.id}`,
                        [item.account, item.password, item.totp_secret].filter(Boolean).join('----')
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[11px] font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                  >
                    {copiedKey === `line_${item.id}` ? (
                      <Check className="h-3 w-3 text-[#34C759]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    复制整条
                  </button>
                </div>

                {/* Credentials Grid */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { k: 'acc', label: '账号', val: item.account },
                    { k: 'pwd', label: '密码', val: item.password || '—' },
                    { k: 'totp', label: '2FA 密钥', val: item.totp_secret || '—' },
                  ].map((f) => (
                    <div
                      key={f.k}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F5F7] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] text-[#86868B]">{f.label}</div>
                        <div className="truncate font-mono font-medium text-[#1D1D1F]">{f.val}</div>
                      </div>
                      {f.val !== '—' && (
                        <button
                          onClick={() => copyText(`${item.id}_${f.k}`, f.val)}
                          className="shrink-0 rounded-lg p-1.5 text-[#6E6E73] hover:bg-black/[0.06] hover:text-[#1D1D1F]"
                        >
                          {copiedKey === `${item.id}_${f.k}` ? (
                            <Check className="h-3.5 w-3.5 text-[#34C759]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Note & Actions */}
                <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
                  <input
                    value={notes[item.id] ?? ''}
                    onChange={(e) => setNotes((n) => ({ ...n, [item.id]: e.target.value }))}
                    placeholder="填写备注（如卡信息/申诉情况，点右侧状态按钮同步）"
                    className="apple-input flex-1 px-3 py-1.5 text-xs"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      disabled={isBusy}
                      onClick={() => handleVerifyUpgrade(item)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#34C759] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#2DB84D] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isBusy ? '验收中…' : '已升 Ultra · 自动验收'}
                    </button>

                    {(
                      [
                        ['captcha_1', '人机验证'],
                        ['captcha_2', '二次人机'],
                        ['banned', '已封禁'],
                        ['unbanned', '已解封'],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        disabled={isBusy}
                        onClick={() => handleStatusChange(item, st)}
                        className={`rounded-full px-2.5 py-1.5 text-[11px] font-medium transition ${
                          item.health_status === st
                            ? 'bg-[#1D1D1F] text-white'
                            : 'bg-[#F5F5F7] text-[#6E6E73] hover:bg-black/[0.08] hover:text-[#1D1D1F]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
