/**
 * src/domain/query.ts 单元测试
 * 契约来源：DESIGN.md §4.5
 */
import { describe, expect, it } from 'vitest';
import {
  buildWarningList,
  calcDashboardStats,
  compareWarning,
  filterBusinesses,
  filterFrameworks,
  findBusinessesByFrameworkNo,
  summarizeBusinesses,
  uniqueClients,
  uniqueInsurers,
} from '@/domain/query';
import type { WarningItem } from '@/types/contract';
import {
  D_FAR,
  D_ORANGE,
  D_PAST,
  D_RED,
  D_YELLOW,
  TODAY,
  makeAppData,
  makeBusiness,
  makeBusinessFilter,
  makeFramework,
  makeFrameworkFilter,
  makeTask,
} from './factories';

/** 构造一个预警项，便于排序用例聚焦 level / daysLeft */
function warning(overrides: Partial<WarningItem> = {}): WarningItem {
  return {
    id: 'framework:x',
    kind: 'framework',
    contractId: 'x',
    contractNo: 'FW-2026-001',
    title: '平安财险',
    targetDate: D_FAR,
    daysLeft: 100,
    level: 'green',
    status: '生效中',
    ...overrides,
  };
}

describe('query.filterFrameworks', () => {
  const list = [
    makeFramework({
      id: '1',
      contractNo: 'FW-2026-001',
      insurerName: '平安财险',
      contactPerson: 'Alice',
      status: '生效中',
      renewalMode: '自动续签',
      expiryDate: '2026-12-31',
    }),
    makeFramework({
      id: '2',
      contractNo: 'FW-2026-002',
      insurerName: '人保财险',
      contactPerson: 'Bob',
      status: '即将到期',
      renewalMode: '到期终止',
      expiryDate: '2026-09-30',
    }),
    makeFramework({
      id: '3',
      contractNo: 'FW-2026-003',
      insurerName: '平安财险',
      contactPerson: 'Carol',
      status: '已终止',
      renewalMode: '需重新谈判',
      expiryDate: '2026-06-30',
    }),
  ];

  it('空筛选条件返回全部', () => {
    expect(filterFrameworks(list, makeFrameworkFilter())).toHaveLength(3);
  });

  it('返回新数组，不修改原数组', () => {
    const result = filterFrameworks(list, makeFrameworkFilter());
    expect(result).not.toBe(list);
    expect(list).toHaveLength(3);
  });

  it('按状态精确筛选', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ status: '生效中' }));
    expect(result.map((c) => c.id)).toEqual(['1']);
  });

  it('按保险公司精确筛选', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ insurerName: '平安财险' }));
    expect(result.map((c) => c.id)).toEqual(['1', '3']);
  });

  it('按续签方式筛选', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ renewalMode: '到期终止' }));
    expect(result.map((c) => c.id)).toEqual(['2']);
  });

  it('keyword 匹配合同编号', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ keyword: 'FW-2026-002' }));
    expect(result.map((c) => c.id)).toEqual(['2']);
  });

  it('keyword 匹配保险公司名称（部分匹配）', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ keyword: '人保' }));
    expect(result.map((c) => c.id)).toEqual(['2']);
  });

  it('keyword 匹配对接人且不区分大小写、忽略首尾空格', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ keyword: '  aLiCe  ' }));
    expect(result.map((c) => c.id)).toEqual(['1']);
  });

  it('keyword 无匹配时返回空数组', () => {
    expect(filterFrameworks(list, makeFrameworkFilter({ keyword: '不存在的公司' }))).toEqual([]);
  });

  it('到期区间为闭区间（起止日期本身命中）', () => {
    const result = filterFrameworks(
      list,
      makeFrameworkFilter({ expiryFrom: '2026-09-30', expiryTo: '2026-12-31' }),
    );
    expect(result.map((c) => c.id)).toEqual(['1', '2']);
  });

  it('只给区间起点时过滤掉更早的到期日', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ expiryFrom: '2026-10-01' }));
    expect(result.map((c) => c.id)).toEqual(['1']);
  });

  it('只给区间终点时过滤掉更晚的到期日', () => {
    const result = filterFrameworks(list, makeFrameworkFilter({ expiryTo: '2026-09-30' }));
    expect(result.map((c) => c.id)).toEqual(['2', '3']);
  });

  it('到期日为空串的记录在设置了区间条件时被排除', () => {
    const withEmpty = [...list, makeFramework({ id: '4', expiryDate: '' })];
    const result = filterFrameworks(withEmpty, makeFrameworkFilter({ expiryFrom: '2026-01-01' }));
    expect(result.map((c) => c.id)).not.toContain('4');
  });

  it('多条件组合取交集（状态 + 保险公司 + 到期区间）', () => {
    const result = filterFrameworks(
      list,
      makeFrameworkFilter({
        status: '生效中',
        insurerName: '平安财险',
        expiryFrom: '2026-12-01',
        expiryTo: '2026-12-31',
      }),
    );
    expect(result.map((c) => c.id)).toEqual(['1']);
  });

  it('多条件组合无交集时返回空数组', () => {
    const result = filterFrameworks(
      list,
      makeFrameworkFilter({ status: '生效中', insurerName: '人保财险' }),
    );
    expect(result).toEqual([]);
  });
});

