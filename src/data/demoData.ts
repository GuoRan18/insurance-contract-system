/**
 * 演示数据生成器。
 * 相对传入的「今天」**动态生成**，保证四种预警等级（红/橙/黄/绿）、三种续签方式、
 * 已终止样本、跨多家保险公司与多个客户项目都能被覆盖。
 */
import dayjs from 'dayjs';
import { createBusinessContract, createFrameworkContract } from '@/domain/contractOps';
import { nowIso, todayStr, yearOf } from '@/domain/dateUtils';
import { generateRenewalTasks } from '@/domain/renewal';
import { applyTransition } from '@/domain/status';
import type {
  AppData,
  BusinessContract,
  BusinessFormValues,
  ContractType,
  DateString,
  FrameworkContract,
  FrameworkFormValues,
  InsuranceType,
  RenewalMode,
  RenewalRecord,
} from '@/types/contract';
import { DEFAULTS, SCHEMA_VERSION } from '@/types/contract';
import { newId } from '@/utils/id';

/** 日期平移工具（演示数据构造专用） */
function shiftDays(date: DateString, days: number): DateString {
  return dayjs(date).add(days, 'day').format('YYYY-MM-DD');
}

/** 由目标到期日反推生效日：生效日 = 到期日 − 期限月 + 1 天 */
function effectiveForExpiry(expiry: DateString, termMonths: number): DateString {
  return dayjs(expiry).subtract(termMonths, 'month').add(1, 'day').format('YYYY-MM-DD');
}

/** 框架合同种子 */
interface FrameworkSeed {
  insurerName: string;
  contractType: ContractType;
  renewalMode: RenewalMode;
  termMonths: number;
  /** 到期日相对今天的偏移天数（负数表示已过期） */
  expiryOffsetDays: number;
  remindDays: number;
  businessScope: InsuranceType[];
  contactPerson: string;
  contactPhone: string;
  remark: string;
}

/** 业务合同种子 */
interface BusinessSeed {
  clientName: string;
  projectName: string;
  /** 关联的框架合同在 FRAMEWORK_SEEDS 中的下标 */
  frameworkIndex: number;
  insuranceType: InsuranceType;
  sumInsured: number;
  premium: number;
  commissionRate: number;
  policyNo: string;
  /** 保险止期相对今天的偏移天数 */
  endOffsetDays: number;
  /** 保险期间长度（天） */
  spanDays: number;
  performanceStatus: BusinessContract['performanceStatus'];
  paymentStatus: BusinessContract['paymentStatus'];
  handler: string;
  remark: string;
  /** 是否为「已终止」样本 */
  terminated?: boolean;
}

/** 6 份框架合同：覆盖红/橙/黄/绿四级预警 + 三种续签方式 + 已终止样本 */
const FRAMEWORK_SEEDS: FrameworkSeed[] = [
  {
    insurerName: '中国人民财产保险股份有限公司',
    contractType: '框架合作协议',
    renewalMode: '自动续签',
    termMonths: 12,
    expiryOffsetDays: 5, // 红：紧急
    remindDays: 60,
    businessScope: ['车险', '财产险', '责任险'],
    contactPerson: '陈志远',
    contactPhone: '13800001111',
    remark: '年度框架协议，车险手续费按季度结算。',
  },
  {
    insurerName: '中国平安财产保险股份有限公司',
    contractType: '总对总协议',
    renewalMode: '需重新谈判',
    termMonths: 24,
    expiryOffsetDays: 21, // 橙：警告
    remindDays: 60,
    businessScope: ['财产险', '责任险', '意外险'],
    contactPerson: '林思睿',
    contactPhone: '13900002222',
    remark: '总对总协议，续签需重新议定手续费率。',
  },
  {
    insurerName: '中国太平洋财产保险股份有限公司',
    contractType: '框架合作协议',
    renewalMode: '自动续签',
    termMonths: 12,
    expiryOffsetDays: 47, // 黄：提醒
    remindDays: 60,
    businessScope: ['财产险', '责任险'],
    contactPerson: '赵慕白',
    contactPhone: '13700003333',
    remark: '重点合作方，工程类项目占比高。',
  },
  {
    insurerName: '中国人寿财产保险股份有限公司',
    contractType: '分销协议',
    renewalMode: '到期终止',
    termMonths: 12,
    expiryOffsetDays: 210, // 绿：正常
    remindDays: 60,
    businessScope: ['意外险', '健康险'],
    contactPerson: '孙宛如',
    contactPhone: '13600004444',
    remark: '团意险分销渠道，到期不再续签。',
  },
  {
    insurerName: '中华联合财产保险股份有限公司',
    contractType: '框架合作协议',
    renewalMode: '自动续签',
    termMonths: 12,
    expiryOffsetDays: -18, // 红：已过期
    remindDays: 45,
    businessScope: ['车险', '财产险', '其他'],
    contactPerson: '周维桢',
    contactPhone: '13500005555',
    remark: '已过期待续签，历史上已续签过一轮。',
  },
  {
    insurerName: '阳光财产保险股份有限公司',
    contractType: '其他',
    renewalMode: '到期终止',
    termMonths: 12,
    expiryOffsetDays: 96,
    remindDays: 30,
    businessScope: ['寿险', '健康险'],
    contactPerson: '吴清和',
    contactPhone: '13400006666',
    remark: '因业务调整提前终止合作。',
  },
];

