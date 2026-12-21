import { useState } from 'react';
import { Check, Copy, Eye, Lock, Play, Save, Trash2, X } from 'lucide-react';
import type { AccountItem, DecryptedAccountSecret } from '../../shared/types';
import { api } from '../lib/api';
import { AccountStatusPill, ParseSourceBadge } from './StatusPill';

interface Props {
  account: AccountItem;
  onClose: () => void;
  onUpdated: () => void;
  onVerifySingle: (id: string) => Promise<void>;
}

export function AccountInspector({ account, onClose, onUpdated, onVerifySingle }: Props) {
  const [secret, setSecret] = useState<DecryptedAccountSecret | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    account: '',
    password: '',
    totp_secret: '',
    refresh_token: '',
  });

  const handleReveal = async () => {
    setRevealing(true);
    setError('');
    try {
      const res = await api.revealAccount(account.id);
      setSecret(res.secret);
      setForm({
        account: res.secret.account,
        password: res.secret.password,
        totp_secret: res.secret.totp_secret,
        refresh_token: res.secret.refresh_token,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '解密失败');
    } finally {
      setRevealing(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      await api.updateAccount(account.id, form);
      setEditing(false);
      setSecret({ id: account.id, ...form });
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('确定要删除这条账号资产吗？')) return;
    await api.deleteAccount(account.id);
    onUpdated();
    onClose();
  };

  const copyField = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  const previewJson = JSON.stringify(
    {
      email: secret ? secret.account : account.account_plain_masked,
      password: secret ? secret.password : account.has_password ? '••••••••' : '',
      totp_secret: secret ? secret.totp_secret : account.has_totp ? '••••••••' : '',
      refresh_token: secret ? secret.refresh_token : account.rt_masked,
      provider: account.provider_code,
    },
    null,
    2
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-black/[0.08] bg-white shadow-[-16px_0_48px_rgba(0,0,0,0.12)]">
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-black/[0.06] px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-[#1D1D1F]">账号资产详情</h3>
              <AccountStatusPill status={account.status} />
            </div>
            <p className="mt-0.5 font-mono text-xs text-[#86868B]">{account.id}</p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] hover:bg-black/[0.05] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-xl bg-[#FF3B30]/10 px-3.5 py-2.5 text-xs font-medium text-[#D70015]">
              {error}
            </div>
          )}

          {/* Meta */}
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#F5F5F7] p-4 text-xs">
            <div>
              <div className="text-[#86868B]">所属批次</div>
              <div className="mt-0.5 font-medium text-[#1D1D1F]">{account.batch_name || '-'}</div>
            </div>
            <div>
              <div className="text-[#86868B]">供应商 / 采购人</div>
              <div className="mt-0.5 font-medium text-[#1D1D1F]">
                {account.supplier_name || '-'} · {account.buyer_name || '-'}
              </div>
            </div>
            <div>
              <div className="text-[#86868B]">解析来源</div>
              <div className="mt-1">
                <ParseSourceBadge source={account.parse_source} />
              </div>
            </div>
            <div>
              <div className="text-[#86868B]">入库时间</div>
              <div className="mt-0.5 font-mono text-[#1D1D1F]">{account.created_at}</div>
            </div>
          </div>

          {/* Credentials Box */}
          <div className="rounded-2xl border border-black/[0.07] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                <Lock className="h-3.5 w-3.5 text-[#0071E3]" />
                加密凭证（AES-256-GCM）
              </div>
              {!secret ? (
                <button
                  onClick={handleReveal}
                  disabled={revealing}
                  className="inline-flex items-center gap-1 rounded-full bg-[#0071E3]/10 px-3 py-1 text-xs font-medium text-[#0071E3] hover:bg-[#0071E3]/15"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {revealing ? '解密中…' : '查看明文（写审计）'}
                </button>
              ) : (
                <button
                  onClick={() => setEditing((v) => !v)}
                  className="rounded-full bg-[#F5F5F7] px-3 py-1 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  {editing ? '取消编辑' : '修正凭证'}
                </button>
              )}
            </div>

            {secret && editing ? (
              <div className="space-y-3">
                {(
                  [
                    ['account', '账号 / 邮箱'],
                    ['password', '密码'],
                    ['totp_secret', '2FA 密钥'],
                    ['refresh_token', 'Refresh Token (RT)'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field}>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73]">
                      {label}
                    </label>
                    <input
                      value={form[field]}
                      onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
                      className="apple-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>
                ))}
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0071E3] py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? '保存中…' : '保存并重置为待验证'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {[
                  {
                    key: 'acc',
                    label: '账号',
                    val: secret ? secret.account : account.account_plain_masked,
                  },
                  {
                    key: 'pwd',
                    label: '密码',
                    val: secret ? secret.password || '（空）' : account.has_password ? '••••••••' : '（空）',
                  },
                  {
                    key: 'totp',
                    label: '2FA',
                    val: secret ? secret.totp_secret || '（空）' : account.has_totp ? '••••••••' : '（空）',
                  },
                  {
                    key: 'rt',
                    label: 'RT',
                    val: secret ? secret.refresh_token : account.rt_masked,
                  },
                ].map((row) => (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F5F7] px-3 py-2"
                  >
                    <span className="w-10 shrink-0 text-[#86868B]">{row.label}</span>
                    <span className="flex-1 truncate font-mono text-[#1D1D1F]">{row.val}</span>
                    {secret && row.val !== '（空）' && (
                      <button
                        onClick={() => copyField(row.key, row.val)}
                        className="shrink-0 rounded-md p-1 text-[#6E6E73] hover:bg-black/[0.06] hover:text-[#1D1D1F]"
                      >
                        {copiedKey === row.key ? (
                          <Check className="h-3.5 w-3.5 text-[#34C759]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Verification Summary */}
          <div className="rounded-2xl border border-black/[0.07] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1D1D1F]">RT 与高阶模型验证结果</span>
              <button
                disabled={verifying}
                onClick={async () => {
                  setVerifying(true);
                  await onVerifySingle(account.id);
                  setVerifying(false);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#1D1D1F] px-3 py-1 text-xs font-medium text-white hover:bg-black/80 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {verifying ? '验证中…' : '立即验证'}
              </button>
            </div>
            {Object.keys(account.verify_summary || {}).length === 0 ? (
              <p className="text-xs text-[#86868B]">尚未执行验证。</p>
            ) : (
              <pre className="overflow-x-auto rounded-xl bg-[#F5F5F7] p-3 font-mono text-[11px] leading-relaxed text-[#1D1D1F]">
                {JSON.stringify(account.verify_summary, null, 2)}
              </pre>
            )}
          </div>

          {/* JSON-RT Preview */}
          <div className="rounded-2xl border border-black/[0.07] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1D1D1F]">JSON-RT 交付结构预览</span>
              <button
                onClick={() => copyField('json', previewJson)}
                className="inline-flex items-center gap-1 text-xs text-[#0071E3] hover:underline"
              >
                {copiedKey === 'json' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'json' ? '已复制' : '复制 JSON'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[#1D1D1F] p-3.5 font-mono text-[11px] leading-relaxed text-[#F5F5F7]">
              {previewJson}
            </pre>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-black/[0.06] px-6 py-3.5">
          <button
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-[#FF3B30] hover:bg-[#FF3B30]/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除账号
          </button>
          <button
            onClick={onClose}
            className="rounded-xl bg-[#F5F5F7] px-4 py-2 text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
