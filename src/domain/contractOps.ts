/**
 * 合同操作领域模块（纯函数）。
 * 职责：编号生成、佣金计算、表单值与实体互转、差异日志、字段校验、删除守卫。
 * 约束：零 React / 零浏览器 API，不抛异常（失败一律用返回值表达）。
 */
import { calcExpiryDate, isValidDateString, nowIso, todayStr, yearOf } from '@/domain/dateUtils';
import { deriveBusinessStatus, deriveFrameworkStatus } from '@/domain/status';
import type {
  AppSettings,
  BusinessContract,
  BusinessFormValues,
  ContractKind,
  DateString,
  DateTimeString,
  FieldError,
  FrameworkContract,
  FrameworkFormValues,
  LogAction,
  LogEntry,
  ValidationResult,
} from '@/types/contract';
import { BUSINESS_FIELD_LABELS, DEFAULTS, FRAMEWORK_FIELD_LABELS } from '@/types/contract';
import { newId } from '@/utils/id';

/**
 * 构造一条操作日志。`operator` 为空串时回退到默认操作人。
 */
export function makeLog(
  action: LogAction,
  operator: string,
  detail: string,
  now: DateTimeString = nowIso(),
): LogEntry {
  const who = typeof operator === 'string' && operator.trim() !== '' ? operator : DEFAULTS.defaultOperator;
  return { id: newId(), timestamp: now, operator: who, action, detail };
}

/**
 * 生成下一个业务编号。
 * framework → `FW-{year}-{3位}`；business → `BZ-{year}-{4位}`。
 * 扫描已有编号中同前缀同年份的最大序号 +1；序号超过位数上限时自然增长，不截断。
 */
export function nextContractNo(
  kind: ContractKind,
  existingNos: string[],
  year: number = new Date().getFullYear(),
): string {
  const prefix = kind === 'framework' ? 'FW' : 'BZ';
  const width = kind === 'framework' ? 3 : 4;
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  let max = 0;
  for (const no of existingNos) {
    if (typeof no !== 'string') continue;
    const matched = pattern.exec(no.trim());
    if (!matched) continue;
    const seq = Number.parseInt(matched[1], 10);
    if (Number.isFinite(seq) && seq > max) max = seq;
  }
  return `${prefix}-${year}-${String(max + 1).padStart(width, '0')}`;
}

/**
 * 佣金 = 保费 × 佣金比例%，保留 2 位小数。
 * 任一参数非有限数返回 0；负数原样计算（允许冲销）。
 */
export function calcCommission(premium: number, rate: number): number {
  if (!Number.isFinite(premium) || !Number.isFinite(rate)) return 0;
  return Math.round(premium * rate) / 100;
}

/**
 * 新建框架合同的初始表单值。
 */
export function emptyFrameworkForm(
  settings: AppSettings,
  existingNos: string[],
  today: DateString = todayStr(),
): FrameworkFormValues {
  const termMonths = DEFAULTS.termMonths;
  return {
    contractNo: nextContractNo('framework', existingNos, yearOf(today)),
    insurerName: '',
    signingEntity: settings.signingEntity,
    contractType: DEFAULTS.contractType,
    signDate: today,
    effectiveDate: today,
    termMonths,
    expiryDate: calcExpiryDate(today, termMonths),
    expiryDateOverridden: false,
    renewalMode: DEFAULTS.renewalMode,
    remindDays: settings.defaultRemindDays,
    businessScope: [],
    contactPerson: '',
    contactPhone: '',
    remark: '',
  };
}

/**
 * 新建业务合同的初始表单值。
 */
export function emptyBusinessForm(
  settings: AppSettings,
  existingNos: string[],
  today: DateString = todayStr(),
  frameworkContractNo = '',
): BusinessFormValues {
  return {
    contractNo: nextContractNo('business', existingNos, yearOf(today)),
    clientName: '',
    projectName: '',
    frameworkContractNo,
    insurer: '',
    insuranceType: DEFAULTS.insuranceType,
    sumInsured: 0,
    premium: 0,
    commissionRate: DEFAULTS.commissionRate,
    commissionAmount: 0,
    commissionOverridden: false,
    policyNo: '',
    insuranceStart: today,
    insuranceEnd: calcExpiryDate(today, DEFAULTS.termMonths),
    signDate: today,
    performanceStatus: DEFAULTS.performanceStatus,
    paymentStatus: DEFAULTS.paymentStatus,
    remindDays: settings.defaultRemindDays,
    handler: settings.defaultOperator,
    remark: '',
  };
}

