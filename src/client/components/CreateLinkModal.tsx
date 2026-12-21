import { useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Plus, Sparkles, X } from 'lucide-react';
import type { CollectionLink, Supplier } from '../../shared/types';
import { api } from '../lib/api';

interface Props {
  suppliers: Supplier[];
  onClose: () => void;
  onCreated: (link: CollectionLink, newSupplier?: Supplier) => void;
}

const EXPIRY_OPTIONS = [
  { label: '24 小时', value: 24 },
  { label: '7 天', value: 24 * 7 },
  { label: '30 天', value: 24 * 30 },
  { label: '长期有效', value: null },
];

export function CreateLinkModal({ suppliers, onClose, onCreated }: Props) {
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || '');
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupContact, setNewSupContact] = useState('');

  const [buyerName, setBuyerName] = useState('采购专员');
  const [batchName, setBatchName] = useState(
    `反重力批次-${new Date().toISOString().slice(5, 10).replace('-', '')}`
  );
  const [expectedCount, setExpectedCount] = useState('20');
  const [expiresHours, setExpiresHours] = useState<number | null>(24 * 7);
  const [autoDeliver, setAutoDeliver] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdLink, setCreatedLink] = useState<CollectionLink | null>(null);
  const [copiedType, setCopiedType] = useState<'url' | 'msg' | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      let targetSupplierId = supplierId;
      let createdSup: Supplier | undefined;

      if (addingSupplier) {
        if (!newSupName.trim()) {
          throw new Error('请输入新供应商名称');
        }
        const supRes = await api.createSupplier({
          name: newSupName.trim(),
          contact: newSupContact.trim(),
        });
        targetSupplierId = supRes.supplier.id;
        createdSup = supRes.supplier;
      }

      if (!targetSupplierId) throw new Error('请选择或新建一个供应商');

      const res = await api.createLink({
        supplier_id: targetSupplierId,
        buyer_name: buyerName.trim(),
        provider_code: 'antigravity',
        batch_name: batchName.trim(),
        expected_count: Number(expectedCount) || 0,
        auto_deliver: autoDeliver,
        expires_in_hours: expiresHours,
      });

      setCreatedLink(res.link);
      onCreated(res.link, createdSup);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成失败');
    } finally {
      setSubmitting(false);
    }
  };

  const fullUrl = createdLink ? `${window.location.origin}/collect/${createdLink.token}` : '';

  const copyText = async (text: string, type: 'url' | 'msg') => {
    await navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)] sm:rounded-[24px]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0071E3]/10 text-[#0071E3]">
              <Link2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F]">
                {createdLink ? '专属采集链接已生成' : '生成账号采集链接'}
              </h2>
              <p className="text-xs text-[#86868B]">
                {createdLink ? '发给供应商或采购人，免登粘贴即可自动解析入库' : '绑定采购人与供应商信息'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] transition hover:bg-black/[0.05] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdLink ? (
          <div className="space-y-5 p-6">
            <div className="rounded-2xl border border-[#34C759]/25 bg-[#34C759]/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-[#1E8E3E]">
                <Check className="h-4 w-4" />
                批次「{createdLink.batch_name}」通道已就绪
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-[#6E6E73]">
                <span className="rounded-full bg-white px-2.5 py-0.5 border border-black/[0.06]">
                  采购人：{createdLink.buyer_name}
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 border border-black/[0.06]">
                  供应商：{createdLink.supplier_name}
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 border border-black/[0.06]">
                  类型：反重力 RT
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">专属采集链接</label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={fullUrl}
                  className="apple-input flex-1 px-3.5 py-2.5 font-mono text-xs text-[#1D1D1F]"
                />
                <button
                  onClick={() => copyText(fullUrl, 'url')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#0077ED]"
                >
                  {copiedType === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedType === 'url' ? '已复制' : '复制链接'}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <button
                onClick={() =>
                  copyText(
                    `【账号交付通道】批次：${createdLink.batch_name}\n采购人：${createdLink.buyer_name}\n请打开以下链接直接粘贴本次账号（支持任意格式，系统会自动整理）：\n${fullUrl}`,
                    'msg'
                  )
                }
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-black/[0.08] bg-[#F5F5F7] px-4 py-2.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-black/[0.06]"
              >
                {copiedType === 'msg' ? <Check className="h-3.5 w-3.5 text-[#34C759]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedType === 'msg' ? '发单话术已复制' : '复制发单话术'}
              </button>

              <a
                href={`/collect/${createdLink.token}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#0071E3]/25 bg-[#0071E3]/[0.06] px-4 py-2.5 text-xs font-medium text-[#0071E3] transition hover:bg-[#0071E3]/12"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                立即打开粘贴页
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {error && (
              <div className="rounded-xl bg-[#FF3B30]/10 px-3.5 py-2.5 text-xs font-medium text-[#D70015]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">采购人</label>
                <input
                  required
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="例如：张三"
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">账号类型</label>
                <div className="apple-input flex items-center justify-between px-3.5 py-2.5 text-sm text-[#1D1D1F]">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Sparkles className="h-3.5 w-3.5 text-[#AF52DE]" />
                    反重力 RT
                  </span>
                  <span className="text-[11px] text-[#86868B]">首期默认</span>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[#6E6E73]">供应商</label>
                <button
                  type="button"
                  onClick={() => setAddingSupplier((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  {addingSupplier ? '选择已有供应商' : '新建供应商'}
                </button>
              </div>
              {addingSupplier ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    required
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder="供应商名称（必填）"
                    className="apple-input px-3.5 py-2.5 text-sm"
                  />
                  <input
                    value={newSupContact}
                    onChange={(e) => setNewSupContact(e.target.value)}
                    placeholder="联系方式（选填）"
                    className="apple-input px-3.5 py-2.5 text-sm"
                  />
                </div>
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

            <div className="grid grid-cols-3 gap-3.5">
              <div className="col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">批次名称</label>
                <input
                  required
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  placeholder="例如：反重力测试批次-01"
                  className="apple-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">预期数量</label>
                <input
                  type="number"
                  min={0}
                  value={expectedCount}
                  onChange={(e) => setExpectedCount(e.target.value)}
                  className="apple-input w-full px-3.5 py-2.5 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">链接有效期</label>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F5F5F7] p-1 sm:grid-cols-4">
                {EXPIRY_OPTIONS.map((opt) => {
                  const active = expiresHours === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setExpiresHours(opt.value)}
                      className={`rounded-lg py-1.5 text-xs font-medium transition ${
                        active
                          ? 'bg-white text-[#1D1D1F] shadow-sm'
                          : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#F5F5F7] px-4 py-3">
              <div>
                <div className="text-xs font-medium text-[#1D1D1F]">验证通过后自动交付使用端</div>
                <div className="text-[11px] text-[#86868B]">使用端对接完成后开启，可自动推送 JSON-RT</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoDeliver}
                onClick={() => setAutoDeliver((v) => !v)}
                className={`relative h-6 w-11 rounded-full transition-colors ${
                  autoDeliver ? 'bg-[#34C759]' : 'bg-black/15'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    autoDeliver ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2.5 text-xs font-medium text-[#6E6E73] transition hover:bg-black/[0.05]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#0071E3] px-5 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-[#0077ED] disabled:opacity-50"
              >
                {submitting ? '正在生成…' : '生成专属链接'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