/** 9 份业务合同：跨多个客户与项目，覆盖不同履约/回款状态与预警等级 */
const BUSINESS_SEEDS: BusinessSeed[] = [
  {
    clientName: '恒昌建设集团有限公司',
    projectName: '滨江大道市政工程一期',
    frameworkIndex: 0,
    insuranceType: '责任险',
    sumInsured: 50000000,
    premium: 386000,
    commissionRate: 15,
    policyNo: 'PICC-LB-2026-000118',
    endOffsetDays: 6,
    spanDays: 365,
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    handler: '李文卿',
    remark: '施工人员团体责任险，需提前 30 天启动续保洽谈。',
  },
  {
    clientName: '恒昌建设集团有限公司',
    projectName: '公司自有车队统保',
    frameworkIndex: 0,
    insuranceType: '车险',
    sumInsured: 12000000,
    premium: 268500,
    commissionRate: 12,
    policyNo: 'PICC-CX-2026-004427',
    endOffsetDays: 58,
    spanDays: 365,
    performanceStatus: '履约中',
    paymentStatus: '部分回款',
    handler: '李文卿',
    remark: '共 86 台车辆，分两批投保。',
  },
  {
    clientName: '瑞成物流股份有限公司',
    projectName: '华东仓储中心财产一切险',
    frameworkIndex: 1,
    insuranceType: '财产险',
    sumInsured: 180000000,
    premium: 725000,
    commissionRate: 18,
    policyNo: 'PA-CC-2026-008812',
    endOffsetDays: 24,
    spanDays: 365,
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    handler: '郑书航',
    remark: '含机器损坏与营业中断扩展条款。',
  },
  {
    clientName: '瑞成物流股份有限公司',
    projectName: '干线运输驾驶员团体意外险',
    frameworkIndex: 1,
    insuranceType: '意外险',
    sumInsured: 24000000,
    premium: 96000,
    commissionRate: 20,
    policyNo: 'PA-YW-2026-001903',
    endOffsetDays: 132,
    spanDays: 365,
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    handler: '郑书航',
    remark: '在保 480 人，按月批增批减。',
  },
  {
    clientName: '锦澜置业有限公司',
    projectName: '锦澜天玺项目建工一切险',
    frameworkIndex: 2,
    insuranceType: '财产险',
    sumInsured: 960000000,
    premium: 1450000,
    commissionRate: 16,
    policyNo: 'CPIC-JG-2026-000275',
    endOffsetDays: 43,
    spanDays: 730,
    performanceStatus: '履约中',
    paymentStatus: '部分回款',
    handler: '何知微',
    remark: '总包方投保，保险期间跨两个自然年度。',
  },
  {
    clientName: '锦澜置业有限公司',
    projectName: '在建工程第三者责任险',
    frameworkIndex: 2,
    insuranceType: '责任险',
    sumInsured: 30000000,
    premium: 178000,
    commissionRate: 15,
    policyNo: 'CPIC-ZR-2026-000276',
    endOffsetDays: 43,
    spanDays: 730,
    performanceStatus: '履约中',
    paymentStatus: '未回款',
    handler: '何知微',
    remark: '与建工一切险同期，佣金随主险一并结算。',
  },
  {
    clientName: '云澈科技（深圳）有限公司',
    projectName: '全员补充医疗保障计划',
    frameworkIndex: 3,
    insuranceType: '健康险',
    sumInsured: 60000000,
    premium: 512000,
    commissionRate: 22,
    policyNo: 'CLPC-JK-2026-006630',
    endOffsetDays: 205,
    spanDays: 365,
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    handler: '苏景行',
    remark: '员工 1200 人，含配偶子女可选加保。',
  },
  {
    clientName: '嘉宁农业发展有限公司',
    projectName: '农机具综合保险',
    frameworkIndex: 4,
    insuranceType: '财产险',
    sumInsured: 8600000,
    premium: 64500,
    commissionRate: 14,
    policyNo: 'CUPI-NJ-2025-002214',
    endOffsetDays: -12,
    spanDays: 365,
    performanceStatus: '已完成',
    paymentStatus: '已回款',
    handler: '苏景行',
    remark: '已到期，客户正在评估是否续保。',
  },
  {
    clientName: '星桥商业管理有限公司',
    projectName: '星桥购物中心公众责任险',
    frameworkIndex: 5,
    insuranceType: '责任险',
    sumInsured: 20000000,
    premium: 132000,
    commissionRate: 15,
    policyNo: 'SUN-GZ-2026-000487',
    endOffsetDays: 88,
    spanDays: 365,
    performanceStatus: '异常',
    paymentStatus: '未回款',
    handler: '柳望舒',
    remark: '客户单方面提前退保，合同已终止。',
    terminated: true,
  },
];

