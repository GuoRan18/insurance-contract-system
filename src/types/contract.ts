/**
 * 保险经纪合同管理系统 —— 全局类型与枚举定义
 * 本文件是全项目唯一的类型来源，禁止在其它文件重复声明业务枚举。
 * 约束：本文件零运行时依赖（不 import 任何包）。
 */

/**
 * 数据结构版本号，用于本地存储 / JSON 备份的迁移判断。
 * v1 → v2：新增 AppData.attachments（合同附件元数据）。
 * 迁移策略：v1 数据（无 attachments 字段）由 migrateAppData 补 []，不报错。
 */
export const SCHEMA_VERSION = 2;

/** 日期字符串，统一格式 'YYYY-MM-DD'（本地日历日，不含时区） */
export type DateString = string;
/** 日期时间字符串，统一 ISO 8601，如 '2026-08-05T03:12:44.000Z' */
export type DateTimeString = string;

/** 合同种类，用于状态机与编号生成的分流 */
export type ContractKind = 'framework' | 'business';

/* ============================ 枚举 ============================ */

export const CONTRACT_TYPES = ['框架合作协议', '总对总协议', '分销协议', '其他'] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];

export const RENEWAL_MODES = ['自动续签', '到期终止', '需重新谈判'] as const;
export type RenewalMode = (typeof RENEWAL_MODES)[number];

export const INSURANCE_TYPES = [
  '车险', '财产险', '意外险', '健康险', '责任险', '寿险', '其他',
] as const;
export type InsuranceType = (typeof INSURANCE_TYPES)[number];

export const FRAMEWORK_STATUSES = [
  '生效中', '即将到期', '已到期', '续签中', '已续签', '已终止',
] as const;
export type FrameworkStatus = (typeof FRAMEWORK_STATUSES)[number];

