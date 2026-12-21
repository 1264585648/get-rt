import type {
  AccountStatus,
  HealthStatus,
  LinkStatus,
  TierStatus,
  WorkflowStage,
} from '../../shared/types';

export const HEALTH_META: Record<
  HealthStatus,
  { label: string; dot: string; bg: string; text: string }
> = {
  pending_verify: {
    label: '待验证',
    dot: 'bg-[#86868B]',
    bg: 'bg-black/[0.06]',
    text: 'text-[#6E6E73]',
  },
  normal: {
    label: '正常',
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
  captcha_1: {
    label: '人机验证',
    dot: 'bg-[#FF9500]',
    bg: 'bg-[#FF9500]/14',
    text: 'text-[#B26A00]',
  },
  captcha_2: {
    label: '二次人机',
    dot: 'bg-[#FF6B00]',
    bg: 'bg-[#FF6B00]/15',
    text: 'text-[#C2410C]',
  },
  banned: {
    label: '已封禁',
    dot: 'bg-[#FF3B30]',
    bg: 'bg-[#FF3B30]/12',
    text: 'text-[#D70015]',
  },
  unbanned: {
    label: '已解封',
    dot: 'bg-[#00C7BE]',
    bg: 'bg-[#00C7BE]/14',
    text: 'text-[#0E7490]',
  },
  unsupported_region: {
    label: '地区受限',
    dot: 'bg-[#FF9500]',
    bg: 'bg-[#FF9500]/12',
    text: 'text-[#B26A00]',
  },
};

export function HealthPill({ status }: { status?: HealthStatus }) {
  const cfg = HEALTH_META[status || 'pending_verify'] || HEALTH_META.pending_verify;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cfg.bg} ${cfg.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

export function TierPill({ tier }: { tier?: TierStatus }) {
  if (tier === 'ultra') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-gradient-to-r from-[#AF52DE]/15 to-[#0071E3]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#7E22CE]">
        Ultra 母号
      </span>
    );
  }
  if (tier === 'pro') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#0071E3]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#0071E3]">
        Pro
      </span>
    );
  }
  if (tier === 'free') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-[#48484A]">
        Free 普号
      </span>
    );
  }
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-black/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#86868B]">
      待定级
    </span>
  );
}

export function StagePill({
  stage,
  rechargeSupplierName,
  deliveredTo,
}: {
  stage?: WorkflowStage;
  rechargeSupplierName?: string | null;
  deliveredTo?: string;
}) {
  if (stage === 'recharging') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#5856D6]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#4338CA]">
        升级中{rechargeSupplierName ? ` · ${rechargeSupplierName}` : ''}
      </span>
    );
  }
  if (stage === 'delivered') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#0071E3]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#0071E3]">
        已交付{deliveredTo ? ` → ${deliveredTo}` : ''}
      </span>
    );
  }
  if (stage === 'returned') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6E73]">
        已退换
      </span>
    );
  }
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[11px] font-medium text-[#86868B]">
      在库
    </span>
  );
}

export function AccountStatusPill({ status }: { status: AccountStatus }) {
  const map: Record<AccountStatus, HealthStatus> = {
    pending_verify: 'pending_verify',
    verified: 'normal',
    rt_invalid: 'rt_invalid',
    model_invalid: 'captcha_1',
    delivered: 'normal',
    delivery_failed: 'rt_invalid',
  };
  return <HealthPill status={map[status] || 'pending_verify'} />;
}

export function LinkStatusPill({ status }: { status: LinkStatus }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#34C759]/12 px-2.5 py-0.5 text-xs font-medium text-[#1E8E3E]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />
        进行中
      </span>
    );
  }
  if (status === 'expired') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#FF9500]/12 px-2.5 py-0.5 text-xs font-medium text-[#B26A00]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#FF9500]" />
        已过期
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-black/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#6E6E73]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#86868B]" />
      已关闭
    </span>
  );
}

export function ParseSourceBadge({ source }: { source: 'regex' | 'workers_ai' | 'manual' }) {
  if (source === 'workers_ai') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#AF52DE]/12 px-2 py-0.5 text-[11px] font-medium text-[#8944AB]">
        Workers AI
      </span>
    );
  }
  if (source === 'manual') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#6E6E73]">
        人工校对
      </span>
    );
  }
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#0071E3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0071E3]">
      规则极速
    </span>
  );
}
