/**
 * src/domain/dateUtils.ts 单元测试
 * 契约来源：DESIGN.md §4.1
 * 原则：除 todayStr()/nowIso()/yearOf() 的兜底分支外，一律显式注入固定日期。
 */
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  calcExpiryDate,
  compareDateStr,
  daysUntil,
  isValidDateString,
  nowIso,
  toDateString,
  todayStr,
  yearOf,
} from '@/domain/dateUtils';
import { TODAY } from './factories';

describe('dateUtils.todayStr', () => {
  it('返回 YYYY-MM-DD 形态的字符串', () => {
    expect(todayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('返回值本身必须能通过 isValidDateString 校验', () => {
    expect(isValidDateString(todayStr())).toBe(true);
  });
});

describe('dateUtils.isValidDateString', () => {
  it('合法日期返回 true', () => {
    expect(isValidDateString('2026-01-01')).toBe(true);
    expect(isValidDateString('2026-12-31')).toBe(true);
  });

  it('2026-02-30 这种不存在的日期返回 false', () => {
    expect(isValidDateString('2026-02-30')).toBe(false);
  });

  it('2024-02-29（闰年）返回 true，2023-02-29（平年）返回 false', () => {
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2023-02-29')).toBe(false);
  });

  it('空串 / null / undefined 一律返回 false', () => {
    expect(isValidDateString('')).toBe(false);
    expect(isValidDateString(null)).toBe(false);
    expect(isValidDateString(undefined)).toBe(false);
  });

  it('非字符串类型返回 false', () => {
    expect(isValidDateString(20260101)).toBe(false);
    expect(isValidDateString(new Date())).toBe(false);
    expect(isValidDateString({ y: 2026 })).toBe(false);
  });

  it('形态不符（缺零填充 / 月份越界 / 带空格）返回 false', () => {
    expect(isValidDateString('2026-1-01')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-00-10')).toBe(false);
    expect(isValidDateString(' 2026-01-01')).toBe(false);
    expect(isValidDateString('2026-01-01 ')).toBe(false);
  });
});

describe('dateUtils.toDateString', () => {
  it('已是 YYYY-MM-DD 时原样返回', () => {
    expect(toDateString('2026-08-05')).toBe('2026-08-05');
  });

  it('Date 对象按本地日历日转换', () => {
    expect(toDateString(new Date(2026, 0, 15))).toBe('2026-01-15');
  });

  it('空串返回空串', () => {
    expect(toDateString('')).toBe('');
  });

  it('不可解析的输入返回空串', () => {
    expect(toDateString('这不是日期')).toBe('');
  });
});

describe('dateUtils.addMonths', () => {
  it('正常加月', () => {
    expect(addMonths('2026-01-15', 1)).toBe('2026-02-15');
    expect(addMonths('2026-01-15', 12)).toBe('2027-01-15');
  });

  it('减月（负数）', () => {
    expect(addMonths('2026-03-15', -1)).toBe('2026-02-15');
  });

  it('月末溢出交由 dayjs 收敛到当月最后一天', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('闰年 2 月的月末溢出', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
  });

  it('months 为小数时先 Math.trunc', () => {
    expect(addMonths('2026-01-15', 1.9)).toBe('2026-02-15');
    expect(addMonths('2026-01-15', -1.9)).toBe('2025-12-15');
  });

  it('months 为 0 时原样返回', () => {
    expect(addMonths('2026-01-15', 0)).toBe('2026-01-15');
  });

  it('非法日期原样返回（不抛异常）', () => {
    expect(addMonths('2026-02-30', 1)).toBe('2026-02-30');
    expect(addMonths('', 1)).toBe('');
  });

  it('months 非有限数时原样返回日期', () => {
    expect(addMonths('2026-01-15', Number.NaN)).toBe('2026-01-15');
    expect(addMonths('2026-01-15', Number.POSITIVE_INFINITY)).toBe('2026-01-15');
  });
});

describe('dateUtils.calcExpiryDate（到期日 = 生效日 + 期限月 − 1 天）', () => {
  it('【必过】calcExpiryDate("2026-01-01", 12) === "2026-12-31"', () => {
    expect(calcExpiryDate('2026-01-01', 12)).toBe('2026-12-31');
  });

  it('【必过】calcExpiryDate("2026-03-15", 6) === "2026-09-14"', () => {
    expect(calcExpiryDate('2026-03-15', 6)).toBe('2026-09-14');
  });

  it('【必过】月末溢出：calcExpiryDate("2026-01-31", 1) === "2026-02-27"', () => {
    expect(calcExpiryDate('2026-01-31', 1)).toBe('2026-02-27');
  });

  it('期限 1 个月的常规情形', () => {
    expect(calcExpiryDate('2026-01-01', 1)).toBe('2026-01-31');
    expect(calcExpiryDate('2026-02-01', 1)).toBe('2026-02-28');
  });

  it('闰年：2024-02-01 + 1 月 − 1 天 = 2024-02-29', () => {
    expect(calcExpiryDate('2024-02-01', 1)).toBe('2024-02-29');
  });

  it('闰年起始日 2024-02-29 + 12 月 − 1 天（次年 2 月被收敛到 28 日）', () => {
    expect(calcExpiryDate('2024-02-29', 12)).toBe('2025-02-27');
  });

  it('跨年：2026-08-05 + 12 月 − 1 天 = 2027-08-04', () => {
    expect(calcExpiryDate(TODAY, 12)).toBe('2027-08-04');
  });

  it('生效日非法时返回空串', () => {
    expect(calcExpiryDate('2026-02-30', 12)).toBe('');
    expect(calcExpiryDate('', 12)).toBe('');
    expect(calcExpiryDate('2026-1-1', 12)).toBe('');
  });

  it('termMonths <= 0 时返回空串', () => {
    expect(calcExpiryDate('2026-01-01', 0)).toBe('');
    expect(calcExpiryDate('2026-01-01', -1)).toBe('');
    expect(calcExpiryDate('2026-01-01', -12)).toBe('');
  });

  it('termMonths 为非有限数时返回空串', () => {
    expect(calcExpiryDate('2026-01-01', Number.NaN)).toBe('');
    expect(calcExpiryDate('2026-01-01', Number.POSITIVE_INFINITY)).toBe('');
  });

  it('termMonths 为小数：截断后 <= 0 返回空串，>= 1 按 Math.trunc 计算（见 DESIGN §4.1 addMonths 口径）', () => {
    expect(calcExpiryDate('2026-01-01', 0.5)).toBe('');
    expect(calcExpiryDate('2026-01-01', 0.99)).toBe('');
    expect(calcExpiryDate('2026-01-01', 1.5)).toBe('2026-01-31');
  });
});

describe('dateUtils.daysUntil', () => {
  it('目标日在未来时返回正数', () => {
    expect(daysUntil('2026-08-12', TODAY)).toBe(7);
    expect(daysUntil('2026-08-06', TODAY)).toBe(1);
  });

  it('目标日就是今天时返回 0（当天到期）', () => {
    expect(daysUntil(TODAY, TODAY)).toBe(0);
  });

  it('目标日已过时返回负数', () => {
    expect(daysUntil('2026-08-01', TODAY)).toBe(-4);
    expect(daysUntil('2026-07-01', TODAY)).toBe(-35);
  });

  it('跨年计算正确', () => {
    expect(daysUntil('2027-08-05', TODAY)).toBe(365);
  });

  it('闰年跨闰日：2024-02-28 → 2024-03-01 相差 2 天', () => {
    expect(daysUntil('2024-03-01', '2024-02-28')).toBe(2);
  });

  it('平年跨 2 月末：2023-02-28 → 2023-03-01 相差 1 天', () => {
    expect(daysUntil('2023-03-01', '2023-02-28')).toBe(1);
  });

  it('闰年整年 2024-01-01 → 2025-01-01 为 366 天', () => {
    expect(daysUntil('2025-01-01', '2024-01-01')).toBe(366);
  });

  it('target 非法返回 NaN', () => {
    expect(daysUntil('2026-02-30', TODAY)).toBeNaN();
    expect(daysUntil('', TODAY)).toBeNaN();
  });

  it('today 非法返回 NaN', () => {
    expect(daysUntil(TODAY, '不是日期')).toBeNaN();
    expect(daysUntil(TODAY, '')).toBeNaN();
  });
});

describe('dateUtils.compareDateStr', () => {
  it('前者更早返回 -1，更晚返回 1，相等返回 0', () => {
    expect(compareDateStr('2026-01-01', '2026-02-01')).toBe(-1);
    expect(compareDateStr('2026-02-01', '2026-01-01')).toBe(1);
    expect(compareDateStr('2026-01-01', '2026-01-01')).toBe(0);
  });

  it('空串排最后', () => {
    expect(compareDateStr('', '2026-01-01')).toBe(1);
    expect(compareDateStr('2026-01-01', '')).toBe(-1);
    expect(compareDateStr('', '')).toBe(0);
  });

  it('可直接用于 Array.sort 得到时间升序', () => {
    const list = ['2026-12-31', '', '2026-01-01', '2026-06-15'];
    expect([...list].sort(compareDateStr)).toEqual([
      '2026-01-01',
      '2026-06-15',
      '2026-12-31',
      '',
    ]);
  });
});

describe('dateUtils.nowIso', () => {
  it('返回 ISO 8601 字符串', () => {
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('dateUtils.yearOf', () => {
  it('取合法日期的年份', () => {
    expect(yearOf('2026-08-05')).toBe(2026);
    expect(yearOf('1999-12-31')).toBe(1999);
  });

  it('非法输入回退到当前年份', () => {
    const currentYear = new Date().getFullYear();
    expect(yearOf('2026-02-30')).toBe(currentYear);
    expect(yearOf('')).toBe(currentYear);
  });
});
