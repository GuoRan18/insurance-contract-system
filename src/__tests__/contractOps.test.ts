/**
 * src/domain/contractOps.ts 单元测试
 * 契约来源：DESIGN.md §4.3
 */
import { describe, expect, it } from 'vitest';
import {
  calcCommission,
  canDeleteFramework,
  createBusinessContract,
  createFrameworkContract,
  describeChanges,
  emptyBusinessForm,
  emptyFrameworkForm,
  makeLog,
  nextContractNo,
  toBusinessForm,
  toFrameworkForm,
  updateBusinessContract,
  updateFrameworkContract,
  validateBusiness,
  validateFramework,
} from '@/domain/contractOps';
import { BUSINESS_FIELD_LABELS, FRAMEWORK_FIELD_LABELS } from '@/types/contract';
import {
  D_FAR,
  D_PAST,
  D_YELLOW,
  NOW,
  TODAY,
  makeBusiness,
  makeBusinessForm,
  makeFramework,
  makeFrameworkForm,
  makeSettings,
} from './factories';

/** 从 ValidationResult 中取指定字段的错误信息，便于断言 */
function errorOf(result: { errors: { field: string; message: string }[] }, field: string): string | undefined {
  return result.errors.find((e) => e.field === field)?.message;
}

describe('contractOps.makeLog', () => {
  it('构造出完整的日志条目', () => {
    const log = makeLog('新建', '张三', '创建框架合同 FW-2026-001', NOW);
    expect(log.action).toBe('新建');
    expect(log.operator).toBe('张三');
    expect(log.detail).toBe('创建框架合同 FW-2026-001');
    expect(log.timestamp).toBe(NOW);
    expect(log.id).toBeTruthy();
  });

  it('operator 为空串或纯空格时回退到默认操作人', () => {
    expect(makeLog('编辑', '', 'x', NOW).operator).toBe('管理员');
    expect(makeLog('编辑', '   ', 'x', NOW).operator).toBe('管理员');
  });

  it('每次生成的 id 不重复', () => {
    const ids = new Set(Array.from({ length: 50 }, () => makeLog('编辑', '张三', 'x', NOW).id));
    expect(ids.size).toBe(50);
  });
});

describe('contractOps.nextContractNo', () => {
  it('【必过】框架合同跨年度编号互不干扰', () => {
    expect(
      nextContractNo('framework', ['FW-2026-001', 'FW-2026-003', 'FW-2025-009'], 2026),
    ).toBe('FW-2026-004');
  });

  it('【必过】业务合同空列表从 0001 开始', () => {
    expect(nextContractNo('business', [], 2026)).toBe('BZ-2026-0001');
  });

  it('框架合同空列表从 001 开始', () => {
    expect(nextContractNo('framework', [], 2026)).toBe('FW-2026-001');
  });

  it('取的是最大序号 +1，与数组顺序无关', () => {
    expect(nextContractNo('business', ['BZ-2026-0012', 'BZ-2026-0003'], 2026)).toBe('BZ-2026-0013');
  });

  it('序号超过位数上限时自然增长，不截断', () => {
    expect(nextContractNo('framework', ['FW-2026-999'], 2026)).toBe('FW-2026-1000');
  });

  it('前缀不匹配的编号被忽略', () => {
    expect(nextContractNo('framework', ['BZ-2026-0007'], 2026)).toBe('FW-2026-001');
    expect(nextContractNo('business', ['FW-2026-007'], 2026)).toBe('BZ-2026-0001');
  });

  it('编号首尾空格会被 trim 后再匹配', () => {
    expect(nextContractNo('framework', ['  FW-2026-005  '], 2026)).toBe('FW-2026-006');
  });

  it('数组中的非字符串元素被安全跳过', () => {
    expect(
      nextContractNo('framework', ['FW-2026-002', null as unknown as string, 123 as unknown as string], 2026),
    ).toBe('FW-2026-003');
  });

  it('格式不合法的编号（含字母序号）被忽略', () => {
    expect(nextContractNo('framework', ['FW-2026-abc', 'FW-2026-01X'], 2026)).toBe('FW-2026-001');
  });

  it('切换年份后重新从 001 开始', () => {
    expect(nextContractNo('framework', ['FW-2026-088'], 2027)).toBe('FW-2027-001');
  });
});

