/**
 * src/domain/csv.ts 单元测试
 * 契约来源：DESIGN.md §4.6
 * 重点：Excel 公式注入防护 + 转义正确性 + 表头与数据列数一致。
 */
import { describe, expect, it } from 'vitest';
import {
  businessesToCsv,
  escapeCsvCell,
  frameworksToCsv,
  renewalTasksToCsv,
  toCsv,
} from '@/domain/csv';
import { D_RED, NOW, TODAY, makeBusiness, makeFramework, makeTask } from './factories';

/** 按 \r\n 拆行 */
function lines(csv: string): string[] {
  return csv.split('\r\n');
}

/** 统计一行里未被引号包裹的逗号数量 + 1，即列数 */
function columnCount(line: string): number {
  let count = 1;
  let inQuote = false;
  for (const ch of line) {
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ',' && !inQuote) count += 1;
  }
  return count;
}

describe('csv.escapeCsvCell 基础转义', () => {
  it('null / undefined 转为空串', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('空串保持空串', () => {
    expect(escapeCsvCell('')).toBe('');
  });

  it('普通文本原样返回', () => {
    expect(escapeCsvCell('平安财险')).toBe('平安财险');
    expect(escapeCsvCell('FW-2026-001')).toBe('FW-2026-001');
  });

  it('数字转字符串', () => {
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(1234.56)).toBe('1234.56');
  });

  it('布尔值转「是 / 否」', () => {
    expect(escapeCsvCell(true)).toBe('是');
    expect(escapeCsvCell(false)).toBe('否');
  });

  it('数组用「、」连接', () => {
    expect(escapeCsvCell(['车险', '寿险'])).toBe('车险、寿险');
    expect(escapeCsvCell([])).toBe('');
  });

  it('含逗号时整体加双引号', () => {
    expect(escapeCsvCell('甲方,乙方')).toBe('"甲方,乙方"');
  });

  it('含双引号时转义为两个双引号并整体加引号', () => {
    expect(escapeCsvCell('他说"你好"')).toBe('"他说""你好"""');
  });

  it('含换行符时整体加双引号', () => {
    expect(escapeCsvCell('第一行\n第二行')).toBe('"第一行\n第二行"');
    expect(escapeCsvCell('第一行\r\n第二行')).toBe('"第一行\r\n第二行"');
  });

  it('以空格开头时整体加双引号，避免 Excel 吞空格', () => {
    expect(escapeCsvCell(' 前导空格')).toBe('" 前导空格"');
  });

  it('逗号与双引号同时出现时都正确处理', () => {
    expect(escapeCsvCell('a,"b"')).toBe('"a,""b"""');
  });
});

describe('csv.escapeCsvCell CSV 注入防护', () => {
  it('以 = 开头的字符串被前置单引号', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
  });

  it('以 + 开头的字符串被前置单引号（手机号场景）', () => {
    expect(escapeCsvCell('+86138')).toBe("'+86138");
  });

  it('以 - 开头的字符串被前置单引号', () => {
    expect(escapeCsvCell('-1')).toBe("'-1");
  });

  it('以 @ 开头的字符串被前置单引号', () => {
    expect(escapeCsvCell('@SUM')).toBe("'@SUM");
  });

  it('负数同样被前置单引号（剩余天数为负的场景）', () => {
    expect(escapeCsvCell(-5)).toBe("'-5");
  });

  it('注入前缀 + 逗号时先加单引号再整体加双引号', () => {
    expect(escapeCsvCell('=SUM(A1,A2)')).toBe('"\'=SUM(A1,A2)"');
  });

  it('中间出现 = + - @ 不触发防护', () => {
    expect(escapeCsvCell('A=1')).toBe('A=1');
    expect(escapeCsvCell('2026-08-05')).toBe('2026-08-05');
  });
});

describe('csv.toCsv', () => {
  it('行分隔符是 \\r\\n', () => {
    const csv = toCsv(['a', 'b'], [[1, 2], [3, 4]]);
    expect(csv).toBe('a,b\r\n1,2\r\n3,4');
    expect(csv).toContain('\r\n');
  });

  it('不含 BOM', () => {
    const csv = toCsv(['合同编号'], [['FW-2026-001']]);
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
    expect(csv.startsWith('\uFEFF')).toBe(false);
    expect(csv.startsWith('合同编号')).toBe(true);
  });

  it('无数据行时只输出表头', () => {
    expect(toCsv(['a', 'b'], [])).toBe('a,b');
  });

  it('数据行中的特殊字符被逐格转义', () => {
    const csv = toCsv(['备注'], [['含,逗号']]);
    expect(lines(csv)[1]).toBe('"含,逗号"');
  });

  it('表头本身也走转义', () => {
    const csv = toCsv(['佣金比例(%)', 'a,b'], []);
    expect(csv).toBe('佣金比例(%),"a,b"');
  });
});

