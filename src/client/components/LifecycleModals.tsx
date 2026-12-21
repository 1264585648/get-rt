import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  HealthStatus,
  Supplier,
  TierStatus,
  UpgradeOrder,
  WorkflowStage,
} from '../../shared/types';
import { api } from '../lib/api';

/* =========================================================================
 * 1. Dispatch Free Accounts to Upgrade Supplier (Generates /upgrade/:token)
 * ========================================================================= */
export function DispatchUpgradeModal({
  accountIds,
  suppliers,
  onClose,
  onDone,
}: {
  accountIds: string[];
  suppliers: Supplier[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || '');
  const [addingSup, setAddingSup] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [buyerName, setBuyerName] = useState('采购专员');
  const [title, setTitle] = useState(
    `升Ultra派单-${new Date().toISOString().slice(5, 10).replace('-', '')} (${accountIds.length}个)`
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<UpgradeOrder | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      let targetSupId = supplierId;
      if (addingSup) {
        if (!newSupName.trim()) throw new Error('请输入升级供应商名称');
        const supRes = await api.createSupplier({ name: newSupName.trim(), remark: '订阅升级供应商' });
        targetSupId = supRes.supplier.id;
      }
      if (!targetSupId) throw new Error('请选择升级供应商');

      const res = await api.createUpgradeOrder({
        accountIds,
        recharge_supplier_id: targetSupId,
        buyer_name: buyerName.trim(),
        title: title.trim(),
        expires_in_hours: 24 * 14,
      });
      setCreatedOrder(res.order);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : '派单失败');
    } finally {
      setSubmitting(false);
    }
  };

  const fullUrl = createdOrder ? `${window.location.origin}/upgrade/${createdOrder.token}` : '';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)] sm:rounded-[24px]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#AF52DE]/12 text-[#8944AB]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
                {createdOrder ? '升级派单链接已生成' : `划拨 ${accountIds.length} 个账号升级 Ultra`}
              </h2>
              <p className="text-xs text-[#86868B]">
                {createdOrder
                  ? '发给升级供应商，免登查看账号、升级并维护状态'
                  : '生成专属升级工作台链接发给充值供应商'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] hover:bg-black/[0.05]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdOrder ? (
          <div className="space-y-4 p-6">
            <div className="rounded-2xl border border-[#34C759]/25 bg-[#34C759]/[0.06] p-4 text-xs text-[#1E8E3E]">
              已将 <strong>{accountIds.length}</strong> 个账号划拨给「
              <strong>{createdOrder.recharge_supplier_name}</strong>」，状态已自动流转为「升级中」。
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                升级供应商专属链接
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={fullUrl}
                  className="apple-input flex-1 px-3 py-2.5 font-mono text-xs"
                />
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(fullUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#0071E3] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#0077ED]"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '已复制' : '复制'}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <a
                href={`/upgrade/${createdOrder.token}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#AF52DE]/10 px-4 py-2.5 text-xs font-medium text-[#8944AB] hover:bg-[#AF52DE]/15"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                预览升级供应商页面
              </a>
              <button
                onClick={onClose}
                className="rounded-xl bg-[#F5F5F7] px-5 py-2.5 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
              >
                完成
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {error && (
              <div className="rounded-xl bg-[#FF3B30]/10 px-3.5 py-2.5 text-xs font-medium text-[#D70015]">
                {error}
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[#6E6E73]">选择升级订阅供应商</label>
                <button
                  type="button"
                  onClick={() => setAddingSup((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0071E3]"
                >
                  <Plus className="h-3 w-3" />
                  {addingSup ? '选已有供应商' : '新建升级供应商'}
                </button>
              </div>
              {addingSup ? (
                <input
                  required
                  value={newSupName}
                  onChange={(e) => setNewSupName(e.target.value)}
                  placeholder="输入升级供应商名称"
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                />
              ) : (
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">派单名称</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">派单采购人</label>
                <input
                  required
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#AF52DE] px-5 py-2 text-xs font-medium text-white hover:bg-[#9B42C9] disabled:opacity-50"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                {submitting ? '正在划拨…' : '确认划拨并生成链接'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* =========================================================================
 * 2. Mark Accounts as Delivered (Record Recipient "交付给谁")
 * ========================================================================= */
export function MarkDeliveredModal({
  accountIds,
  onClose,
  onDone,
}: {
  accountIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [deliveredTo, setDeliveredTo] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveredTo.trim()) return;
    setSaving(true);
    try {
      await api.markDelivered({
        accountIds,
        delivered_to: deliveredTo.trim(),
        note: note.trim(),
      });
      onDone();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-[24px] border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)] sm:rounded-[24px]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-[#0071E3]" />
            <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
              标记 {accountIds.length} 个账号已交付
            </h2>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] hover:bg-black/[0.05]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
              交付给谁（使用端平台 / 业务组 / 客户名）
            </label>
            <input
              required
              autoFocus
              value={deliveredTo}
              onChange={(e) => setDeliveredTo(e.target.value)}
              placeholder="例如：内部使用端A / 客户老王"
              className="apple-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">备注（选填）</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：JSON-RT 首批交付"
              className="apple-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
            >
              {saving ? '保存中…' : '确认交付'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* =========================================================================
 * 3. Batch Lifecycle Status Modal (Health / Tier / Stage)
 * ========================================================================= */
export function BatchStatusModal({
  accountIds,
  onClose,
  onDone,
}: {
  accountIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [health, setHealth] = useState<HealthStatus | ''>('');
  const [tier, setTier] = useState<TierStatus | ''>('');
  const [stage, setStage] = useState<WorkflowStage | ''>('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!health && !tier && !stage) return;
    setSaving(true);
    try {
      await api.updateLifecycle({
        accountIds,
        health_status: health || undefined,
        tier_status: tier || undefined,
        workflow_stage: stage || undefined,
        note: note.trim() || undefined,
      });
      onDone();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-[24px] border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)] sm:rounded-[24px]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#FF9500]" />
            <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
              批量维护 {accountIds.length} 个账号状态
            </h2>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] hover:bg-black/[0.05]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
              健康 / 风控状态（不改请留空）
            </label>
            <select
              value={health}
              onChange={(e) => setHealth(e.target.value as HealthStatus | '')}
              className="apple-input w-full px-3.5 py-2.5 text-sm"
            >
              <option value="">保持原状态</option>
              <option value="normal">正常可用</option>
              <option value="captcha_1">人机验证</option>
              <option value="captcha_2">二次人机验证</option>
              <option value="banned">已封禁</option>
              <option value="unbanned">已解封</option>
              <option value="rt_invalid">RT 失效</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">账号形态</label>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as TierStatus | '')}
                className="apple-input w-full px-3 py-2.5 text-sm"
              >
                <option value="">保持原形态</option>
                <option value="free">Free 普号</option>
                <option value="ultra">Ultra 母号</option>
                <option value="pro">Pro</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">流转阶段</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as WorkflowStage | '')}
                className="apple-input w-full px-3 py-2.5 text-sm"
              >
                <option value="">保持原阶段</option>
                <option value="in_stock">在库</option>
                <option value="recharging">升级中</option>
                <option value="returned">已退换/作废</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">流转备注（记入履历）</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：申诉通过已解封 / 触发二次人机退回"
              className="apple-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-[#6E6E73] hover:bg-black/[0.05]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || (!health && !tier && !stage)}
              className="rounded-xl bg-[#1D1D1F] px-5 py-2 text-xs font-medium text-white hover:bg-black/80 disabled:opacity-40"
            >
              {saving ? '更新中…' : '确认更新'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