/**
 * 生成一份完整的演示数据（含框架合同、业务合同、由领域函数派生的续签待办）。
 * @param today 基准日期，默认取系统今天。传入固定日期可得到确定性结果。
 */
export function buildDemoData(today: DateString = todayStr()): AppData {
  const now = nowIso();
  const year = yearOf(today);
  const operator = DEFAULTS.defaultOperator;

  const frameworks: FrameworkContract[] = FRAMEWORK_SEEDS.map((seed, index) => {
    const expiryDate = shiftDays(today, seed.expiryOffsetDays);
    const effectiveDate = effectiveForExpiry(expiryDate, seed.termMonths);
    const values: FrameworkFormValues = {
      contractNo: `FW-${year}-${String(index + 1).padStart(3, '0')}`,
      insurerName: seed.insurerName,
      signingEntity: DEFAULTS.signingEntity,
      contractType: seed.contractType,
      signDate: shiftDays(effectiveDate, -12),
      effectiveDate,
      termMonths: seed.termMonths,
      expiryDate,
      expiryDateOverridden: true,
      renewalMode: seed.renewalMode,
      remindDays: seed.remindDays,
      businessScope: seed.businessScope,
      contactPerson: seed.contactPerson,
      contactPhone: seed.contactPhone,
      remark: seed.remark,
    };
    return createFrameworkContract(values, operator, today, now);
  });

  // 第 5 份（下标 4）补一段历史续签链，体现「续签历史」能力
  const withHistory = frameworks.map((f, index) => {
    if (index !== 4) return f;
    const previousExpiryDate = shiftDays(f.expiryDate, -365);
    const record: RenewalRecord = {
      id: newId(),
      renewalDate: shiftDays(previousExpiryDate, -20),
      previousExpiryDate,
      newExpiryDate: f.expiryDate,
      operator: '周维桢',
      note: '上一轮到期前完成续签，费率维持不变。',
    };
    return { ...f, renewalHistory: [record] };
  });

  // 第 6 份（下标 5）作为「已终止」样本
  const finalFrameworks = withHistory.map((f, index) => {
    if (index !== 5) return f;
    const result = applyTransition(f, '已终止', {
      operator,
      reason: '双方协商一致提前终止合作',
      kind: 'framework',
      now,
    });
    return result.ok ? result.contract : f;
  });

  const businesses: BusinessContract[] = BUSINESS_SEEDS.map((seed, index) => {
    const insuranceEnd = shiftDays(today, seed.endOffsetDays);
    const insuranceStart = shiftDays(insuranceEnd, -(seed.spanDays - 1));
    const framework = finalFrameworks[seed.frameworkIndex];
    const values: BusinessFormValues = {
      contractNo: `BZ-${year}-${String(index + 1).padStart(4, '0')}`,
      clientName: seed.clientName,
      projectName: seed.projectName,
      frameworkContractNo: framework.contractNo,
      insurer: framework.insurerName,
      insuranceType: seed.insuranceType,
      sumInsured: seed.sumInsured,
      premium: seed.premium,
      commissionRate: seed.commissionRate,
      commissionAmount: 0,
      commissionOverridden: false,
      policyNo: seed.policyNo,
      insuranceStart,
      insuranceEnd,
      signDate: shiftDays(insuranceStart, -8),
      performanceStatus: seed.performanceStatus,
      paymentStatus: seed.paymentStatus,
      remindDays: DEFAULTS.defaultRemindDays,
      handler: seed.handler,
      remark: seed.remark,
    };
    const created = createBusinessContract(values, operator, today, now);
    if (!seed.terminated) return created;
    const result = applyTransition(created, '已终止', {
      operator,
      reason: '客户提前退保，保单已批退',
      kind: 'business',
      now,
    });
    return result.ok ? result.contract : created;
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    frameworkContracts: finalFrameworks,
    businessContracts: businesses,
    renewalTasks: generateRenewalTasks(finalFrameworks, [], today, now),
    // 演示数据不含附件（文件本体需真实二进制，无法内置）
    attachments: [],
    settings: {
      signingEntity: DEFAULTS.signingEntity,
      defaultRemindDays: DEFAULTS.defaultRemindDays,
      defaultOperator: DEFAULTS.defaultOperator,
    },
  };
}
