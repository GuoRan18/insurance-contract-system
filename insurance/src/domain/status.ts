/**
 * 状态与预警领域模块（纯函数）。
 * 职责：预警分级、按日期推导状态、状态机流转校验与执行、批量刷新。
 * 约束：零 React / 零浏览器 API。
 */
import { daysUntil, isValidDateString, nowIso, todayStr } from '@/domain/dateUtils';
import type {
  BusinessContract,
  BusinessStatus,
  ContractKind,
  ContractStatus,
  DateString,
  DateTimeString,
  FrameworkContract,
  FrameworkStatus,
  LogEntry,
  WarningLevel,
} from '@/types/contract';
import { DEFAULTS, MANUAL_STATUSES } from '@/types/contract';
import { newId } from '@/utils/id';

/**
 * 内部日志构造器。
 * 说明：`makeLog` 的正式出口在 `@/domain/contractOps`，但 contractOps 依赖本模块的
 * `deriveFrameworkStatus`，为避免循环导入，本模块使用同构的私有实现。
 */
function statusLog(operator: string, detail: string, now: DateTimeString): LogEntry {
  const who = typeof operator === 'string' && operator.trim() !== '' ? operator : DEFAULTS.defaultOperator;
  return { id: newId(), timestamp: now, operator: who, action: '状态变更', detail };
}

/** 取合同的有效提醒天数，缺失/非法时回退到全局默认值 */
function remindDaysOf(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : DEFAULTS.defaultRemindDays;
}

/**
 * 预警分级。
 * `NaN` → green；`<= 7` （含负数/已过期）→ red；`<= 30` → orange；`<= remindDays` → yellow；否则 green。
 * 若 `remindDays < 30`，黄色区间为空，直接由橙跳绿。
 */
export function getWarningLevel(
  daysLeft: number,
  remindDays: number = DEFAULTS.defaultRemindDays,
): WarningLevel {
  if (!Number.isFinite(daysLeft)) return 'green';
  const remind = remindDaysOf(remindDays);
  if (daysLeft <= DEFAULTS.redDays) return 'red';
  if (daysLeft <= DEFAULTS.orangeDays) return 'orange';
  if (daysLeft <= remind) return 'yellow';
  return 'green';
}

/**
 * 按到期日推导框架合同状态。
 * 人工流转状态（续签中/已续签/已终止）原样返回，不被日期覆盖。
 */
export function deriveFrameworkStatus(
  c: FrameworkContract,
  today: DateString = todayStr(),
): FrameworkStatus {
  if ((MANUAL_STATUSES as readonly string[]).includes(c.status)) return c.status;
  if (!isValidDateString(c.expiryDate)) return c.status;
  const left = daysUntil(c.expiryDate, today);
  if (Number.isNaN(left)) return c.status;
  if (left < 0) return '已到期';
  if (left <= remindDaysOf(c.remindDays)) return '即将到期';
  return '生效中';
}

/**
 * 按保险止期推导业务合同状态。「已终止」原样返回。
 */
export function deriveBusinessStatus(
  c: BusinessContract,
  today: DateString = todayStr(),
): BusinessStatus {
  if (c.status === '已终止') return c.status;
  if (!isValidDateString(c.insuranceEnd)) return c.status;
  const left = daysUntil(c.insuranceEnd, today);
  if (Number.isNaN(left)) return c.status;
  if (left < 0) return '已到期';
  if (left <= remindDaysOf(c.remindDays)) return '即将到期';
  return '生效中';
}

/** 框架合同状态机邻接表 */
export const FRAMEWORK_TRANSITIONS: Readonly<Record<FrameworkStatus, readonly FrameworkStatus[]>> = {
  生效中: ['即将到期', '已到期', '已终止'],
  即将到期: ['已到期', '续签中', '已终止'],
  已到期: ['续签中', '已终止'],
  续签中: ['已续签', '已终止'],
  已续签: ['生效中', '已终止'],
  已终止: [],
};

/** 业务合同状态机邻接表 */
export const BUSINESS_TRANSITIONS: Readonly<Record<BusinessStatus, readonly BusinessStatus[]>> = {
  生效中: ['即将到期', '已到期', '已终止'],
  即将到期: ['已到期', '已终止'],
  已到期: ['已终止'],
  已终止: [],
};

/**
 * 状态流转合法性判断。`from === to` 视为幂等无操作，返回 true；未知状态返回 false。
 */
export function canTransition(from: ContractStatus, to: ContractStatus, kind: ContractKind): boolean {
  if (from === to) return true;
  const table: Record<string, readonly string[] | undefined> =
    kind === 'framework' ? FRAMEWORK_TRANSITIONS : BUSINESS_TRANSITIONS;
  const allowed = table[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/** 状态流转结果 */
type TransitionResult<T> = { ok: true; contract: T } | { ok: false; error: string };

/**
 * 校验并执行状态流转，成功时返回**新对象**并追加一条「状态变更」日志。
 * 非法流转返回 `{ ok:false, error }`，不抛异常。
 */
export function applyTransition<T extends FrameworkContract | BusinessContract>(
  contract: T,
  to: ContractStatus,
  opts: { operator: string; reason?: string; kind: ContractKind; now?: DateTimeString },
): TransitionResult<T> {
  const { operator, reason = '', kind, now = nowIso() } = opts;
  if (!canTransition(contract.status, to, kind)) {
    return { ok: false, error: `不允许从「${contract.status}」流转到「${to}」` };
  }
  // 幂等：状态未变化视为无操作，保持原引用
  if (contract.status === to) return { ok: true, contract };

  const detail = reason.trim() === ''
    ? `状态：${contract.status} → ${to}`
    : `状态：${contract.status} → ${to}；原因：${reason.trim()}`;

  const next = {
    ...contract,
    status: to,
    updatedAt: now,
    logs: [...contract.logs, statusLog(operator, detail, now)],
  } as T;
  return { ok: true, contract: next };
}

/** 批量刷新结果 */
interface RefreshResult<T> {
  list: T[];
  changed: number;
}

/**
 * 批量刷新框架合同状态（应用启动 / 跨天时调用）。
 * 只有状态实际变化的条目才产生新对象并追加日志，未变化的保持原引用。
 */
export function refreshFrameworkStatuses(
  list: FrameworkContract[],
  today: DateString = todayStr(),
  operator = '系统',
  now: DateTimeString = nowIso(),
): RefreshResult<FrameworkContract> {
  let changed = 0;
  const next = list.map((item) => {
    const derived = deriveFrameworkStatus(item, today);
    if (derived === item.status) return item;
    changed += 1;
    return {
      ...item,
      status: derived,
      updatedAt: now,
      logs: [...item.logs, statusLog(operator, `到期自动流转：${item.status} → ${derived}`, now)],
    };
  });
  return { list: changed === 0 ? list : next, changed };
}

/**
 * 批量刷新业务合同状态，规则同 `refreshFrameworkStatuses`。
 */
export function refreshBusinessStatuses(
  list: BusinessContract[],
  today: DateString = todayStr(),
  operator = '系统',
  now: DateTimeString = nowIso(),
): RefreshResult<BusinessContract> {
  let changed = 0;
  const next = list.map((item) => {
    const derived = deriveBusinessStatus(item, today);
    if (derived === item.status) return item;
    changed += 1;
    return {
      ...item,
      status: derived,
      updatedAt: now,
      logs: [...item.logs, statusLog(operator, `到期自动流转：${item.status} → ${derived}`, now)],
    };
  });
  return { list: changed === 0 ? list : next, changed };
}