describe('query.filterBusinesses', () => {
  const list = [
    makeBusiness({
      id: '1',
      contractNo: 'BZ-2026-0001',
      clientName: '甲方集团',
      projectName: '车队统保',
      policyNo: 'PA001',
      status: '生效中',
      insuranceType: '车险',
      performanceStatus: '履约中',
      paymentStatus: '已回款',
      frameworkContractNo: 'FW-2026-001',
    }),
    makeBusiness({
      id: '2',
      contractNo: 'BZ-2026-0002',
      clientName: '乙方实业',
      projectName: '厂房财产险',
      policyNo: 'PICC-XYZ',
      status: '即将到期',
      insuranceType: '财产险',
      performanceStatus: '未开始',
      paymentStatus: '未回款',
      frameworkContractNo: 'FW-2026-002',
    }),
    makeBusiness({
      id: '3',
      contractNo: 'BZ-2026-0003',
      clientName: '甲方集团华南分公司',
      projectName: '员工团意险',
      policyNo: 'PA003',
      status: '已终止',
      insuranceType: '意外险',
      performanceStatus: '已完成',
      paymentStatus: '已回款',
      frameworkContractNo: 'FW-2026-001',
    }),
  ];

  it('空筛选条件返回全部', () => {
    expect(filterBusinesses(list, makeBusinessFilter())).toHaveLength(3);
  });

  it('clientName 使用包含匹配', () => {
    const result = filterBusinesses(list, makeBusinessFilter({ clientName: '甲方集团' }));
    expect(result.map((c) => c.id)).toEqual(['1', '3']);
  });

  it('clientName 包含匹配不区分大小写并忽略首尾空格', () => {
    const result = filterBusinesses(list, makeBusinessFilter({ clientName: '  乙方  ' }));
    expect(result.map((c) => c.id)).toEqual(['2']);
  });

  it('keyword 可匹配保单号且不区分大小写', () => {
    const result = filterBusinesses(list, makeBusinessFilter({ keyword: 'picc' }));
    expect(result.map((c) => c.id)).toEqual(['2']);
  });

  it('keyword 可匹配项目名称', () => {
    const result = filterBusinesses(list, makeBusinessFilter({ keyword: '团意险' }));
    expect(result.map((c) => c.id)).toEqual(['3']);
  });

  it('按险种筛选', () => {
    expect(
      filterBusinesses(list, makeBusinessFilter({ insuranceType: '财产险' })).map((c) => c.id),
    ).toEqual(['2']);
  });

  it('按履约状态 / 回款状态筛选', () => {
    expect(
      filterBusinesses(list, makeBusinessFilter({ performanceStatus: '已完成' })).map((c) => c.id),
    ).toEqual(['3']);
    expect(
      filterBusinesses(list, makeBusinessFilter({ paymentStatus: '未回款' })).map((c) => c.id),
    ).toEqual(['2']);
  });

  it('按关联框架合同编号筛选', () => {
    const result = filterBusinesses(
      list,
      makeBusinessFilter({ frameworkContractNo: 'FW-2026-001' }),
    );
    expect(result.map((c) => c.id)).toEqual(['1', '3']);
  });

  it('多条件组合取交集', () => {
    const result = filterBusinesses(
      list,
      makeBusinessFilter({
        clientName: '甲方集团',
        status: '已终止',
        paymentStatus: '已回款',
      }),
    );
    expect(result.map((c) => c.id)).toEqual(['3']);
  });

  it('返回新数组', () => {
    expect(filterBusinesses(list, makeBusinessFilter())).not.toBe(list);
  });
});

