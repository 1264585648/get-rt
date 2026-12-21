import type { AccountStatus, LinkStatus } from '../../shared/types';

const ACCOUNT_STATUS_MAP: Record<
  AccountStatus,
  { label: string; dot: string; bg: string; text: string }
> = {
  pending_verify: {
    label: '待验证',
    dot: 'bg-[#FF9500]',
    bg: 'bg-[#FF9500]/10',
    text: 'text-[#B26A00]',
  },
  verified: {
    label: '验证通过',
    dot: 'bg-[#34C759]',
    bg: 'bg-[#34C759]/12',
    text: 'text-[#1E8E3E]',
  },
  rt_invalid: {
    label: 'RT 失效',
    dot: 'bg-[#FF3B30]',
    bg: 'bg-[#FF3B30]/10',
    text: 'text-[#D70015]',
  },
  model_invalid: {
    label: '模型不可用',
    dot: 'bg-[#FF3B30]',
    bg: 'bg-[#FF3B30]/10',
    text: 'text-[#D70015]',
  },
  delivered: {
    label: '已交付',
    dot: 'bg-[#0071E3]',
    bg: 'bg-[#0071E3]/10',
    text: 'text-[#0071E3]',
  },
  delivery_failed: {
    label: '交付失败',
    dot: 'bg-[#FF3B30]',
    bg: 'bg-[#FF3B30]/10',
    text: 'text-[#D70015]',
  },
};

export function AccountStatusPill({ status }: { status: AccountStatus }) {
  const cfg = ACCOUNT_STATUS_MAP[status] || ACCOUNT_STATUS_MAP.pending_verify;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${cfg.bg} ${cfg.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function LinkStatusPill({ status }: { status: LinkStatus }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#34C759]/12 px-2.5 py-0.5 text-xs font-medium text-[#1E8E3E]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />
        采集中
      </span>
    );
  }
  if (status === 'expired') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF9500]/12 px-2.5 py-0.5 text-xs font-medium text-[#B26A00]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#FF9500]" />
        已过期
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#6E6E73]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#86868B]" />
      已关闭
    </span>
  );
}

export function ParseSourceBadge({ source }: { source: 'regex' | 'workers_ai' | 'manual' }) {
  if (source === 'workers_ai') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#AF52DE]/12 px-2 py-0.5 text-[11px] font-medium text-[#8944AB]">
        Workers AI
      </span>
    );
  }
  if (source === 'manual') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#6E6E73]">
        人工校对
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#0071E3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0071E3]">
      规则极速
    </span>
  );
}