/**
 * 框架合同实体 → 表单值（编辑时用），数组字段做浅拷贝避免误改原实体。
 */
export function toFrameworkForm(c: FrameworkContract): FrameworkFormValues {
  return {
    contractNo: c.contractNo,
    insurerName: c.insurerName,
    signingEntity: c.signingEntity,
    contractType: c.contractType,
    signDate: c.signDate,
    effectiveDate: c.effectiveDate,
    termMonths: c.termMonths,
    expiryDate: c.expiryDate,
    expiryDateOverridden: c.expiryDateOverridden,
    renewalMode: c.renewalMode,
    remindDays: c.remindDays,
    businessScope: [...c.businessScope],
    contactPerson: c.contactPerson,
    contactPhone: c.contactPhone,
    remark: c.remark,
  };
}

/**
 * 业务合同实体 → 表单值（编辑时用）。
 */
export function toBusinessForm(c: BusinessContract): BusinessFormValues {
  return {
    contractNo: c.contractNo,
    clientName: c.clientName,
    projectName: c.projectName,
    frameworkContractNo: c.frameworkContractNo,
    insurer: c.insurer,
    insuranceType: c.insuranceType,
    sumInsured: c.sumInsured,
    premium: c.premium,
    commissionRate: c.commissionRate,
    commissionAmount: c.commissionAmount,
    commissionOverridden: c.commissionOverridden,
    policyNo: c.policyNo,
    insuranceStart: c.insuranceStart,
    insuranceEnd: c.insuranceEnd,
    signDate: c.signDate,
    performanceStatus: c.performanceStatus,
    paymentStatus: c.paymentStatus,
    remindDays: c.remindDays,
    handler: c.handler,
    remark: c.remark,
  };
}

/** 未手工覆盖时重算到期日；重算失败（生效日非法）则保留表单原值 */
function resolveExpiryDate(values: FrameworkFormValues): DateString {
  if (values.expiryDateOverridden) return values.expiryDate;
  const recalculated = calcExpiryDate(values.effectiveDate, values.termMonths);
  return recalculated === '' ? values.expiryDate : recalculated;
}

/** 未手工覆盖时重算佣金金额 */
function resolveCommission(values: BusinessFormValues): number {
  if (values.commissionOverridden) return values.commissionAmount;
  return calcCommission(values.premium, values.commissionRate);
}

/**
 * 表单值 → 新的框架合同实体。
 */
export function createFrameworkContract(
  values: FrameworkFormValues,
  operator: string,
  today: DateString = todayStr(),
  now: DateTimeString = nowIso(),
): FrameworkContract {
  const base: FrameworkContract = {
    ...values,
    businessScope: [...values.businessScope],
    expiryDate: resolveExpiryDate(values),
    id: newId(),
    status: '生效中',
    renewalHistory: [],
    createdAt: now,
    updatedAt: now,
    logs: [],
  };
  return {
    ...base,
    status: deriveFrameworkStatus(base, today),
    logs: [makeLog('新建', operator, `创建框架合同 ${values.contractNo}`, now)],
  };
}

/**
 * 合并表单值到已有框架合同，生成差异日志。
 * 无任何字段变化时**不追加日志且直接返回原对象**。
 */
export function updateFrameworkContract(
  prev: FrameworkContract,
  values: FrameworkFormValues,
  operator: string,
  today: DateString = todayStr(),
  now: DateTimeString = nowIso(),
): FrameworkContract {
  const candidate: FrameworkContract = {
    ...prev,
    ...values,
    businessScope: [...values.businessScope],
    expiryDate: resolveExpiryDate(values),
  };
  const detail = describeChanges(
    prev as unknown as Record<string, unknown>,
    candidate as unknown as Record<string, unknown>,
    FRAMEWORK_FIELD_LABELS,
  );
  if (detail === '') return prev;

  const merged: FrameworkContract = {
    ...candidate,
    updatedAt: now,
    logs: [...prev.logs, makeLog('编辑', operator, detail, now)],
  };
  return { ...merged, status: deriveFrameworkStatus(merged, today) };
}