export const BUSINESS_STATUSES = ['生效中', '即将到期', '已到期', '已终止'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

/** 两类合同状态的并集（业务合同状态是框架合同状态的子集） */
export type ContractStatus = FrameworkStatus;

/** 由日期自动推导的状态：每次刷新都会被重算 */
export const AUTO_STATUSES = ['生效中', '即将到期', '已到期'] as const;
export type AutoStatus = (typeof AUTO_STATUSES)[number];

/** 人工流转的状态：一旦进入，日期推导不再覆盖 */
export const MANUAL_STATUSES = ['续签中', '已续签', '已终止'] as const;
export type ManualStatus = (typeof MANUAL_STATUSES)[number];

export const PERFORMANCE_STATUSES = ['未开始', '履约中', '已完成', '异常'] as const;
export type PerformanceStatus = (typeof PERFORMANCE_STATUSES)[number];

export const PAYMENT_STATUSES = ['未回款', '部分回款', '已回款'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const WARNING_LEVELS = ['red', 'orange', 'yellow', 'green'] as const;
export type WarningLevel = (typeof WARNING_LEVELS)[number];

/** 预警等级 → 展示元信息（颜色为十六进制，供 sx/style 直接使用） */
export const WARNING_META: Record<
  WarningLevel,
  { label: string; color: string; bg: string; order: number }
> = {
  red:    { label: '紧急', color: '#d32f2f', bg: '#fdecea', order: 0 },
  orange: { label: '警告', color: '#ed6c02', bg: '#fff4e5', order: 1 },
  yellow: { label: '提醒', color: '#b28900', bg: '#fff8e1', order: 2 },
  green:  { label: '正常', color: '#2e7d32', bg: '#edf7ed', order: 3 },
};

export const LOG_ACTIONS = [
  '新建', '编辑', '状态变更', '删除', '续签', '导入', '导出', '待办生成', '待办完成', '待办关闭', '设置变更',
  // v2 新增：附件动作（概念名 UPLOAD_ATTACHMENT / DELETE_ATTACHMENT）
  '上传附件', '删除附件',
] as const;
export type LogAction = (typeof LOG_ACTIONS)[number];

/* ============================ 子实体 ============================ */

/** 操作日志条目 */
export interface LogEntry {
  id: string;
  /** ISO 8601 */
  timestamp: DateTimeString;
  operator: string;
  action: LogAction;
  /** 变更摘要，状态/字段变更需含"前值 → 后值" */
  detail: string;
}

/** 续签记录（框架合同的 renewalHistory 元素） */
export interface RenewalRecord {
  id: string;
  /** 本次续签操作日期 */
  renewalDate: DateString;
  /** 续签前的到期日 */
  previousExpiryDate: DateString;
  /** 续签后的新到期日 */
  newExpiryDate: DateString;
  operator: string;
  note: string;
}

/* ============================ 主实体 ============================ */

/** 框架合同（与保险公司签署） */
export interface FrameworkContract {
  /** 内部主键，crypto.randomUUID */
  id: string;
  /** 业务编号，全局唯一，形如 FW-2026-001 */
  contractNo: string;
  insurerName: string;
  /** 签约主体（我司） */
  signingEntity: string;
  contractType: ContractType;
  signDate: DateString;
  effectiveDate: DateString;
  /** 合同期限（整月） */
  termMonths: number;
  /** 到期日：默认 = calcExpiryDate(effectiveDate, termMonths) */
  expiryDate: DateString;
  /** true 表示用户手工改过到期日，此后不再被自动推算覆盖 */
  expiryDateOverridden: boolean;
  status: FrameworkStatus;
  renewalMode: RenewalMode;
  /** 提前提醒天数，默认 60 */
  remindDays: number;
  businessScope: InsuranceType[];
  contactPerson: string;
  contactPhone: string;
  remark: string;
  renewalHistory: RenewalRecord[];
  createdAt: DateTimeString;
  updatedAt: DateTimeString;
  logs: LogEntry[];
}

/** 业务合同（与客户签署，必须挂靠一个框架合同） */
export interface BusinessContract {
  id: string;
  /** 业务编号，全局唯一，形如 BZ-2026-0001 */
  contractNo: string;
  clientName: string;
  projectName: string;
  /** 关联的框架合同 contractNo（业务外键，非 id） */
  frameworkContractNo: string;
  /** 承保保险公司 */
  insurer: string;
  insuranceType: InsuranceType;
  /** 保额，单位元 */
  sumInsured: number;
  /** 保费，单位元 */
  premium: number;
  /** 佣金比例，百分数值，15 表示 15% */
  commissionRate: number;
  /** 佣金金额，默认 = calcCommission(premium, commissionRate) */
  commissionAmount: number;
  /** true 表示用户手工改过佣金金额，此后不再被自动计算覆盖 */
  commissionOverridden: boolean;
  policyNo: string;
  insuranceStart: DateString;
  /** 保险止期，业务合同的预警来源 */
  insuranceEnd: DateString;
  signDate: DateString;
  performanceStatus: PerformanceStatus;
  paymentStatus: PaymentStatus;
  status: BusinessStatus;
  /** 提前提醒天数，默认取全局设置 */
  remindDays: number;
  handler: string;
  remark: string;
  createdAt: DateTimeString;
  updatedAt: DateTimeString;
  logs: LogEntry[];
}

/* ============================ 续签待办 ============================ */

export const RENEWAL_TASK_STATUSES = ['open', 'completed', 'closed'] as const;
export type RenewalTaskStatus = (typeof RENEWAL_TASK_STATUSES)[number];

/** 续签待办：仅由框架合同生成 */
export interface RenewalTask {
  id: string;
  /** 幂等键 = `${frameworkId}::${expiryDate}` */
  key: string;
  frameworkId: string;
  /** 生成时的框架合同编号快照 */
  frameworkContractNo: string;
  /** 生成时的保险公司快照 */
  insurerName: string;
  /** 触发本待办的到期日（幂等键的一部分） */
  expiryDate: DateString;
  renewalMode: RenewalMode;
  status: RenewalTaskStatus;
  createdAt: DateTimeString;
  /** 完成/关闭时间；open 状态为 null */
  closedAt: DateTimeString | null;
  /** 关闭原因；仅 status='closed' 时非空 */
  closeReason: string;
  /** 处理人；open 状态为空串 */
  operator: string;
}

/* ============================ 合同附件 ============================ */

/** 允许上传的扩展名（小写、不含点）。UI 的 accept 与 domain 校验共用此唯一来源。 */
export const ATTACHMENT_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx'] as const;
export type AttachmentExt = (typeof ATTACHMENT_EXTS)[number];

/** 附件分类：由扩展名派生，决定预览行为（pdf=新标签 / image=内联弹层 / word=仅下载） */
export const ATTACHMENT_CATEGORIES = ['pdf', 'image', 'word'] as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

/** `<input type="file">` 的 accept 属性值，与 ATTACHMENT_EXTS 保持同步 */
export const ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.doc,.docx';

/** 附件约束常量 */
export const ATTACHMENT_LIMITS = {
  /** 单文件大小上限：10 MB */
  maxSizeBytes: 10 * 1024 * 1024,
  /** 单合同附件数：不限制（0 表示不限，仅作语义标记，不参与判断） */
  maxCountPerContract: 0,
  /** 备注长度上限 */
  maxNoteLength: 50,
} as const;

/**
 * 合同附件元数据。文件本体不在此对象内，通过 `fileId` 存放于 IndexedDB。
 * 一对多关联：ownerKind + ownerId → FrameworkContract.id / BusinessContract.id。
 */
export interface ContractAttachment {
  /** 元数据主键，UUID（newId()） */
  id: string;
  /** 文件本体在 IndexedDB 中的 key，**恒等于 `att_${id}`**，生成后永不变更 */
  fileId: string;
  /** 归属合同种类 */
  ownerKind: ContractKind;
  /** 归属合同的**内部主键 id**（非 contractNo，避免编号被改后失联） */
  ownerId: string;
  /** 上传时的合同编号快照，仅用于展示与备份可读性，不作为关联依据 */
  ownerContractNo: string;
  /** 原始文件名（含扩展名），下载时沿用 */
  fileName: string;
  /** 小写扩展名，不含点，如 'pdf' */
  fileExt: AttachmentExt;
  /** 浏览器上报的 MIME，如 'application/pdf'；可能为空串（Windows 下 docx 常为空） */
  mimeType: string;
  /** 文件大小，单位**字节** */
  size: number;
  /** 由 fileExt 派生的分类 */
  category: AttachmentCategory;
  /** 上传时间，ISO 8601 */
  uploadedAt: DateTimeString;
  /** 上传人，取 settings.defaultOperator */
  uploadedBy: string;
  /** 备注，≤ 50 字 */
  note?: string;
  /**
   * 文件本体缺失标记。**仅作为导入侧的兼容字段读入，运行期不由本字段决定 UI**；
   * UI 的「文件缺失」以 AttachmentSection 的实时探测结果为准。
   */
  missing?: boolean;
}

/** 附件字段中文名（备注编辑的差异日志用） */
export const ATTACHMENT_FIELD_LABELS: Record<string, string> = {
  fileName: '文件名', note: '备注',
};

/* ============================ 设置与根数据 ============================ */

export interface AppSettings {
  /** 我司签约主体名称，新建框架合同时的默认值 */
  signingEntity: string;
  /** 默认提前提醒天数 */
  defaultRemindDays: number;
  /** 默认操作人，用于日志留痕 */
  defaultOperator: string;
}

/** 本地存储 / JSON 备份的根结构 */
export interface AppData {
  schemaVersion: number;
  frameworkContracts: FrameworkContract[];
  businessContracts: BusinessContract[];
  renewalTasks: RenewalTask[];
  /** v2 新增：合同附件元数据（文件本体在 IndexedDB） */
  attachments: ContractAttachment[];
  settings: AppSettings;
  /** 仅导出的 JSON 文件里有该字段 */
  exportedAt?: DateTimeString;
}

/* ============================ 表单值类型 ============================ */

/** 框架合同表单值：去掉自动维护字段 */
export type FrameworkFormValues = Omit<
  FrameworkContract,
  'id' | 'createdAt' | 'updatedAt' | 'logs' | 'renewalHistory' | 'status'
>;

/** 业务合同表单值：去掉自动维护字段 */
export type BusinessFormValues = Omit<
  BusinessContract,
  'id' | 'createdAt' | 'updatedAt' | 'logs' | 'status'
>;

/* ============================ 筛选条件 ============================ */

export interface FrameworkFilter {
  /** 模糊匹配：合同编号 / 保险公司 / 对接人 */
  keyword: string;
  status: FrameworkStatus | '';
  insurerName: string;
  renewalMode: RenewalMode | '';
  /** 到期日区间起（含） */
  expiryFrom: DateString | '';
  /** 到期日区间止（含） */
  expiryTo: DateString | '';
}

export interface BusinessFilter {
  /** 模糊匹配：合同编号 / 客户 / 项目 / 保单号 */
  keyword: string;
  status: BusinessStatus | '';
  clientName: string;
  insuranceType: InsuranceType | '';
  performanceStatus: PerformanceStatus | '';
  paymentStatus: PaymentStatus | '';
  frameworkContractNo: string;
}

export const EMPTY_FRAMEWORK_FILTER: FrameworkFilter = {
  keyword: '', status: '', insurerName: '', renewalMode: '', expiryFrom: '', expiryTo: '',
};

export const EMPTY_BUSINESS_FILTER: BusinessFilter = {
  keyword: '', status: '', clientName: '', insuranceType: '',
  performanceStatus: '', paymentStatus: '', frameworkContractNo: '',
};

/* ============================ 派生视图模型 ============================ */

/** 仪表盘预警清单的一行 */
export interface WarningItem {
  /** = `${kind}:${contractId}` */
  id: string;
  kind: ContractKind;
  contractId: string;
  contractNo: string;
  /** 框架=保险公司名；业务=客户名·项目名 */
  title: string;
  /** 框架=expiryDate；业务=insuranceEnd */
  targetDate: DateString;
  daysLeft: number;
  level: WarningLevel;
  status: ContractStatus;
}

export interface DashboardStats {
  frameworkTotal: number;
  /** 框架合同中 0 <= daysLeft <= 30 的数量（不含已终止/已续签） */
  frameworkExpiring30: number;
  businessTotal: number;
  /** 在保（生效中 + 即将到期）业务合同的保费合计 */
  activePremiumTotal: number;
  /** 在保业务合同的佣金合计 */
  commissionTotal: number;
  /** status='open' 的续签待办数 */
  openRenewalTaskCount: number;
}

export interface RelationSummary {
  count: number;
  premiumTotal: number;
  commissionTotal: number;
  sumInsuredTotal: number;
}

/* ============================ 校验与导入 ============================ */

export interface FieldError {
  /** 字段英文名，用于表单定位 */
  field: string;
  /** 中文错误提示 */
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: FieldError[];
}

export interface ImportResult {
  ok: boolean;
  /** 中文错误信息列表 */
  errors: string[];
  /** 校验通过时的数据，否则为 null */
  data: AppData | null;
  /** 解析出的条目数概览，用于确认弹窗展示 */
  stats: { frameworks: number; businesses: number; renewalTasks: number; attachments: number };
}

/* ============================ 默认值 ============================ */

export const DEFAULTS = {
  signingEntity: 'XX保险经纪有限公司',
  defaultRemindDays: 60,
  defaultOperator: '管理员',
  termMonths: 12,
  commissionRate: 15,
  contractType: '框架合作协议' as ContractType,
  renewalMode: '自动续签' as RenewalMode,
  insuranceType: '车险' as InsuranceType,
  performanceStatus: '未开始' as PerformanceStatus,
  paymentStatus: '未回款' as PaymentStatus,
  /** 预警阈值 */
  redDays: 7,
  orangeDays: 30,
  /** 列表默认每页条数 */
  pageSize: 10,
} as const;

/* ============================ 字段中文名（日志差异用） ============================ */

export const FRAMEWORK_FIELD_LABELS: Record<string, string> = {
  contractNo: '合同编号', insurerName: '保险公司名称', signingEntity: '签约主体',
  contractType: '合同类型', signDate: '签订日期', effectiveDate: '生效日期',
  termMonths: '合同期限(月)', expiryDate: '到期日', expiryDateOverridden: '手工覆盖到期日', status: '状态',
  renewalMode: '续签方式', remindDays: '提前提醒天数', businessScope: '业务范围',
  contactPerson: '对接人', contactPhone: '联系方式', remark: '备注',
};

export const BUSINESS_FIELD_LABELS: Record<string, string> = {
  contractNo: '合同编号', clientName: '客户名称', projectName: '项目名称',
  frameworkContractNo: '关联框架合同', insurer: '承保保险公司', insuranceType: '险种',
  sumInsured: '保额', premium: '保费', commissionRate: '佣金比例',
  commissionAmount: '佣金金额', commissionOverridden: '手工覆盖佣金', policyNo: '保单号', insuranceStart: '保险起期',
  insuranceEnd: '保险止期', signDate: '签订日期', performanceStatus: '履约状态',
  paymentStatus: '回款状态', status: '状态', remindDays: '提前提醒天数',
  handler: '经办人', remark: '备注',
};