describe('query.compareWarning 排序', () => {
  it('按等级红 → 橙 → 黄 → 绿 排序', () => {
    const items = [
      warning({ contractNo: 'A', level: 'green', daysLeft: 100 }),
      warning({ contractNo: 'B', level: 'yellow', daysLeft: 50 }),
      warning({ contractNo: 'C', level: 'red', daysLeft: 3 }),
      warning({ contractNo: 'D', level: 'orange', daysLeft: 20 }),
    ];
    expect([...items].sort(compareWarning).map((i) => i.level)).toEqual([
      'red',
      'orange',
      'yellow',
      'green',
    ]);
  });

  it('同等级内按 daysLeft 升序', () => {
    const items = [
      warning({ contractNo: 'A', level: 'red', daysLeft: 7 }),
      warning({ contractNo: 'B', level: 'red', daysLeft: -3 }),
      warning({ contractNo: 'C', level: 'red', daysLeft: 0 }),
    ];
    expect([...items].sort(compareWarning).map((i) => i.daysLeft)).toEqual([-3, 0, 7]);
  });

  it('daysLeft 相同时按 targetDate 升序', () => {
    const items = [
      warning({ contractNo: 'A', level: 'red', daysLeft: 5, targetDate: '2026-08-10' }),
      warning({ contractNo: 'B', level: 'red', daysLeft: 5, targetDate: '2026-08-09' }),
    ];
    expect([...items].sort(compareWarning).map((i) => i.contractNo)).toEqual(['B', 'A']);
  });

  it('targetDate 也相同时按 contractNo 升序，保证排序稳定', () => {
    const items = [
      warning({ contractNo: 'FW-2026-009', level: 'red', daysLeft: 5, targetDate: D_RED }),
      warning({ contractNo: 'FW-2026-001', level: 'red', daysLeft: 5, targetDate: D_RED }),
    ];
    expect([...items].sort(compareWarning).map((i) => i.contractNo)).toEqual([
      'FW-2026-001',
      'FW-2026-009',
    ]);
  });

  it('daysLeft 为 NaN 的项被排到同级最后', () => {
    const items = [
      warning({ contractNo: 'A', level: 'green', daysLeft: Number.NaN }),
      warning({ contractNo: 'B', level: 'green', daysLeft: 100 }),
    ];
    expect([...items].sort(compareWarning).map((i) => i.contractNo)).toEqual(['B', 'A']);
  });

  it('完全相同的两项返回 0', () => {
    expect(compareWarning(warning(), warning())).toBe(0);
  });
});

