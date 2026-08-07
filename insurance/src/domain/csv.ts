/**
 * CSV 序列化领域模块（纯函数）。
 * 约束：本模块产出**不含 BOM**，BOM 由 `@/utils/file` 的 `downloadCsv` 追加，保持本模块可测。
 */
import { daysUntil, todayStr } from '@/domain/dateUtils';
import type {
  BusinessContract,
  DateString,
  FrameworkContract,
  RenewalTask,
} from '@/types/contract';

/** 行分隔符：\r\n 对 Excel 更友好 */
const ROW_SEPARATOR = '\r\n';
/** 需要引号包裹的字符 */
const NEEDS_QUOTE = /[",\n\r]/;
/** CSV 注入风险的起始字符 */
const INJECTION_PREFIX = /^[=+\-@]/;

/** 待办状态的中文名 */
const TASK_STATUS_LABELS: Record<RenewalTask['status'], string> = {
  open: '待处理',
  completed: '已完成',
  closed: '已关闭',
};

/**
 * CSV 单元格转义。
 * - `null/undefined` → 空串；数组 → `join('、')`
 * - 以 `=`/`+`/`-`/`@` 开头的字符串前置单引号，防止 Excel 公式注入
 * - 含 `, " \n \r` 或以空格开头时用双引号包裹，内部 `"` 转义为 `""`
 */
export function escapeCsvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let text: string;
  if (Array.isArray(v)) text = v.join('、');
  else if (typeof v === 'boolean') text = v ? '是' : '否';
  else text = String(v);

  if (text === '') return '';
  if (INJECTION_PREFIX.test(text)) text = `'${text}`;
  if (NEEDS_QUOTE.test(text) || text.startsWith(' ')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * 拼接 CSV 文本（表头 + 数据行），不含 BOM。
 */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join(ROW_SEPARATOR);
}

/** 剩余天数的 CSV 展示：非法日期输出空串 */
function daysLeftCell(target: DateString, today: DateString): string {
  const left = daysUntil(target, today);
  return Number.isNaN(left) ? '' : String(left);
}

/**
 * 框架合同列表 → CSV。
 */
export function frameworksToCsv(list: FrameworkContract[], today: DateString = todayStr()): string {
  const headers = [
    '合同编号', '保险公司', '签约主体', '合同类型', '签订日期', '生效日期', '期限(月)',
    '到期日', '剩余天数', '状态', '续签方式', '提醒天数', '业务范围', '对接人', '联系方式', '备注',
  ];
  const rows = list.map((c) => [
    c.contractNo,
    c.insurerName,
    c.signingEntity,
    c.contractType,
    c.signDate,
    c.effectiveDate,
    c.termMonths,
    c.expiryDate,
    daysLeftCell(c.expiryDate, today),
    c.status,
    c.renewalMode,
    c.remindDays,
    c.businessScope,
    c.contactPerson,
    c.contactPhone,
    c.remark,
  ]);
  return toCsv(headers, rows);
}

/**
 * 业务合同列表 → CSV。
 */
export function businessesToCsv(list: BusinessContract[], today: DateString = todayStr()): string {
  const headers = [
    '合同编号', '客户名称', '项目名称', '关联框架合同', '承保保险公司', '险种', '保额', '保费',
    '佣金比例(%)', '佣金金额', '保单号', '保险起期', '保险止期', '剩余天数', '签订日期',
    '履约状态', '回款状态', '状态', '经办人', '备注',
  ];
  const rows = list.map((c) => [
    c.contractNo,
    c.clientName,
    c.projectName,
    c.frameworkContractNo,
    c.insurer,
    c.insuranceType,
    c.sumInsured,
    c.premium,
    c.commissionRate,
    c.commissionAmount,
    c.policyNo,
    c.insuranceStart,
    c.insuranceEnd,
    daysLeftCell(c.insuranceEnd, today),
    c.signDate,
    c.performanceStatus,
    c.paymentStatus,
    c.status,
    c.handler,
    c.remark,
  ]);
  return toCsv(headers, rows);
}

/**
 * 续签待办列表 → CSV。
 */
export function renewalTasksToCsv(list: RenewalTask[], today: DateString = todayStr()): string {
  const headers = [
    '框架合同编号', '保险公司', '到期日', '剩余天数', '续签方式', '待办状态',
    '创建时间', '处理时间', '处理人', '关闭原因',
  ];
  const rows = list.map((t) => [
    t.frameworkContractNo,
    t.insurerName,
    t.expiryDate,
    daysLeftCell(t.expiryDate, today),
    t.renewalMode,
    TASK_STATUS_LABELS[t.status] ?? t.status,
    t.createdAt,
    t.closedAt ?? '',
    t.operator,
    t.closeReason,
  ]);
  return toCsv(headers, rows);
}