describe('contractOps.calcCommission', () => {
  it('【必过】calcCommission(10000, 15) === 1500', () => {
    expect(calcCommission(10000, 15)).toBe(1500);
  });

  it('【必过】calcCommission(1234.56, 12.5) === 154.32', () => {
    expect(calcCommission(1234.56, 12.5)).toBe(154.32);
  });

  it('比例或保费为 0 时结果为 0', () => {
    expect(calcCommission(0, 15)).toBe(0);
    expect(calcCommission(10000, 0)).toBe(0);
  });

  it('负数原样计算（允许冲销）', () => {
    expect(calcCommission(-10000, 15)).toBe(-1500);
  });

  it('任一参数非有限数返回 0', () => {
    expect(calcCommission(Number.NaN, 15)).toBe(0);
    expect(calcCommission(10000, Number.NaN)).toBe(0);
    expect(calcCommission(Number.POSITIVE_INFINITY, 15)).toBe(0);
  });

  it('结果保留 2 位小数，不产生浮点毛刺', () => {
    expect(calcCommission(333.33, 3)).toBe(10);
    expect(calcCommission(999.99, 1)).toBe(10);
  });
});

describe('contractOps.describeChanges', () => {
  it('【必过】describeChanges({premium:100},{premium:200},{premium:"保费"}) === "保费: 100 → 200"', () => {
    expect(describeChanges({ premium: 100 }, { premium: 200 }, { premium: '保费' })).toBe(
      '保费: 100 → 200',
    );
  });

  it('无任何变化时返回空串', () => {
    expect(describeChanges({ premium: 100 }, { premium: 100 }, { premium: '保费' })).toBe('');
  });

  it('数组字段先用「、」连接再比较', () => {
    const detail = describeChanges(
      { businessScope: ['车险', '寿险'] },
      { businessScope: ['车险'] },
      { businessScope: '业务范围' },
    );
    expect(detail).toBe('业务范围: 车险、寿险 → 车险');
  });

  it('数组内容相同（顺序一致）时视为无变化', () => {
    expect(
      describeChanges(
        { businessScope: ['车险', '寿险'] },
        { businessScope: ['车险', '寿险'] },
        { businessScope: '业务范围' },
      ),
    ).toBe('');
  });

  it('空值显示 (空)', () => {
    expect(describeChanges({ remark: '' }, { remark: '补充条款' }, { remark: '备注' })).toBe(
      '备注: (空) → 补充条款',
    );
    expect(describeChanges({ remark: '补充条款' }, { remark: '' }, { remark: '备注' })).toBe(
      '备注: 补充条款 → (空)',
    );
  });

  it('null / undefined 也归一化为 (空)', () => {
    expect(describeChanges({ remark: null }, { remark: 'x' }, { remark: '备注' })).toBe(
      '备注: (空) → x',
    );
    expect(describeChanges({}, { remark: 'x' }, { remark: '备注' })).toBe('备注: (空) → x');
  });

  it('布尔值展示为 是/否', () => {
    expect(
      describeChanges(
        { expiryDateOverridden: false },
        { expiryDateOverridden: true },
        { expiryDateOverridden: '手工到期日' },
      ),
    ).toBe('手工到期日: 否 → 是');
  });

  it('多项变化用中文分号「；」连接', () => {
    const detail = describeChanges(
      { premium: 100, remark: 'a' },
      { premium: 200, remark: 'b' },
      { premium: '保费', remark: '备注' },
    );
    expect(detail).toBe('保费: 100 → 200；备注: a → b');
  });

  it('labels 之外的键不参与比较', () => {
    expect(
      describeChanges({ premium: 100, secret: 1 }, { premium: 100, secret: 2 }, { premium: '保费' }),
    ).toBe('');
  });
});