describe('query.buildWarningList', () => {
  it('排除「已终止」的框架合同与业务合同', () => {
    const frameworks = [makeFramework({ id: 'f1', status: '已终止', expiryDate: D_RED })];
    const businesses = [makeBusiness({ id: 'b1', status: '已终止', insuranceEnd: D_RED })];
    expect(buildWarningList(frameworks, businesses, TODAY, true)).toEqual([]);
  });

  it('排除「已续签」的框架合同', () => {
    const frameworks = [makeFramework({ id: 'f1', status: '已续签', expiryDate: D_RED })];
    expect(buildWarningList(frameworks, [], TODAY, true)).toEqual([]);
  });

  it('includeGreen = false 时过滤掉绿色项', () => {
    const frameworks = [
      makeFramework({ id: 'f-green', status: '生效中', expiryDate: D_FAR }),
      makeFramework({ id: 'f-red', status: '生效中', expiryDate: D_RED }),
    ];
    const result = buildWarningList(frameworks, [], TODAY, false);
    expect(result.map((i) => i.contractId)).toEqual(['f-red']);
  });

  it('includeGreen = true 时保留绿色项', () => {
    const frameworks = [
      makeFramework({ id: 'f-green', status: '生效中', expiryDate: D_FAR }),
      makeFramework({ id: 'f-red', status: '生效中', expiryDate: D_RED }),
    ];
    const result = buildWarningList(frameworks, [], TODAY, true);
    expect(result).toHaveLength(2);
    expect(result[0].contractId).toBe('f-red');
  });

  it('框架项的展示字段取自到期日与保险公司', () => {
    const frameworks = [
      makeFramework({
        id: 'f1',
        contractNo: 'FW-2026-001',
        insurerName: '平安财险',
        status: '即将到期',
        expiryDate: D_RED,
      }),
    ];
    const [item] = buildWarningList(frameworks, [], TODAY, false);

    expect(item.id).toBe('framework:f1');
    expect(item.kind).toBe('framework');
    expect(item.contractNo).toBe('FW-2026-001');
    expect(item.title).toBe('平安财险');
    expect(item.targetDate).toBe(D_RED);
    expect(item.daysLeft).toBe(5);
    expect(item.level).toBe('red');
    expect(item.status).toBe('即将到期');
  });

  it('业务项的展示字段取自保险止期与「客户·项目」', () => {
    const businesses = [
      makeBusiness({
        id: 'b1',
        clientName: '甲方集团',
        projectName: '车队统保',
        status: '即将到期',
        insuranceEnd: D_ORANGE,
      }),
    ];
    const [item] = buildWarningList([], businesses, TODAY, false);

    expect(item.id).toBe('business:b1');
    expect(item.kind).toBe('business');
    expect(item.title).toBe('甲方集团·车队统保');
    expect(item.targetDate).toBe(D_ORANGE);
    expect(item.daysLeft).toBe(20);
    expect(item.level).toBe('orange');
  });

  it('两类合同混排并按预警等级排序', () => {
    const frameworks = [
      makeFramework({ id: 'f-yellow', status: '生效中', expiryDate: D_YELLOW }),
      makeFramework({ id: 'f-past', status: '已到期', expiryDate: D_PAST }),
    ];
    const businesses = [
      makeBusiness({ id: 'b-orange', status: '即将到期', insuranceEnd: D_ORANGE }),
    ];
    const result = buildWarningList(frameworks, businesses, TODAY, false);

    expect(result.map((i) => i.contractId)).toEqual(['f-past', 'b-orange', 'f-yellow']);
  });

  it('空输入返回空数组', () => {
    expect(buildWarningList([], [], TODAY, true)).toEqual([]);
  });
});

