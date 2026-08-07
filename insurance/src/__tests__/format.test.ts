/**
 * src/utils/format.ts 单元测试
 * 契约来源：DESIGN.md §4.9（展示层格式化工具）
 *
 * 重点：千分位、货币符号、百分比、日期/时间、剩余天数文案、截断。
 * 约定：所有「今天」外的测试都不依赖系统时间；formatDateTimeCN 采用无时区后缀的
 * 本地 ISO 串做确定性断言（带 Z 的串只校验格式形状，避免 CI 时区漂移）。
 */
import { describe, expect, it } from 'vitest';
import {
  formatDateCN,
  formatDateTimeCN,
  formatDaysLeft,
  formatMoney,
  formatMoneyPlain,
  formatPercent,
  truncate,
} from '@/utils/format';

describe('format.formatMoney（带货币符号）', () => {
  it('常规金额千分位 + 2 位小数 + ¥', () => {
    expect(formatMoney(1234.56)).toBe('¥1,234.56');
  });

  it('大数千分位分隔', () => {
    expect(formatMoney(1234567.89)).toBe('¥1,234,567.89');
  });

  it('整数补两位小数', () => {
    expect(formatMoney(1000)).toBe('¥1,000.00');
  });

  it('零值', () => {
    expect(formatMoney(0)).toBe('¥0.00');
  });

  it('负数保持负号在前（实现细节：¥-1,234.56）', () => {
    expect(formatMoney(-1234.56)).toBe('¥-1,234.56');
  });

  it('非有限数（NaN / Infinity）统一返回 ¥0.00', () => {
    expect(formatMoney(Number.NaN)).toBe('¥0.00');
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe('¥0.00');
    expect(formatMoney(Number.NEGATIVE_INFINITY)).toBe('¥0.00');
  });
});

describe('format.formatMoneyPlain（无货币符号）', () => {
  it('常规金额千分位', () => {
    expect(formatMoneyPlain(1234.56)).toBe('1,234.56');
  });

  it('大数千分位', () => {
    expect(formatMoneyPlain(1000000)).toBe('1,000,000.00');
  });

  it('非有限数返回 0.00', () => {
    expect(formatMoneyPlain(Number.NaN)).toBe('0.00');
  });

  it('负数返回 -1,234.56', () => {
    expect(formatMoneyPlain(-1234.56)).toBe('-1,234.56');
  });
});

describe('format.formatPercent', () => {
  it('整数百分比去掉多余小数', () => {
    expect(formatPercent(15)).toBe('15%');
  });

  it('保留两位有效数字（12.5% → 12.5%）', () => {
    expect(formatPercent(12.5)).toBe('12.5%');
  });

  it('多于两位的小数四舍五入', () => {
    // 12.345 * 100 = 1234.5 → round → 1235 → /100 = 12.35
    expect(formatPercent(12.345)).toBe('12.35%');
  });

  it('零值', () => {
    expect(formatPercent(0)).toBe('0%');
  });

  it('100%', () => {
    expect(formatPercent(100)).toBe('100%');
  });

  it('非有限数返回 0%', () => {
    expect(formatPercent(Number.NaN)).toBe('0%');
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe('0%');
  });
});

describe('format.formatDateCN', () => {
  it('合法日期原样返回', () => {
    expect(formatDateCN('2026-08-05')).toBe('2026-08-05');
  });

  it('空串返回占位符 —', () => {
    expect(formatDateCN('')).toBe('—');
  });

  it('非字符串返回占位符 —', () => {
    expect(formatDateCN(undefined as unknown as string)).toBe('—');
    expect(formatDateCN(null as unknown as string)).toBe('—');
    expect(formatDateCN(123 as unknown as string)).toBe('—');
  });
});

describe('format.formatDateTimeCN', () => {
  it('无时区后缀的本地 ISO 串确定性转换为 YYYY-MM-DD HH:mm', () => {
    expect(formatDateTimeCN('2026-08-05T03:00:00')).toBe('2026-08-05 03:00');
  });

  it('带 Z 的 ISO 串返回 16 位标准格式（形状校验，规避时区漂移）', () => {
    const out = formatDateTimeCN('2026-08-05T03:00:00.000Z');
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('空串返回占位符 —', () => {
    expect(formatDateTimeCN('')).toBe('—');
  });

  it('非法日期字符串返回占位符 —', () => {
    expect(formatDateTimeCN('not-a-date')).toBe('—');
  });

  it('非字符串返回占位符 —', () => {
    expect(formatDateTimeCN(123 as unknown as string)).toBe('—');
  });
});

describe('format.formatDaysLeft（剩余天数文案）', () => {
  it('正数 → 剩 N 天', () => {
    expect(formatDaysLeft(12)).toBe('剩 12 天');
  });

  it('零 → 今天到期', () => {
    expect(formatDaysLeft(0)).toBe('今天到期');
  });

  it('负数 → 已逾期 N 天', () => {
    expect(formatDaysLeft(-5)).toBe('已逾期 5 天');
  });

  it('非有限数 → 占位符 —', () => {
    expect(formatDaysLeft(Number.NaN)).toBe('—');
    expect(formatDaysLeft(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('format.truncate', () => {
  it('短于 max 原样返回', () => {
    expect(truncate('abcdef', 20)).toBe('abcdef');
  });

  it('恰好等于 max 不截断', () => {
    expect(truncate('abcde', 5)).toBe('abcde');
  });

  it('超过 max 截断并附加省略号', () => {
    expect(truncate('abcdefghij', 5)).toBe('abcde…');
  });

  it('使用默认 max=20 时超长截断', () => {
    const long = 'x'.repeat(25);
    const out = truncate(long);
    expect(out).toHaveLength(21);
    expect(out.endsWith('…')).toBe(true);
  });

  it('max<=0 返回空串', () => {
    expect(truncate('abc', 0)).toBe('');
    expect(truncate('abc', -3)).toBe('');
  });

  it('非字符串返回空串', () => {
    expect(truncate(123 as unknown as string, 10)).toBe('');
    expect(truncate(undefined as unknown as string, 10)).toBe('');
  });
});