describe('contractOps.emptyFrameworkForm / emptyBusinessForm', () => {
  it('框架表单默认值符合约定', () => {
    const form = emptyFrameworkForm(makeSettings(), [], TODAY);
    expect(form.contractNo).toBe('FW-2026-001');
    expect(form.signingEntity).toBe('XX保险经纪有限公司');
    expect(form.termMonths).toBe(12);
    expect(form.signDate).toBe(TODAY);
    expect(form.effectiveDate).toBe(TODAY);
    expect(form.expiryDate).toBe('2027-08-04');
    expect(form.expiryDateOverridden).toBe(false);
    expect(form.remindDays).toBe(60);
    expect(form.businessScope).toEqual([]);
  });

  it('框架表单编号会避开已有编号', () => {
    const form = emptyFrameworkForm(makeSettings(), ['FW-2026-001', 'FW-2026-002'], TODAY);
    expect(form.contractNo).toBe('FW-2026-003');
  });

  it('业务表单默认值符合约定', () => {
    const form = emptyBusinessForm(makeSettings(), [], TODAY);
    expect(form.contractNo).toBe('BZ-2026-0001');
    expect(form.sumInsured).toBe(0);
    expect(form.premium).toBe(0);
    expect(form.commissionRate).toBe(15);
    expect(form.commissionAmount).toBe(0);
    expect(form.commissionOverridden).toBe(false);
    expect(form.frameworkContractNo).toBe('');
    expect(form.handler).toBe('管理员');
  });

  it('业务表单可预填关联框架合同编号', () => {
    const form = emptyBusinessForm(makeSettings(), [], TODAY, 'FW-2026-009');
    expect(form.frameworkContractNo).toBe('FW-2026-009');
  });
});

describe('contractOps.toFrameworkForm / toBusinessForm', () => {
  it('框架实体转表单时 businessScope 做拷贝，改表单不影响实体', () => {
    const c = makeFramework({ businessScope: ['车险', '寿险'] });
    const form = toFrameworkForm(c);
    expect(form.businessScope).toEqual(['车险', '寿险']);
    expect(form.businessScope).not.toBe(c.businessScope);
    form.businessScope.push('意外险');
    expect(c.businessScope).toEqual(['车险', '寿险']);
  });

  it('框架实体转表单不携带自动维护字段', () => {
    const form = toFrameworkForm(makeFramework());
    expect(form).not.toHaveProperty('id');
    expect(form).not.toHaveProperty('logs');
    expect(form).not.toHaveProperty('status');
    expect(form).not.toHaveProperty('renewalHistory');
  });

  it('业务实体转表单不携带自动维护字段', () => {
    const form = toBusinessForm(makeBusiness());
    expect(form).not.toHaveProperty('id');
    expect(form).not.toHaveProperty('logs');
    expect(form).not.toHaveProperty('status');
    expect(form.contractNo).toBe('BZ-2026-0001');
  });
});