/**
 * 表单值 → 新的业务合同实体。
 */
export function createBusinessContract(
  values: BusinessFormValues,
  operator: string,
  today: DateString = todayStr(),
  now: DateTimeString = nowIso(),
): BusinessContract {
  const base: BusinessContract = {
    ...values,
    commissionAmount: resolveCommission(values),
    id: newId(),
    status: '生效中',
    createdAt: now,
    updatedAt: now,
    logs: [],
  };
  return {
    ...base,
    status: deriveBusinessStatus(base, today),
    logs: [makeLog('新建', operator, `创建业务合同 ${values.contractNo}`, now)],
  };
}

/**
 * 合并表单值到已有业务合同，生成差异日志。无变化时直接返回原对象。
 */
export function updateBusinessContract(
  prev: BusinessContract,
  values: BusinessFormValues,
  operator: string,
  today: DateString = todayStr(),
  now: DateTimeString = nowIso(),
): BusinessContract {
  const candidate: BusinessContract = {
    ...prev,
    ...values,
    commissionAmount: resolveCommission(values),
  };
  const detail = describeChanges(
    prev as unknown as Record<string, unknown>,
    candidate as unknown as Record<string, unknown>,
    BUSINESS_FIELD_LABELS,
  );
  if (detail === '') return prev;

  const merged: BusinessContract = {
    ...candidate,
    updatedAt: now,
    logs: [...prev.logs, makeLog('编辑', operator, detail, now)],
  };
  return { ...merged, status: deriveBusinessStatus(merged, today) };
}

/** 把任意值规范化为可比较的展示字符串 */
function normalizeValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join('、');
  if (typeof v === 'boolean') return v ? '是' : '否';
  return String(v);
}

/**
 * 生成「字段: 前值 → 后值」的变更摘要，多项用中文分号分隔。
 * 只比较 `labels` 中出现的键；空值显示 `(空)`；无变化返回空串。
 */
export function describeChanges(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
  labels: Record<string, string>,
): string {
  const parts: string[] = [];
  for (const key of Object.keys(labels)) {
    const before = normalizeValue(prev[key]);
    const after = normalizeValue(next[key]);
    if (before === after) continue;
    parts.push(`${labels[key]}: ${before === '' ? '(空)' : before} → ${after === '' ? '(空)' : after}`);
  }
  return parts.join('；');
}

/** 判断是否为 >= min 的整数 */
function isIntegerInRange(v: unknown, min: number, max: number): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

/**
 * 框架合同表单校验。
 * @param existingNos 已占用的编号（调用方需先剔除自身编号）
 */
