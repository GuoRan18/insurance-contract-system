/**
 * 测试夹具工厂（非测试文件，不会被 vitest 的 include 匹配）。
 *
 * 设计原则：
 * 1. 所有「今天」一律用常量 TODAY 显式注入，绝不读系统时间；
 * 2. 默认实体的字段之间保持自洽（到期日 = 生效日 + 期限 − 1 天、佣金 = 保费 × 比例），
 *    这样「表单值未变化时应返回原对象」一类的用例才不会被脏数据干扰；
 * 3. 一律通过 overrides 局部覆盖，避免每个用例重复写 20 个字段。
 */
import type {
  AppData,
  AppSettings,
  BusinessContract,
  BusinessFormValues,
  BusinessFilter,
  ContractAttachment,
  FrameworkContract,
  FrameworkFormValues,
  FrameworkFilter,
  RenewalTask,
} from '@/types/contract';
import { EMPTY_BUSINESS_FILTER, EMPTY_FRAMEWORK_FILTER, SCHEMA_VERSION } from '@/types/contract';

/* ========================= 固定时间锚点 ========================= */

/** 全部用例共用的「今天」，永远不随系统时间漂移 */
export const TODAY = '2026-08-05';
/** 全部用例共用的「此刻」ISO 时间戳 */
export const NOW = '2026-08-05T03:00:00.000Z';

/** 距 TODAY 148 天（绿色区，remindDays=60 时为「生效中」） */
export const D_FAR = '2026-12-31';
/** 距 TODAY 50 天（黄色区，remindDays=60 时为「即将到期」） */
export const D_YELLOW = '2026-09-24';
/** 距 TODAY 20 天（橙色区） */
export const D_ORANGE = '2026-08-25';
/** 距 TODAY 5 天（红色区） */
export const D_RED = '2026-08-10';
/** 距 TODAY 0 天（当天到期，红色区） */
export const D_TODAY = '2026-08-05';
/** 距 TODAY −35 天（已逾期，红色区） */
export const D_PAST = '2026-07-01';

/* ========================= 设置 ========================= */

export function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    signingEntity: 'XX保险经纪有限公司',
    defaultRemindDays: 60,
    defaultOperator: '管理员',
    ...overrides,
  };
}

/* ========================= 框架合同 ========================= */

export function makeFramework(overrides: Partial<FrameworkContract> = {}): FrameworkContract {
  return {
    id: 'fw-id-1',
    contractNo: 'FW-2026-001',
    insurerName: '平安财险',
    signingEntity: 'XX保险经纪有限公司',
    contractType: '框架合作协议',
    signDate: '2025-12-20',
    effectiveDate: '2026-01-01',
    termMonths: 12,
    // 与 effectiveDate + termMonths − 1 天严格一致，保证「无变化」用例成立
    expiryDate: '2026-12-31',
    expiryDateOverridden: false,
    status: '生效中',
    renewalMode: '自动续签',
    remindDays: 60,
    businessScope: ['车险'],
    contactPerson: '张三',
    contactPhone: '13800000000',
    remark: '',
    renewalHistory: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    logs: [],
    ...overrides,
  };
}

export function makeFrameworkForm(overrides: Partial<FrameworkFormValues> = {}): FrameworkFormValues {
  return {
    contractNo: 'FW-2026-001',
    insurerName: '平安财险',
    signingEntity: 'XX保险经纪有限公司',
    contractType: '框架合作协议',
    signDate: '2025-12-20',
    effectiveDate: '2026-01-01',
    termMonths: 12,
    expiryDate: '2026-12-31',
    expiryDateOverridden: false,
    renewalMode: '自动续签',
    remindDays: 60,
    businessScope: ['车险'],
    contactPerson: '张三',
    contactPhone: '13800000000',
    remark: '',
    ...overrides,
  };
}

/* ========================= 业务合同 ========================= */

export function makeBusiness(overrides: Partial<BusinessContract> = {}): BusinessContract {
  return {
    id: 'bz-id-1',
    contractNo: 'BZ-2026-0001',
    clientName: '甲方集团',
    projectName: '车队统保项目',
    frameworkContractNo: 'FW-2026-001',
    insurer: '平安财险',
    insuranceType: '车险',
    sumInsured: 1000000,
    premium: 10000,
    commissionRate: 15,
    // 与 premium × commissionRate% 严格一致
    commissionAmount: 1500,
    commissionOverridden: false,
    policyNo: 'PA20260001',
    insuranceStart: '2026-01-01',
    insuranceEnd: '2026-12-31',
    signDate: '2025-12-25',
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    status: '生效中',
    remindDays: 60,
    handler: '李四',
    remark: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    logs: [],
    ...overrides,
  };
}

export function makeBusinessForm(overrides: Partial<BusinessFormValues> = {}): BusinessFormValues {
  return {
    contractNo: 'BZ-2026-0001',
    clientName: '甲方集团',
    projectName: '车队统保项目',
    frameworkContractNo: 'FW-2026-001',
    insurer: '平安财险',
    insuranceType: '车险',
    sumInsured: 1000000,
    premium: 10000,
    commissionRate: 15,
    commissionAmount: 1500,
    commissionOverridden: false,
    policyNo: 'PA20260001',
    insuranceStart: '2026-01-01',
    insuranceEnd: '2026-12-31',
    signDate: '2025-12-25',
    performanceStatus: '履约中',
    paymentStatus: '已回款',
    remindDays: 60,
    handler: '李四',
    remark: '',
    ...overrides,
  };
}

/* ========================= 续签待办 ========================= */

export function makeTask(overrides: Partial<RenewalTask> = {}): RenewalTask {
  const frameworkId = overrides.frameworkId ?? 'fw-id-1';
  const expiryDate = overrides.expiryDate ?? '2026-12-31';
  return {
    id: 'task-id-1',
    key: `${frameworkId}::${expiryDate}`,
    frameworkId,
    frameworkContractNo: 'FW-2026-001',
    insurerName: '平安财险',
    expiryDate,
    renewalMode: '自动续签',
    status: 'open',
    createdAt: NOW,
    closedAt: null,
    closeReason: '',
    operator: '',
    ...overrides,
  };
}

/* ========================= 合同附件 ========================= */

export function makeAttachment(overrides: Partial<ContractAttachment> = {}): ContractAttachment {
  const id = overrides.id ?? 'att-id-1';
  return {
    id,
    fileId: `att_${id}`,
    ownerKind: 'framework',
    ownerId: 'fw-id-1',
    ownerContractNo: 'FW-2026-001',
    fileName: '框架协议扫描件.pdf',
    fileExt: 'pdf',
    mimeType: 'application/pdf',
    size: 2 * 1024 * 1024,
    category: 'pdf',
    uploadedAt: NOW,
    uploadedBy: '管理员',
    note: '',
    ...overrides,
  };
}

/* ========================= 根数据 ========================= */

export function makeAppData(overrides: Partial<AppData> = {}): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    frameworkContracts: [],
    businessContracts: [],
    renewalTasks: [],
    attachments: [],
    settings: makeSettings(),
    ...overrides,
  };
}

/* ========================= 筛选条件 ========================= */

export function makeFrameworkFilter(overrides: Partial<FrameworkFilter> = {}): FrameworkFilter {
  return { ...EMPTY_FRAMEWORK_FILTER, ...overrides };
}

export function makeBusinessFilter(overrides: Partial<BusinessFilter> = {}): BusinessFilter {
  return { ...EMPTY_BUSINESS_FILTER, ...overrides };
}