describe('contractOps.createFrameworkContract', () => {
  it('expiryDateOverridden = false 时强制重算到期日', () => {
    const form = makeFrameworkForm({
      effectiveDate: '2026-01-01',
      termMonths: 12,
      expiryDate: '2030-01-01', // 用户填的脏值，应被覆盖
      expiryDateOverridden: false,
    });
    const c = createFrameworkContract(form, '张三', TODAY, NOW);
    expect(c.expiryDate).toBe('2026-12-31');
  });

  it('expiryDateOverridden = true 时保留用户填写的到期日', () => {
    const form = makeFrameworkForm({
      effectiveDate: '2026-01-01',
      termMonths: 12,
      expiryDate: '2027-06-30',
      expiryDateOverridden: true,
    });
    const c = createFrameworkContract(form, '张三', TODAY, NOW);
    expect(c.expiryDate).toBe('2027-06-30');
  });

  it('生效日非法导致无法重算时，保留表单原到期日', () => {
    const form = makeFrameworkForm({
      effectiveDate: '',
      termMonths: 12,
      expiryDate: '2026-12-31',
      expiryDateOverridden: false,
    });
    const c = createFrameworkContract(form, '张三', TODAY, NOW);
    expect(c.expiryDate).toBe('2026-12-31');
  });

  it('补齐 id / createdAt / updatedAt / renewalHistory 并写一条「新建」日志', () => {
    const c = createFrameworkContract(makeFrameworkForm(), '张三', TODAY, NOW);
    expect(c.id).toBeTruthy();
    expect(c.createdAt).toBe(NOW);
    expect(c.updatedAt).toBe(NOW);
    expect(c.renewalHistory).toEqual([]);
    expect(c.logs).toHaveLength(1);
    expect(c.logs[0].action).toBe('新建');
    expect(c.logs[0].detail).toBe('创建框架合同 FW-2026-001');
  });

  it('status 由 deriveFrameworkStatus 以「生效中」为基准推导', () => {
    const soon = createFrameworkContract(
      makeFrameworkForm({ effectiveDate: '2026-01-01', termMonths: 9, expiryDateOverridden: false }),
      '张三',
      TODAY,
      NOW,
    );
    // 2026-01-01 + 9 月 − 1 天 = 2026-09-30，距 2026-08-05 共 56 天 <= 60
    expect(soon.expiryDate).toBe('2026-09-30');
    expect(soon.status).toBe('即将到期');
  });

  it('businessScope 与表单解耦（不共享引用）', () => {
    const form = makeFrameworkForm({ businessScope: ['车险'] });
    const c = createFrameworkContract(form, '张三', TODAY, NOW);
    expect(c.businessScope).not.toBe(form.businessScope);
  });
});

describe('contractOps.updateFrameworkContract', () => {
  it('无字段变化时直接返回原对象（引用相等）且不追加日志', () => {
    const prev = makeFramework({ logs: [] });
    const form = toFrameworkForm(prev);
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next).toBe(prev);
    expect(next.logs).toHaveLength(0);
  });

  it('有字段变化时返回新对象并追加一条「编辑」日志', () => {
    const prev = makeFramework({ insurerName: '平安财险', logs: [] });
    const form = toFrameworkForm(prev);
    form.insurerName = '人保财险';
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next).not.toBe(prev);
    expect(next.insurerName).toBe('人保财险');
    expect(next.logs).toHaveLength(1);
    expect(next.logs[0].action).toBe('编辑');
    expect(next.logs[0].detail).toContain('保险公司名称: 平安财险 → 人保财险');
    expect(next.updatedAt).toBe(NOW);
  });

  it('不修改原对象', () => {
    const prev = makeFramework({ insurerName: '平安财险', logs: [] });
    const form = toFrameworkForm(prev);
    form.insurerName = '人保财险';
    updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(prev.insurerName).toBe('平安财险');
    expect(prev.logs).toHaveLength(0);
  });

  it('expiryDateOverridden = false 时改期限会连带重算到期日', () => {
    const prev = makeFramework();
    const form = toFrameworkForm(prev);
    form.termMonths = 24;
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next.expiryDate).toBe('2027-12-31');
    expect(next.logs[0].detail).toContain('到期日: 2026-12-31 → 2027-12-31');
  });

  it('id / createdAt / renewalHistory 在更新后保持不变', () => {
    const prev = makeFramework({ id: 'keep-me', createdAt: '2020-01-01T00:00:00.000Z' });
    const form = toFrameworkForm(prev);
    form.remark = '新增备注';
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next.id).toBe('keep-me');
    expect(next.createdAt).toBe('2020-01-01T00:00:00.000Z');
    expect(next.renewalHistory).toEqual(prev.renewalHistory);
  });

  it('更新后会重新推导状态', () => {
    const prev = makeFramework({ status: '生效中' });
    const form = toFrameworkForm(prev);
    form.termMonths = 7; // 2026-01-01 + 7 月 − 1 天 = 2026-07-31，已过期
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next.expiryDate).toBe('2026-07-31');
    expect(next.status).toBe('已到期');
  });
});

