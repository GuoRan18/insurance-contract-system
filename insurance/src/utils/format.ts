/**
 * 展示层格式化工具（纯函数，零副作用、零框架依赖，可直接单测）。
 */
import type { DateString, DateTimeString } from '@/types/contract';

/** 空值统一占位符 */
const PLACEHOLDER = '—';

/**
 * 千分位格式化，保留 2 位小数。
 * @param v 数值
 * @returns 形如 `1,234.56`
 */
function groupWithTwoDecimals(v: number): string {
  const fixed = Math.abs(v).toFixed(2);
  const [intPart = '0', decPart = '00'] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = v < 0 ? '-' : '';
  return `${sign}${grouped}.${decPart}`;
}

/**
 * 带货币符号的金额，如 `¥1,234.56`。非有限数返回 `¥0.00`。
 */
export function formatMoney(v: number): string {
  if (!Number.isFinite(v)) return '¥0.00';
  return `¥${groupWithTwoDecimals(v)}`;
}

/**
 * 不带货币符号的金额，如 `1,234.56`，用于表格右对齐列。非有限数返回 `0.00`。
 */
export function formatMoneyPlain(v: number): string {
  if (!Number.isFinite(v)) return '0.00';
  return groupWithTwoDecimals(v);
}

/**
 * 百分比展示：`15%` / `12.5%`（去掉多余的 `.0`）。非有限数返回 `0%`。
 */
export function formatPercent(v: number): string {
  if (!Number.isFinite(v)) return '0%';
  const rounded = Math.round(v * 100) / 100;
  return `${rounded}%`;
}

/**
 * 日期展示：原样返回 `YYYY-MM-DD`，空值返回 `—`。
 */
export function formatDateCN(d: DateString): string {
  if (typeof d !== 'string' || d.trim() === '') return PLACEHOLDER;
  return d;
}

/**
 * 日期时间展示：ISO 字符串 → `YYYY-MM-DD HH:mm`（本地时区），空值/非法返回 `—`。
 */
export function formatDateTimeCN(d: DateTimeString): string {
  if (typeof d !== 'string' || d.trim() === '') return PLACEHOLDER;
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return PLACEHOLDER;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * 剩余天数文案：`剩 12 天` / `今天到期` / `已逾期 5 天` / `—`。
 */
export function formatDaysLeft(n: number): string {
  if (!Number.isFinite(n)) return PLACEHOLDER;
  if (n > 0) return `剩 ${n} 天`;
  if (n === 0) return '今天到期';
  return `已逾期 ${Math.abs(n)} 天`;
}

/**
 * 超长文本截断，超出部分用省略号代替。
 */
export function truncate(s: string, max = 20): string {
  if (typeof s !== 'string') return '';
  if (max <= 0) return '';
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}
