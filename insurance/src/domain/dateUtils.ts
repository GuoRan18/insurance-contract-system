/**
 * 日期计算领域模块（纯函数）。
 * 约束：本文件唯一允许的外部依赖是 dayjs，禁止接触任何浏览器 API。
 * 「今天」只在 `todayStr()` 里读一次系统时间，其余函数一律通过参数注入，保证可测。
 */
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import type { DateString, DateTimeString } from '@/types/contract';

dayjs.extend(customParseFormat);

/** 统一日期格式 */
const DATE_FORMAT = 'YYYY-MM-DD';
/** 形态校验正则 */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 返回本地「今天」的 `YYYY-MM-DD`。
 * 这是全项目唯一读取系统时间的日期函数，其它函数均把它作为默认参数。
 */
export function todayStr(): DateString {
  return dayjs().format(DATE_FORMAT);
}

/**
 * 判断是否是合法的 `YYYY-MM-DD` 日期字符串。
 * `''` / `null` / `undefined` / `'2026-02-30'` 一律返回 false。
 */
export function isValidDateString(s: unknown): s is DateString {
  if (typeof s !== 'string') return false;
  if (!DATE_PATTERN.test(s)) return false;
  return dayjs(s, DATE_FORMAT, true).isValid();
}

/**
 * 把任意可解析输入转换为 `YYYY-MM-DD`；不可解析时返回空串。
 */
export function toDateString(input: string | number | Date): DateString {
  if (input === null || input === undefined || input === '') return '';
  const d = dayjs(input);
  return d.isValid() ? d.format(DATE_FORMAT) : '';
}

/**
 * 日期加/减整月。非法日期原样返回；月末溢出交由 dayjs 处理
 * （`2026-01-31` + 1 月 = `2026-02-28`）。
 */
export function addMonths(date: DateString, months: number): DateString {
  if (!isValidDateString(date)) return date;
  if (!Number.isFinite(months)) return date;
  const step = Math.trunc(months);
  return dayjs(date, DATE_FORMAT, true).add(step, 'month').format(DATE_FORMAT);
}

/**
 * 计算到期日：**到期日 = 生效日 + 期限月 − 1 天**（期满日含当日，保险行业惯例）。
 * @returns 生效日非法或 `termMonths <= 0` 时返回空串
 */
export function calcExpiryDate(effectiveDate: DateString, termMonths: number): DateString {
  if (!isValidDateString(effectiveDate)) return '';
  if (!Number.isFinite(termMonths)) return '';
  const months = Math.trunc(termMonths);
  if (months <= 0) return '';
  return dayjs(effectiveDate, DATE_FORMAT, true)
    .add(months, 'month')
    .subtract(1, 'day')
    .format(DATE_FORMAT);
}

/**
 * 目标日期距今天的自然日差：正数=还剩，0=当天到期，负数=已过期。
 * 任一参数非法返回 `Number.NaN`（调用方需用 `Number.isNaN` 兜底）。
 */
export function daysUntil(target: DateString, today: DateString = todayStr()): number {
  if (!isValidDateString(target) || !isValidDateString(today)) return Number.NaN;
  return dayjs(target).startOf('day').diff(dayjs(today).startOf('day'), 'day');
}

/**
 * 日期字符串比较（`YYYY-MM-DD` 字典序即时间序）。空串排最后。
 */
export function compareDateStr(a: DateString, b: DateString): number {
  const left = typeof a === 'string' ? a : '';
  const right = typeof b === 'string' ? b : '';
  if (left === right) return 0;
  if (left === '') return 1;
  if (right === '') return -1;
  return left < right ? -1 : 1;
}

/**
 * 当前时刻的 ISO 8601 字符串，供日志时间戳使用。
 */
export function nowIso(): DateTimeString {
  return new Date().toISOString();
}

/**
 * 取日期的年份数字；非法输入返回当前年份。
 */
export function yearOf(date: DateString = todayStr()): number {
  if (!isValidDateString(date)) return dayjs().year();
  return dayjs(date, DATE_FORMAT, true).year();
}