describe('contractOps.createBusinessContract', () => {
  it('commissionOverridden = false 时佣金被强制重算', () => {
    const form = makeBusinessForm({
      premium: 20000,
      commissionRate: 10,
      commissionAmount: 99999, // 脏值
      commissionOverridden: false,
    });
    const c = createBusinessContract(form, '李四', TODAY, NOW);
    expect(c.commissionAmount).toBe(2000);
  });

  it('commissionOverridden = true 时保留用户填写的佣金', () => {
    const form = makeBusinessForm({
      premium: 20000,
      commissionRate: 10,
      commissionAmount: 3333.33,
      commissionOverridden: true,
    });
    const c = createBusinessContract(form, '李四', TODAY, NOW);
    expect(c.commissionAmount).toBe(3333.33);
  });

  it('补齐 id / 时间戳并写一条「新建」日志', () => {
    const c = createBusinessContract(makeBusinessForm(), '李四', TODAY, NOW);
    expect(c.id).toBeTruthy();
    expect(c.createdAt).toBe(NOW);
    expect(c.logs).toHaveLength(1);
    expect(c.logs[0].action).toBe('新建');
    expect(c.logs[0].detail).toBe('创建业务合同 BZ-2026-0001');
  });

  it('status 按 insuranceEnd 推导', () => {
    const c = createBusinessContract(
      makeBusinessForm({ insuranceEnd: D_PAST }),
      '李四',
      TODAY,
      NOW,
    );
    expect(c.status).toBe('已到期');
  });
});

describe('contractOps.updateBusinessContract', () => {
  it('无字段变化时直接返回原对象（引用相等）', () => {
    const prev = makeBusiness({ logs: [] });
    const next = updateBusinessContract(prev, toBusinessForm(prev), '李四', TODAY, NOW);
    expect(next).toBe(prev);
  });

  it('改保费时连带重算佣金并写入差异日志', () => {
    const prev = makeBusiness({ premium: 10000, commissionRate: 15, commissionAmount: 1500 });
    const form = toBusinessForm(prev);
    form.premium = 20000;
    const next = updateBusinessContract(prev, form, '李四', TODAY, NOW);

    expect(next.commissionAmount).toBe(3000);
    expect(next.logs[0].detail).toContain('保费: 10000 → 20000');
    expect(next.logs[0].detail).toContain('佣金金额: 1500 → 3000');
  });

  it('不修改原对象', () => {
    const prev = makeBusiness({ premium: 10000, logs: [] });
    const form = toBusinessForm(prev);
    form.premium = 20000;
    updateBusinessContract(prev, form, '李四', TODAY, NOW);

    expect(prev.premium).toBe(10000);
    expect(prev.logs).toHaveLength(0);
  });
});