export function validateFramework(
  values: FrameworkFormValues,
  existingNos: string[],
): ValidationResult {
  const errors: FieldError[] = [];
  const no = (values.contractNo ?? '').trim();
  if (no === '') {
    errors.push({ field: 'contractNo', message: '请填写合同编号' });
  } else if (existingNos.includes(no)) {
    errors.push({ field: 'contractNo', message: '合同编号已存在，请更换' });
  }
  if ((values.insurerName ?? '').trim() === '') {
    errors.push({ field: 'insurerName', message: '请填写保险公司名称' });
  }
  if ((values.signingEntity ?? '').trim() === '') {
    errors.push({ field: 'signingEntity', message: '请填写签约主体' });
  }
  if (!values.contractType) {
    errors.push({ field: 'contractType', message: '请选择合同类型' });
  }
  if (!values.renewalMode) {
    errors.push({ field: 'renewalMode', message: '请选择续签方式' });
  }
  if (!isValidDateString(values.signDate)) {
    errors.push({ field: 'signDate', message: '请填写合法的签订日期' });
  }
  if (!isValidDateString(values.effectiveDate)) {
    errors.push({ field: 'effectiveDate', message: '请填写合法的生效日期' });
  }
  if (!isIntegerInRange(values.termMonths, 1, Number.MAX_SAFE_INTEGER)) {
    errors.push({ field: 'termMonths', message: '合同期限必须是不小于 1 的整数月' });
  }
  if (!isValidDateString(values.expiryDate)) {
    errors.push({ field: 'expiryDate', message: '请填写合法的到期日' });
  } else if (isValidDateString(values.effectiveDate) && values.expiryDate <= values.effectiveDate) {
    errors.push({ field: 'expiryDate', message: '到期日必须晚于生效日期' });
  }
  if (!isIntegerInRange(values.remindDays, 0, 365)) {
    errors.push({ field: 'remindDays', message: '提前提醒天数需为 0~365 的整数' });
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 业务合同表单校验。
 * @param existingNos 已占用的业务合同编号（调用方需先剔除自身编号）
 * @param frameworkNos 现存框架合同编号全集
 */
export function validateBusiness(
  values: BusinessFormValues,
  existingNos: string[],
  frameworkNos: string[],
): ValidationResult {
  const errors: FieldError[] = [];
  const no = (values.contractNo ?? '').trim();
  if (no === '') {
    errors.push({ field: 'contractNo', message: '请填写合同编号' });
  } else if (existingNos.includes(no)) {
    errors.push({ field: 'contractNo', message: '合同编号已存在，请更换' });
  }
  if ((values.clientName ?? '').trim() === '') {
    errors.push({ field: 'clientName', message: '请填写客户名称' });
  }
  if ((values.projectName ?? '').trim() === '') {
    errors.push({ field: 'projectName', message: '请填写项目名称' });
  }
  const frameworkNo = (values.frameworkContractNo ?? '').trim();
  if (frameworkNo === '') {
    errors.push({ field: 'frameworkContractNo', message: '请选择关联的框架合同' });
  } else if (!frameworkNos.includes(frameworkNo)) {
    errors.push({ field: 'frameworkContractNo', message: '关联的框架合同不存在' });
  }
  if ((values.insurer ?? '').trim() === '') {
    errors.push({ field: 'insurer', message: '请填写承保保险公司' });
  }
  if (!values.insuranceType) {
    errors.push({ field: 'insuranceType', message: '请选择险种' });
  }
  if (!Number.isFinite(values.sumInsured) || values.sumInsured < 0) {
    errors.push({ field: 'sumInsured', message: '保额需为不小于 0 的数值' });
  }
  if (!Number.isFinite(values.premium) || values.premium < 0) {
    errors.push({ field: 'premium', message: '保费需为不小于 0 的数值' });
  }
  if (!Number.isFinite(values.commissionRate) || values.commissionRate < 0 || values.commissionRate > 100) {
    errors.push({ field: 'commissionRate', message: '佣金比例需在 0~100 之间' });
  }
  if (!Number.isFinite(values.commissionAmount)) {
    errors.push({ field: 'commissionAmount', message: '佣金金额需为数值' });
  }
  if (!isValidDateString(values.signDate)) {
    errors.push({ field: 'signDate', message: '请填写合法的签订日期' });
  }
  if (!isValidDateString(values.insuranceStart)) {
    errors.push({ field: 'insuranceStart', message: '请填写合法的保险起期' });
  }
  if (!isValidDateString(values.insuranceEnd)) {
    errors.push({ field: 'insuranceEnd', message: '请填写合法的保险止期' });
  } else if (isValidDateString(values.insuranceStart) && values.insuranceEnd < values.insuranceStart) {
    errors.push({ field: 'insuranceEnd', message: '保险止期不能早于保险起期' });
  }
  if (!isIntegerInRange(values.remindDays, 0, 365)) {
    errors.push({ field: 'remindDays', message: '提前提醒天数需为 0~365 的整数' });
  }
  if ((values.handler ?? '').trim() === '') {
    errors.push({ field: 'handler', message: '请填写经办人' });
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 删除框架合同的守卫：名下存在业务合同时禁止删除。
 */
export function canDeleteFramework(
  framework: FrameworkContract,
  businesses: BusinessContract[],
): { allowed: boolean; relatedCount: number; reason: string } {
  const relatedCount = businesses.filter((b) => b.frameworkContractNo === framework.contractNo).length;
  if (relatedCount > 0) {
    return {
      allowed: false,
      relatedCount,
      reason: `该框架合同下存在 ${relatedCount} 份业务合同，请先删除或改挂后再删除`,
    };
  }
  return { allowed: true, relatedCount: 0, reason: '' };
}