describe('query.calcDashboardStats', () => {
  it('空数据时全部指标为 0', () => {
    const stats = calcDashboardStats(makeAppData(), TODAY);
    expect(stats).toEqual({
      frameworkTotal: 0,
      frameworkExpiring30: 0,
      businessTotal: 0,
      activePremiumTotal: 0,
      commissionTotal: 0,
      openRenewalTaskCount: 0,
    });
  });

  it('frameworkTotal / businessTotal 统计全量（含已终止）', () => {
    const data = makeAppData({
      frameworkContracts: [
        makeFramework({ id: '1' }),
        makeFramework({ id: '2', status: '已终止' }),
      ],
      businessContracts: [makeBusiness({ id: 'b1' }), makeBusiness({ id: 'b2', status: '已终止' })],
    });
    const stats = calcDashboardStats(data, TODAY);
    expect(stats.frameworkTotal).toBe(2);
    expect(stats.businessTotal).toBe(2);
  });

  it('frameworkExpiring30 只算 0 <= daysLeft <= 30', () => {
    const data = makeAppData({
      frameworkContracts: [
        makeFramework({ id: 'in-1', expiryDate: D_RED }), // 5 天
        makeFramework({ id: 'in-2', expiryDate: D_ORANGE }), // 20 天
        makeFramework({ id: 'in-3', expiryDate: TODAY }), // 0 天，含边界
        makeFramework({ id: 'out-past', expiryDate: D_PAST }), // 已逾期，不计
        makeFramework({ id: 'out-far', expiryDate: D_YELLOW }), // 50 天，不计
      ],
    });
    expect(calcDashboardStats(data, TODAY).frameworkExpiring30).toBe(3);
  });

  it('frameworkExpiring30 排除「已终止」与「已续签」', () => {
    const data = makeAppData({
      frameworkContracts: [
        makeFramework({ id: 'a', status: '已终止', expiryDate: D_RED }),
        makeFramework({ id: 'b', status: '已续签', expiryDate: D_RED }),
        makeFramework({ id: 'c', status: '即将到期', expiryDate: D_RED }),
      ],
    });
    expect(calcDashboardStats(data, TODAY).frameworkExpiring30).toBe(1);
  });

  it('frameworkExpiring30 对非法到期日安全跳过', () => {
    const data = makeAppData({
      frameworkContracts: [makeFramework({ id: 'bad', expiryDate: '2026-02-30' })],
    });
    expect(calcDashboardStats(data, TODAY).frameworkExpiring30).toBe(0);
  });

  it('保费/佣金合计只统计「生效中」「即将到期」的业务合同', () => {
    const data = makeAppData({
      businessContracts: [
        makeBusiness({ id: '1', status: '生效中', premium: 10000, commissionAmount: 1500 }),
        makeBusiness({ id: '2', status: '即将到期', premium: 20000, commissionAmount: 3000 }),
        makeBusiness({ id: '3', status: '已到期', premium: 99999, commissionAmount: 9999 }),
        makeBusiness({ id: '4', status: '已终止', premium: 88888, commissionAmount: 8888 }),
      ],
    });
    const stats = calcDashboardStats(data, TODAY);
    expect(stats.activePremiumTotal).toBe(30000);
    expect(stats.commissionTotal).toBe(4500);
  });

  it('金额合计消除浮点误差（精确到分）', () => {
    const data = makeAppData({
      businessContracts: [
        makeBusiness({ id: '1', status: '生效中', premium: 0.1, commissionAmount: 0.1 }),
        makeBusiness({ id: '2', status: '生效中', premium: 0.2, commissionAmount: 0.2 }),
      ],
    });
    const stats = calcDashboardStats(data, TODAY);
    expect(stats.activePremiumTotal).toBe(0.3);
    expect(stats.commissionTotal).toBe(0.3);
  });

  it('非有限数的保费被当作 0 处理', () => {
    const data = makeAppData({
      businessContracts: [
        makeBusiness({ id: '1', status: '生效中', premium: Number.NaN, commissionAmount: 100 }),
      ],
    });
    expect(calcDashboardStats(data, TODAY).activePremiumTotal).toBe(0);
  });

  it('openRenewalTaskCount 只统计 status = open 的待办', () => {
    const data = makeAppData({
      renewalTasks: [
        makeTask({ id: '1', status: 'open' }),
        makeTask({ id: '2', status: 'completed' }),
        makeTask({ id: '3', status: 'closed' }),
        makeTask({ id: '4', status: 'open' }),
      ],
    });
    expect(calcDashboardStats(data, TODAY).openRenewalTaskCount).toBe(2);
  });
});

describe('query.findBusinessesByFrameworkNo', () => {
  const list = [
    makeBusiness({ id: '1', frameworkContractNo: 'FW-2026-001' }),
    makeBusiness({ id: '2', frameworkContractNo: 'FW-2026-002' }),
    makeBusiness({ id: '3', frameworkContractNo: 'FW-2026-001' }),
  ];

  it('精确匹配框架合同编号', () => {
    expect(findBusinessesByFrameworkNo(list, 'FW-2026-001').map((b) => b.id)).toEqual(['1', '3']);
  });

  it('空串返回空数组（避免误命中全部）', () => {
    expect(findBusinessesByFrameworkNo(list, '')).toEqual([]);
  });

  it('不做前缀/模糊匹配', () => {
    expect(findBusinessesByFrameworkNo(list, 'FW-2026')).toEqual([]);
  });

  it('无匹配时返回空数组', () => {
    expect(findBusinessesByFrameworkNo(list, 'FW-9999-999')).toEqual([]);
  });
});