describe('csv.frameworksToCsv', () => {
  it('表头字段数与数据列数一致', () => {
    const csv = frameworksToCsv([makeFramework()], TODAY);
    const rows = lines(csv);
    expect(rows).toHaveLength(2);
    expect(columnCount(rows[0])).toBe(16);
    expect(columnCount(rows[1])).toBe(columnCount(rows[0]));
  });

  it('表头顺序与设计契约一致', () => {
    const csv = frameworksToCsv([], TODAY);
    expect(csv).toBe(
      '合同编号,保险公司,签约主体,合同类型,签订日期,生效日期,期限(月),到期日,剩余天数,状态,续签方式,提醒天数,业务范围,对接人,联系方式,备注',
    );
  });

  it('剩余天数按注入的 today 计算', () => {
    const csv = frameworksToCsv([makeFramework({ expiryDate: D_RED })], TODAY);
    expect(lines(csv)[1]).toContain(',5,');
  });

  it('到期日非法时剩余天数输出空串', () => {
    const csv = frameworksToCsv([makeFramework({ expiryDate: '' })], TODAY);
    expect(columnCount(lines(csv)[1])).toBe(16);
  });

  it('业务范围数组被「、」连接', () => {
    const csv = frameworksToCsv([makeFramework({ businessScope: ['车险', '财产险'] })], TODAY);
    expect(lines(csv)[1]).toContain('车险、财产险');
  });

  it('备注里的逗号不会破坏列数', () => {
    const csv = frameworksToCsv([makeFramework({ remark: '含,逗号,的备注' })], TODAY);
    expect(columnCount(lines(csv)[1])).toBe(16);
  });

  it('空列表只输出表头', () => {
    expect(lines(frameworksToCsv([], TODAY))).toHaveLength(1);
  });

  it('多条记录逐行输出', () => {
    const csv = frameworksToCsv(
      [makeFramework({ id: '1', contractNo: 'FW-2026-001' }), makeFramework({ id: '2', contractNo: 'FW-2026-002' })],
      TODAY,
    );
    expect(lines(csv)).toHaveLength(3);
  });
});

describe('csv.businessesToCsv', () => {
  it('表头字段数与数据列数一致', () => {
    const csv = businessesToCsv([makeBusiness()], TODAY);
    const rows = lines(csv);
    expect(columnCount(rows[0])).toBe(20);
    expect(columnCount(rows[1])).toBe(20);
  });

  it('表头顺序与设计契约一致', () => {
    expect(businessesToCsv([], TODAY)).toBe(
      '合同编号,客户名称,项目名称,关联框架合同,承保保险公司,险种,保额,保费,佣金比例(%),佣金金额,保单号,保险起期,保险止期,剩余天数,签订日期,履约状态,回款状态,状态,经办人,备注',
    );
  });

  it('金额字段原样输出数值，不做千分位', () => {
    const csv = businessesToCsv([makeBusiness({ premium: 10000, commissionAmount: 1500 })], TODAY);
    expect(lines(csv)[1]).toContain(',10000,');
    expect(lines(csv)[1]).toContain(',1500,');
  });

  it('客户名含双引号时不破坏列数', () => {
    const csv = businessesToCsv([makeBusiness({ clientName: '甲方"集团"' })], TODAY);
    expect(columnCount(lines(csv)[1])).toBe(20);
  });
});

describe('csv.renewalTasksToCsv', () => {
  it('表头字段数与数据列数一致', () => {
    const csv = renewalTasksToCsv([makeTask()], TODAY);
    const rows = lines(csv);
    expect(columnCount(rows[0])).toBe(10);
    expect(columnCount(rows[1])).toBe(10);
  });

  it('待办状态输出中文标签', () => {
    expect(lines(renewalTasksToCsv([makeTask({ status: 'open' })], TODAY))[1]).toContain('待处理');
    expect(lines(renewalTasksToCsv([makeTask({ status: 'completed' })], TODAY))[1]).toContain('已完成');
    expect(lines(renewalTasksToCsv([makeTask({ status: 'closed' })], TODAY))[1]).toContain('已关闭');
  });

  it('closedAt 为 null 时输出空串，不输出 "null"', () => {
    const csv = renewalTasksToCsv([makeTask({ closedAt: null })], TODAY);
    expect(lines(csv)[1]).not.toContain('null');
  });

  it('closedAt 有值时原样输出', () => {
    const csv = renewalTasksToCsv([makeTask({ status: 'closed', closedAt: NOW })], TODAY);
    expect(lines(csv)[1]).toContain(NOW);
  });

  it('空列表只输出表头', () => {
    expect(lines(renewalTasksToCsv([], TODAY))).toHaveLength(1);
  });
});
