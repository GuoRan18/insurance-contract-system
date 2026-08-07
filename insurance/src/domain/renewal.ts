/**
 * 续签领域模块（纯函数）。
 * 职责：续签待办的幂等生成、待办闭环、框架合同续签执行。
 * 约束：零 React / 零浏览器 API，不抛异常。
 */
import { calcExpiryDate, daysUntil, isValidDateString, nowIso, todayStr } from '@/domain/dateUtils';
import { makeLog } from '@/domain/contractOps';
import { applyTransition, deriveFrameworkStatus } from '@/domain/status';
import type {
  DateString,
  DateTimeString,
  FrameworkContract,
  RenewalRecord,
  RenewalTask,
} from '@/types/contract';
import { DEFAULTS } from '@/types/contract';
import { newId } from '@/utils/id';

/** 不再生成续签待办的状态 */
const BLOCKED_STATUSES: readonly string[] = ['已终止', '续签中', '已续签'];

/**
 * 续签待办的幂等键：`${frameworkId}::${expiryDate}`。
 */
export function renewalTaskKey(frameworkId: string, expiryDate: DateString): string {
  return `${frameworkId}::${expiryDate}`;
}

/**
 * 判断单个框架合同当前是否应生成续签待办。
 */
export function shouldGenerateRenewalTask(
  c: FrameworkContract,
  today: DateString = todayStr(),
): boolean {
  if (c.renewalMode !== '自动续签' && c.renewalMode !== '需重新谈判') return false;
  if (BLOCKED_STATUSES.includes(c.status)) return false;
  if (!isValidDateString(c.expiryDate)) return false;
  const left = daysUntil(c.expiryDate, today);
  if (Number.isNaN(left)) return false;
  const remind = Number.isFinite(c.remindDays) && c.remindDays >= 0 ? c.remindDays : DEFAULTS.defaultRemindDays;
  return left <= remind;
}

/**
 * 生成**新增的**续签待办（不含已存在的）。
 * 幂等：`existingTasks` 中已存在相同 key 的待办（无论 open/completed/closed）一律跳过。
 */
export function generateRenewalTasks(
  frameworks: FrameworkContract[],
  existingTasks: RenewalTask[],
  today: DateString = todayStr(),
  now: DateTimeString = nowIso(),
): RenewalTask[] {
  const seen = new Set<string>(existingTasks.map((t) => t.key));
  const created: RenewalTask[] = [];
  for (const framework of frameworks) {
    if (!shouldGenerateRenewalTask(framework, today)) continue;
    const key = renewalTaskKey(framework.id, framework.expiryDate);
    if (seen.has(key)) continue;
    seen.add(key);
    created.push({
      id: newId(),
      key,
      frameworkId: framework.id,
      frameworkContractNo: framework.contractNo,
      insurerName: framework.insurerName,
      expiryDate: framework.expiryDate,
      renewalMode: framework.renewalMode,
      status: 'open',
      createdAt: now,
      closedAt: null,
      closeReason: '',
      operator: '',
    });
  }
  return created;
}

/** 续签执行结果 */
type RenewResult = { ok: true; contract: FrameworkContract } | { ok: false; error: string };

/**
 * 执行框架合同续签：进入新周期，写续签历史与两条日志。
 */
export function renewFramework(
  contract: FrameworkContract,
  opts: {
    newEffectiveDate: DateString;
    newTermMonths: number;
    newExpiryDate?: DateString;
    operator: string;
    note?: string;
    today?: DateString;
    now?: DateTimeString;
  },
): RenewResult {
  const {
    newEffectiveDate,
    newTermMonths,
    newExpiryDate,
    operator,
    note = '',
    today = todayStr(),
    now = nowIso(),
  } = opts;

  if (!isValidDateString(newEffectiveDate)) {
    return { ok: false, error: '请填写合法的新生效日期' };
  }
  if (!Number.isFinite(newTermMonths) || !Number.isInteger(newTermMonths) || newTermMonths < 1) {
    return { ok: false, error: '新合同期限必须是不小于 1 的整数月' };
  }
  const overridden = typeof newExpiryDate === 'string' && newExpiryDate !== '';
  if (overridden && !isValidDateString(newExpiryDate)) {
    return { ok: false, error: '请填写合法的新到期日' };
  }
  const resolvedExpiry = overridden
    ? (newExpiryDate as DateString)
    : calcExpiryDate(newEffectiveDate, newTermMonths);
  if (!isValidDateString(resolvedExpiry)) {
    return { ok: false, error: '无法推算新的到期日，请检查生效日期与期限' };
  }

  const previousExpiryDate = contract.expiryDate;
  const record: RenewalRecord = {
    id: newId(),
    renewalDate: today,
    previousExpiryDate,
    newExpiryDate: resolvedExpiry,
    operator,
    note,
  };

  const renewed: FrameworkContract = {
    ...contract,
    effectiveDate: newEffectiveDate,
    termMonths: newTermMonths,
    expiryDate: resolvedExpiry,
    expiryDateOverridden: overridden,
    status: '生效中',
    renewalHistory: [...contract.renewalHistory, record],
    updatedAt: now,
  };
  const nextStatus = deriveFrameworkStatus(renewed, today);

  const renewLog = makeLog(
    '续签',
    operator,
    `续签完成：到期日 ${previousExpiryDate} → ${resolvedExpiry}；新生效日 ${newEffectiveDate}`,
    now,
  );
  const statusLogEntry = makeLog(
    '状态变更',
    operator,
    `状态：${contract.status} → ${nextStatus}（新周期）`,
    now,
  );

  return {
    ok: true,
    contract: {
      ...renewed,
      status: nextStatus,
      logs: [...contract.logs, renewLog, statusLogEntry],
    },
  };
}

/**
 * 「启动续签」：状态流转到「续签中」。生效中直接启动为非法流转。
 */
export function startRenewal(
  contract: FrameworkContract,
  operator: string,
  now: DateTimeString = nowIso(),
): RenewResult {
  return applyTransition(contract, '续签中', { operator, kind: 'framework', now });
}

/**
 * 待办标记完成。已是 completed/closed 时原样返回。
 */
export function completeRenewalTask(
  task: RenewalTask,
  operator: string,
  now: DateTimeString = nowIso(),
): RenewalTask {
  if (task.status !== 'open') return task;
  return { ...task, status: 'completed', closedAt: now, operator };
}

/** 待办关闭结果 */
type CloseResult = { ok: true; task: RenewalTask } | { ok: false; error: string };

/**
 * 待办标记关闭，必须填写关闭原因。
 */
export function closeRenewalTask(
  task: RenewalTask,
  reason: string,
  operator: string,
  now: DateTimeString = nowIso(),
): CloseResult {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed === '') return { ok: false, error: '请填写关闭原因' };
  return {
    ok: true,
    task: { ...task, status: 'closed', closeReason: trimmed, closedAt: now, operator },
  };
}
