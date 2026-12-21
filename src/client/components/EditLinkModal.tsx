import { useState } from 'react';
import { Pencil, Save, X } from 'lucide-react';
import type { CollectionLink, Supplier } from '../../shared/types';
import { api } from '../lib/api';

interface Props {
  link: CollectionLink;
  suppliers: Supplier[];
  onClose: () => void;
  onSaved: () => void;
}

export function EditLinkModal({ link, suppliers, onClose, onSaved }: Props) {
  const [buyerName, setBuyerName] = useState(link.buyer_name);
  const [supplierId, setSupplierId] = useState(link.supplier_id);
  const [batchName, setBatchName] = useState(link.batch_name);
  const [expectedCount, setExpectedCount] = useState(String(link.expected_count || 0));
  const [syncAccounts, setSyncAccounts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.updateLink(link.id, {
        buyer_name: buyerName.trim(),
        supplier_id: supplierId,
        batch_name: batchName.trim(),
        expected_count: Number(expectedCount) || 0,
        sync_accounts: syncAccounts,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-[24px] border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)] sm:rounded-[24px]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0071E3]/10 text-[#0071E3]">
              <Pencil className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[#1D1D1F]">编辑采集链接信息</h2>
              <p className="text-xs text-[#86868B]">链接地址保持不变，即时生效</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] hover:bg-black/[0.05]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div className="rounded-xl bg-[#FF3B30]/10 px-3.5 py-2.5 text-xs font-medium text-[#D70015]">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">采购人</label>
            <input
              required
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              className="apple-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">供应商</label>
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
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">批次名称</label>
              <input
                required
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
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

          <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[#F5F5F7] px-4 py-3">
            <div>
              <div className="text-xs font-medium text-[#1D1D1F]">同步更新该链接下已有账号</div>
              <div className="text-[11px] text-[#86868B]">
                把已入库账号的采购人与供应商一并更新
              </div>
            </div>
            <input
              type="checkbox"
              checked={syncAccounts}
              onChange={(e) => setSyncAccounts(e.target.checked)}
              className="h-4 w-4 rounded accent-[#0071E3]"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中…' : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