describe('contractOps.validateFramework', () => {
  it('完整合法的表单通过校验', () => {
    const result = validateFramework(makeFrameworkForm(), []);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('合同编号为空时报错', () => {
    const result = validateFramework(makeFrameworkForm({ contractNo: '   ' }), []);
    expect(result.ok).toBe(false);
    expect(errorOf(result, 'contractNo')).toBe('请填写合同编号');
  });

  it('合同编号重复时报错', () => {
    const result = validateFramework(makeFrameworkForm({ contractNo: 'FW-2026-001' }), [
      'FW-2026-001',
    ]);
    expect(result.ok).toBe(false);
    expect(errorOf(result, 'contractNo')).toBe('合同编号已存在，请更换');
  });

  it('保险公司名称必填', () => {
    const result = validateFramework(makeFrameworkForm({ insurerName: '' }), []);
    expect(errorOf(result, 'insurerName')).toBe('请填写保险公司名称');
  });

  it('签约主体必填', () => {
    const result = validateFramework(makeFrameworkForm({ signingEntity: '  ' }), []);
    expect(errorOf(result, 'signingEntity')).toBe('请填写签约主体');
  });

  it('到期日不晚于生效日期时报错', () => {
    const result = validateFramework(
      makeFrameworkForm({ effectiveDate: '2026-01-01', expiryDate: '2026-01-01' }),
      [],
    );
    expect(errorOf(result, 'expiryDate')).toBe('到期日必须晚于生效日期');
  });

  it('到期日早于生效日期时报错', () => {
    const result = validateFramework(
      makeFrameworkForm({ effectiveDate: '2026-06-01', expiryDate: '2026-01-01' }),
      [],
    );
    expect(errorOf(result, 'expiryDate')).toBe('到期日必须晚于生效日期');
  });

  it('到期日非法时报错', () => {
    const result = validateFramework(makeFrameworkForm({ expiryDate: '2026-02-30' }), []);
    expect(errorOf(result, 'expiryDate')).toBe('请填写合法的到期日');
  });

  it('termMonths < 1 时报错', () => {
    expect(errorOf(validateFramework(makeFrameworkForm({ termMonths: 0 }), []), 'termMonths')).toBe(
      '合同期限必须是不小于 1 的整数月',
    );
    expect(errorOf(validateFramework(makeFrameworkForm({ termMonths: -3 }), []), 'termMonths')).toBe(
      '合同期限必须是不小于 1 的整数月',
    );
  });

  it('termMonths 为小数时报错', () => {
    expect(errorOf(validateFramework(makeFrameworkForm({ termMonths: 1.5 }), []), 'termMonths')).toBe(
      '合同期限必须是不小于 1 的整数月',
    );
  });

  it('remindDays 越界时报错，边界 0 / 365 合法', () => {
    expect(errorOf(validateFramework(makeFrameworkForm({ remindDays: -1 }), []), 'remindDays')).toBe(
      '提前提醒天数需为 0~365 的整数',
    );
    expect(errorOf(validateFramework(makeFrameworkForm({ remindDays: 366 }), []), 'remindDays')).toBe(
      '提前提醒天数需为 0~365 的整数',
    );
    expect(validateFramework(makeFrameworkForm({ remindDays: 0 }), []).ok).toBe(true);
    expect(validateFramework(makeFrameworkForm({ remindDays: 365 }), []).ok).toBe(true);
  });

  it('remindDays 为小数时报错', () => {
    expect(errorOf(validateFramework(makeFrameworkForm({ remindDays: 30.5 }), []), 'remindDays')).toBe(
      '提前提醒天数需为 0~365 的整数',
    );
  });

  it('签订日期 / 生效日期非法时分别报错', () => {
    const result = validateFramework(
      makeFrameworkForm({ signDate: '', effectiveDate: '2026-13-01' }),
      [],
    );
    expect(errorOf(result, 'signDate')).toBe('请填写合法的签订日期');
    expect(errorOf(result, 'effectiveDate')).toBe('请填写合法的生效日期');
  });

  it('多个错误会一次性全部返回', () => {
    const result = validateFramework(
      makeFrameworkForm({ contractNo: '', insurerName: '', termMonths: 0 }),
      [],
    );
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });
});

describe('contractOps.validateBusiness', () => {
  const FRAMEWORK_NOS = ['FW-2026-001', 'FW-2026-002'];

  it('完整合法的表单通过校验', () => {
    const result = validateBusiness(makeBusinessForm(), [], FRAMEWORK_NOS);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('关联的框架合同不存在时报错', () => {
    const result = validateBusiness(
      makeBusinessForm({ frameworkContractNo: 'FW-9999-999' }),
      [],
      FRAMEWORK_NOS,
    );
    expect(result.ok).toBe(false);
    expect(errorOf(result, 'frameworkContractNo')).toBe('关联的框架合同不存在');
  });

  it('未选择关联框架合同时报错', () => {
    const result = validateBusiness(
      makeBusinessForm({ frameworkContractNo: '' }),
      [],
      FRAMEWORK_NOS,
    );
    expect(errorOf(result, 'frameworkContractNo')).toBe('请选择关联的框架合同');
  });

  it('保险止期早于保险起期时报错', () => {
    const result = validateBusiness(
      makeBusinessForm({ insuranceStart: '2026-06-01', insuranceEnd: '2026-01-01' }),
      [],
      FRAMEWORK_NOS,
    );
    expect(errorOf(result, 'insuranceEnd')).toBe('保险止期不能早于保险起期');
  });

  it('保险止期等于保险起期时合法（同日单）', () => {
    const result = validateBusiness(
      makeBusinessForm({ insuranceStart: '2026-06-01', insuranceEnd: '2026-06-01' }),
      [],
      FRAMEWORK_NOS,
    );
    expect(result.ok).toBe(true);
  });

  it('佣金比例越界时报错，边界 0 / 100 合法', () => {
    expect(
      errorOf(validateBusiness(makeBusinessForm({ commissionRate: -1 }), [], FRAMEWORK_NOS), 'commissionRate'),
    ).toBe('佣金比例需在 0~100 之间');
    expect(
      errorOf(validateBusiness(makeBusinessForm({ commissionRate: 101 }), [], FRAMEWORK_NOS), 'commissionRate'),
    ).toBe('佣金比例需在 0~100 之间');
    expect(validateBusiness(makeBusinessForm({ commissionRate: 0 }), [], FRAMEWORK_NOS).ok).toBe(true);
    expect(validateBusiness(makeBusinessForm({ commissionRate: 100 }), [], FRAMEWORK_NOS).ok).toBe(true);
  });

  it('保额 / 保费为负数时报错', () => {
    expect(
      errorOf(validateBusiness(makeBusinessForm({ sumInsured: -1 }), [], FRAMEWORK_NOS), 'sumInsured'),
    ).toBe('保额需为不小于 0 的数值');
    expect(
      errorOf(validateBusiness(makeBusinessForm({ premium: -1 }), [], FRAMEWORK_NOS), 'premium'),
    ).toBe('保费需为不小于 0 的数值');
  });

  it('客户名称 / 项目名称 / 经办人必填', () => {
    const result = validateBusiness(
      makeBusinessForm({ clientName: '', projectName: '  ', handler: '' }),
      [],
      FRAMEWORK_NOS,
    );
    expect(errorOf(result, 'clientName')).toBe('请填写客户名称');
    expect(errorOf(result, 'projectName')).toBe('请填写项目名称');
    expect(errorOf(result, 'handler')).toBe('请填写经办人');
  });

  it('业务合同编号重复时报错', () => {
    const result = validateBusiness(
      makeBusinessForm({ contractNo: 'BZ-2026-0001' }),
      ['BZ-2026-0001'],
      FRAMEWORK_NOS,
    );
    expect(errorOf(result, 'contractNo')).toBe('合同编号已存在，请更换');
  });

  it('承保保险公司必填', () => {
    const result = validateBusiness(makeBusinessForm({ insurer: '' }), [], FRAMEWORK_NOS);
    expect(errorOf(result, 'insurer')).toBe('请填写承保保险公司');
  });
});

describe('contractOps.canDeleteFramework', () => {
  it('名下有业务合同时禁止删除并给出准确数量', () => {
    const framework = makeFramework({ contractNo: 'FW-2026-001' });
    const businesses = [
      makeBusiness({ id: 'b1', frameworkContractNo: 'FW-2026-001' }),
      makeBusiness({ id: 'b2', frameworkContractNo: 'FW-2026-001' }),
      makeBusiness({ id: 'b3', frameworkContractNo: 'FW-2026-002' }),
    ];
    const result = canDeleteFramework(framework, businesses);

    expect(result.allowed).toBe(false);
    expect(result.relatedCount).toBe(2);
    expect(result.reason).toBe('该框架合同下存在 2 份业务合同，请先删除或改挂后再删除');
  });

  it('无关联业务合同时允许删除', () => {
    const framework = makeFramework({ contractNo: 'FW-2026-001' });
    const result = canDeleteFramework(framework, [
      makeBusiness({ frameworkContractNo: 'FW-2026-002' }),
    ]);

    expect(result.allowed).toBe(true);
    expect(result.relatedCount).toBe(0);
    expect(result.reason).toBe('');
  });

  it('业务合同列表为空时允许删除', () => {
    const result = canDeleteFramework(makeFramework(), []);
    expect(result.allowed).toBe(true);
    expect(result.relatedCount).toBe(0);
  });
});

describe('contractOps 字段标签表完整性（差异日志依赖）', () => {
  it('框架字段标签覆盖表单的全部键（含手工覆盖开关）', () => {
    const formKeys = Object.keys(makeFrameworkForm());
    for (const key of formKeys) {
      expect(FRAMEWORK_FIELD_LABELS[key]).toBeTruthy();
    }
  });

  it('业务字段标签覆盖表单的全部键（含手工覆盖开关）', () => {
    const formKeys = Object.keys(makeBusinessForm());
    for (const key of formKeys) {
      expect(BUSINESS_FIELD_LABELS[key]).toBeTruthy();
    }
  });

  it('D_FAR / D_YELLOW 夹具与状态推导口径一致（自检）', () => {
    expect(makeFramework({ expiryDate: D_FAR }).expiryDate).toBe('2026-12-31');
    expect(makeFramework({ expiryDate: D_YELLOW }).expiryDate).toBe('2026-09-24');
  });
});

/**
 * 手工覆盖开关（到期日 / 佣金）已纳入差异日志标签表，
 * 因此「仅切换覆盖开关、其它字段都不改」也应被识别为有效变更并持久化。
 */
describe('contractOps 仅切换覆盖开关也应被识别为有效变更', () => {
  it('框架合同仅把 expiryDateOverridden 置为 true 时，返回新对象并持久化开关 + 追加日志', () => {
    const prev = makeFramework({ expiryDateOverridden: false });
    const form = toFrameworkForm(prev);
    form.expiryDateOverridden = true;
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next).not.toBe(prev);
    expect(next.expiryDateOverridden).toBe(true);
    expect(next.logs.length).toBe(prev.logs.length + 1);
    expect(next.logs[next.logs.length - 1].detail).toContain('手工覆盖到期日: 否 → 是');
  });

  it('业务合同仅把 commissionOverridden 置为 true 时，返回新对象并持久化开关 + 追加日志', () => {
    const prev = makeBusiness({ commissionOverridden: false });
    const form = toBusinessForm(prev);
    form.commissionOverridden = true;
    const next = updateBusinessContract(prev, form, '李四', TODAY, NOW);

    expect(next).not.toBe(prev);
    expect(next.commissionOverridden).toBe(true);
    expect(next.logs.length).toBe(prev.logs.length + 1);
    expect(next.logs[next.logs.length - 1].detail).toContain('手工覆盖佣金: 否 → 是');
  });

  it('同时修改覆盖开关与到期日时，变更可以被正常识别与保存', () => {
    const prev = makeFramework({ expiryDateOverridden: false });
    const form = toFrameworkForm(prev);
    form.expiryDateOverridden = true;
    form.expiryDate = '2027-06-30';
    const next = updateFrameworkContract(prev, form, '张三', TODAY, NOW);

    expect(next).not.toBe(prev);
    expect(next.expiryDateOverridden).toBe(true);
    expect(next.expiryDate).toBe('2027-06-30');
  });
});
