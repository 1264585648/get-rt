import { useEffect, useState } from 'react';
import { Building2, Check, Cpu, KeyRound, Plus, Save, Server } from 'lucide-react';
import type { Supplier } from '../../shared/types';
import { api } from '../lib/api';

type Section = 'antigravity' | 'consumer' | 'ai' | 'suppliers';

interface Props {
  suppliers: Supplier[];
  onSuppliersChanged: () => void;
}

export function SettingsView({ suppliers, onSuppliersChanged }: Props) {
  const [section, setSection] = useState<Section>('antigravity');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedTip, setSavedTip] = useState('');

  const [agCfg, setAgCfg] = useState({
    code: 'antigravity',
    displayName: '反重力 RT (Antigravity)',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    clientId: '',
    clientSecret: '',
    probeModel: 'gemini-2.5-pro',
    probeUrl: '',
    enabled: true,
  });

  const [consumerCfg, setConsumerCfg] = useState({
    name: '使用端默认平台',
    loginUrl: '',
    username: '',
    password: '',
    hasPassword: false,
    tokenField: 'data.token',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    deliverUrl: '',
    batchMode: true,
    jsonTemplate: '',
  });

  const [aiCfg, setAiCfg] = useState({
    enabled: true,
    model: '@cf/meta/llama-3.1-8b-instruct-fast',
    maxLinesPerRequest: 300,
  });

  const [newSup, setNewSup] = useState({ name: '', code: '', contact: '', remark: '' });
  const [creatingSup, setCreatingSup] = useState(false);

  useEffect(() => {
    api
      .getConfigs()
      .then((res) => {
        if (res.configs.provider_antigravity) {
          setAgCfg((prev) => ({ ...prev, ...res.configs.provider_antigravity }));
        }
        if (res.configs.consumer_platform) {
          setConsumerCfg((prev) => ({
            ...prev,
            ...res.configs.consumer_platform,
            password: '',
          }));
        }
        if (res.configs.ai_parser) {
          setAiCfg((prev) => ({ ...prev, ...res.configs.ai_parser }));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const saveConfig = async (key: string, payload: Record<string, unknown>) => {
    setSaving(true);
    setSavedTip('');
    try {
      await api.updateConfig(key, payload);
      setSavedTip('配置已保存');
      setTimeout(() => setSavedTip(''), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSup.name.trim()) return;
    setCreatingSup(true);
    try {
      await api.createSupplier(newSup);
      setNewSup({ name: '', code: '', contact: '', remark: '' });
      onSuppliersChanged();
    } finally {
      setCreatingSup(false);
    }
  };

  const navItems: Array<{ id: Section; label: string; icon: React.ReactNode }> = [
    { id: 'antigravity', label: '反重力 RT 验证', icon: <KeyRound className="h-4 w-4" /> },
    { id: 'consumer', label: '使用端平台对接', icon: <Server className="h-4 w-4" /> },
    { id: 'ai', label: 'Workers AI 解析', icon: <Cpu className="h-4 w-4" /> },
    { id: 'suppliers', label: '供应商管理', icon: <Building2 className="h-4 w-4" /> },
  ];

  if (loading) {
    return <div className="py-16 text-center text-sm text-[#86868B]">正在加载系统配置…</div>;
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* macOS Settings Sidebar (horizontal scrollable pills on mobile) */}
      <aside className="lg:col-span-3">
        <div className="apple-card flex gap-1 overflow-x-auto p-1.5 lg:flex-col lg:p-2">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-medium whitespace-nowrap transition lg:w-full lg:py-2.5 ${
                  active
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : 'text-[#1D1D1F] hover:bg-black/[0.04]'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Content */}
      <div className="lg:col-span-9">
        {section === 'antigravity' && (
          <div className="apple-card space-y-5 p-6">
            <div>
              <h3 className="text-base font-semibold text-[#1D1D1F]">反重力 RT (Antigravity) 验证配置</h3>
              <p className="mt-1 text-xs text-[#86868B]">
                配置 OAuth RT 刷新端点与高阶模型探活参数。后续新增其他平台适配器也将在此集中管理。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                  Token 刷新地址 (Token URL)
                </label>
                <input
                  value={agCfg.tokenUrl}
                  onChange={(e) => setAgCfg({ ...agCfg, tokenUrl: e.target.value })}
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">OAuth Client ID</label>
                <input
                  value={agCfg.clientId}
                  onChange={(e) => setAgCfg({ ...agCfg, clientId: e.target.value })}
                  placeholder="填写反重力 OAuth Client ID"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                  OAuth Client Secret（选填）
                </label>
                <input
                  type="password"
                  value={agCfg.clientSecret}
                  onChange={(e) => setAgCfg({ ...agCfg, clientSecret: e.target.value })}
                  placeholder="若公开客户端可留空"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">探活高阶模型名称</label>
                <input
                  value={agCfg.probeModel}
                  onChange={(e) => setAgCfg({ ...agCfg, probeModel: e.target.value })}
                  placeholder="例如：gemini-2.5-pro"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                  高阶模型探活 Endpoint（选填）
                </label>
                <input
                  value={agCfg.probeUrl}
                  onChange={(e) => setAgCfg({ ...agCfg, probeUrl: e.target.value })}
                  placeholder="留空时仅校验 RT 换取 Access Token"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {savedTip && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1E8E3E]">
                  <Check className="h-3.5 w-3.5" />
                  {savedTip}
                </span>
              )}
              <button
                disabled={saving}
                onClick={() => saveConfig('provider_antigravity', agCfg)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中…' : '保存配置'}
              </button>
            </div>
          </div>
        )}

        {section === 'consumer' && (
          <div className="apple-card space-y-5 p-6">
            <div>
              <h3 className="text-base font-semibold text-[#1D1D1F]">使用端平台对接（纯账密登录 + JSON-RT）</h3>
              <p className="mt-1 text-xs text-[#86868B]">
                系统将自动使用下方账密获取登录态并缓存至 Cloudflare KV，交付时按 JSON 模板推送。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">使用端登录接口 URL</label>
                <input
                  value={consumerCfg.loginUrl}
                  onChange={(e) => setConsumerCfg({ ...consumerCfg, loginUrl: e.target.value })}
                  placeholder="https://platform.example.com/api/login"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">JSON-RT 交付接口 URL</label>
                <input
                  value={consumerCfg.deliverUrl}
                  onChange={(e) => setConsumerCfg({ ...consumerCfg, deliverUrl: e.target.value })}
                  placeholder="https://platform.example.com/api/accounts/import"
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">登录账号</label>
                <input
                  value={consumerCfg.username}
                  onChange={(e) => setConsumerCfg({ ...consumerCfg, username: e.target.value })}
                  className="apple-input w-full px-3.5 py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                  登录密码 {consumerCfg.hasPassword && '（已加密保存，留空不修改）'}
                </label>
                <input
                  type="password"
                  value={consumerCfg.password}
                  onChange={(e) => setConsumerCfg({ ...consumerCfg, password: e.target.value })}
                  placeholder="输入密码（AES-256-GCM 加密存储）"
                  className="apple-input w-full px-3.5 py-2.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">
                  JSON-RT 交付模板（支持 {'{{account}}'} / {'{{password}}'} / {'{{totp_secret}}'} / {'{{refresh_token}}'}）
                </label>
                <textarea
                  rows={8}
                  value={consumerCfg.jsonTemplate}
                  onChange={(e) => setConsumerCfg({ ...consumerCfg, jsonTemplate: e.target.value })}
                  className="apple-input w-full p-3.5 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {savedTip && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1E8E3E]">
                  <Check className="h-3.5 w-3.5" />
                  {savedTip}
                </span>
              )}
              <button
                disabled={saving}
                onClick={() => saveConfig('consumer_platform', consumerCfg)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '保存中…' : '保存使用端配置'}
              </button>
            </div>
          </div>
        )}

        {section === 'ai' && (
          <div className="apple-card space-y-5 p-6">
            <div>
              <h3 className="text-base font-semibold text-[#1D1D1F]">Cloudflare Workers AI 解析设置</h3>
              <p className="mt-1 text-xs text-[#86868B]">
                Free 计划每日赠送 10,000 Neurons。系统优先走本地正则极速通道（0 消耗），仅对非标杂乱文本调用 Workers AI。
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#6E6E73]">Workers AI 轻量模型</label>
                <select
                  value={aiCfg.model}
                  onChange={(e) => setAiCfg({ ...aiCfg, model: e.target.value })}
                  className="apple-input w-full px-3.5 py-2.5 font-mono text-xs"
                >
                  <option value="@cf/meta/llama-3.1-8b-instruct-fast">
                    @cf/meta/llama-3.1-8b-instruct-fast（推荐 · 速度快额度省）
                  </option>
                  <option value="@cf/qwen/qwen2.5-7b-instruct-fast">
                    @cf/qwen/qwen2.5-7b-instruct-fast（中文杂乱文本识别佳）
                  </option>
                  <option value="@cf/meta/llama-3.2-3b-instruct">
                    @cf/meta/llama-3.2-3b-instruct（超轻量化）
                  </option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {savedTip && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1E8E3E]">
                  <Check className="h-3.5 w-3.5" />
                  {savedTip}
                </span>
              )}
              <button
                disabled={saving}
                onClick={() => saveConfig('ai_parser', aiCfg)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                保存 AI 配置
              </button>
            </div>
          </div>
        )}

        {section === 'suppliers' && (
          <div className="space-y-4">
            <form onSubmit={handleCreateSupplier} className="apple-card p-6">
              <h3 className="mb-3 text-sm font-semibold text-[#1D1D1F]">新增供应商</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  required
                  value={newSup.name}
                  onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
                  placeholder="供应商名称 *"
                  className="apple-input px-3 py-2 text-xs"
                />
                <input
                  value={newSup.code}
                  onChange={(e) => setNewSup({ ...newSup, code: e.target.value })}
                  placeholder="编码（选填自动生成）"
                  className="apple-input px-3 py-2 font-mono text-xs"
                />
                <input
                  value={newSup.contact}
                  onChange={(e) => setNewSup({ ...newSup, contact: e.target.value })}
                  placeholder="联系方式"
                  className="apple-input px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={creatingSup}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加供应商
                </button>
              </div>
            </form>

            <div className="apple-card overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/[0.06] bg-[#FAFAFC] text-[#86868B]">
                    <th className="px-5 py-3 font-medium">名称</th>
                    <th className="px-5 py-3 font-medium">编码</th>
                    <th className="px-5 py-3 font-medium">联系方式</th>
                    <th className="px-5 py-3 font-medium">备注</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05]">
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F5F5F7]/60">
                      <td className="px-5 py-3 font-medium text-[#1D1D1F]">{s.name}</td>
                      <td className="px-5 py-3 font-mono text-[#6E6E73]">{s.code}</td>
                      <td className="px-5 py-3 text-[#6E6E73]">{s.contact || '-'}</td>
                      <td className="px-5 py-3 text-[#86868B]">{s.remark || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