describe('query.summarizeBusinesses', () => {
  it('空数组返回全 0', () => {
    expect(summarizeBusinesses([])).toEqual({
      count: 0,
      premiumTotal: 0,
      commissionTotal: 0,
      sumInsuredTotal: 0,
    });
  });

  it('正常汇总数量与三项金额', () => {
    const list = [
      makeBusiness({ id: '1', premium: 10000, commissionAmount: 1500, sumInsured: 1000000 }),
      makeBusiness({ id: '2', premium: 25000.5, commissionAmount: 3750.08, sumInsured: 2000000 }),
    ];
    expect(summarizeBusinesses(list)).toEqual({
      count: 2,
      premiumTotal: 35000.5,
      commissionTotal: 5250.08,
      sumInsuredTotal: 3000000,
    });
  });

  it('金额精确到分，消除浮点误差', () => {
    const list = [
      makeBusiness({ id: '1', premium: 0.1, commissionAmount: 0.1, sumInsured: 0.1 }),
      makeBusiness({ id: '2', premium: 0.2, commissionAmount: 0.2, sumInsured: 0.2 }),
    ];
    const result = summarizeBusinesses(list);
    expect(result.premiumTotal).toBe(0.3);
    expect(result.commissionTotal).toBe(0.3);
    expect(result.sumInsuredTotal).toBe(0.3);
  });

  it('汇总不区分状态（已终止的也计入，用于关联查询全景）', () => {
    const list = [
      makeBusiness({ id: '1', status: '已终止', premium: 100, commissionAmount: 10, sumInsured: 1 }),
    ];
    expect(summarizeBusinesses(list).count).toBe(1);
    expect(summarizeBusinesses(list).premiumTotal).toBe(100);
  });

  it('非有限数被安全跳过', () => {
    const list = [
      makeBusiness({
        id: '1',
        premium: Number.NaN,
        commissionAmount: Number.POSITIVE_INFINITY,
        sumInsured: 100,
      }),
    ];
    const result = summarizeBusinesses(list);
    expect(result.premiumTotal).toBe(0);
    expect(result.commissionTotal).toBe(0);
    expect(result.sumInsuredTotal).toBe(100);
    expect(result.count).toBe(1);
  });
});

describe('query.uniqueInsurers / uniqueClients', () => {
  it('保险公司去重并排序', () => {
    const list = [
      makeFramework({ id: '1', insurerName: '人保财险' }),
      makeFramework({ id: '2', insurerName: '平安财险' }),
      makeFramework({ id: '3', insurerName: '人保财险' }),
    ];
    expect(uniqueInsurers(list)).toHaveLength(2);
    expect(uniqueInsurers(list)).toContain('人保财险');
    expect(uniqueInsurers(list)).toContain('平安财险');
  });

  it('过滤空串与纯空格的保险公司名', () => {
    const list = [
      makeFramework({ id: '1', insurerName: '' }),
      makeFramework({ id: '2', insurerName: '   ' }),
      makeFramework({ id: '3', insurerName: '平安财险' }),
    ];
    expect(uniqueInsurers(list)).toEqual(['平安财险']);
  });

  it('客户名去重并过滤空值', () => {
    const list = [
      makeBusiness({ id: '1', clientName: '甲方集团' }),
      makeBusiness({ id: '2', clientName: '甲方集团' }),
      makeBusiness({ id: '3', clientName: '' }),
    ];
    expect(uniqueClients(list)).toEqual(['甲方集团']);
  });

  it('空列表返回空数组', () => {
    expect(uniqueInsurers([])).toEqual([]);
    expect(uniqueClients([])).toEqual([]);
  });
});
