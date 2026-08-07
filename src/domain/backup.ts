/**
 * 备份与迁移领域模块（纯函数）。
 * 职责：空数据构造、JSON 序列化、导入解析与校验、旧数据容错补齐、导入合并策略。
 * 约束：零 React / 零浏览器 API；`migrateAppData` 与 `parseAppData` **绝不抛异常**。
 */
import { attachmentCategoryOf, fileExtOf, makeFileId, mergeAttachments } from '@/domain/attachment';
import { nowIso } from '@/domain/dateUtils';
import { renewalTaskKey } from '@/domain/renewal';
import type {
  AppData,
  AppSettings,
  BusinessContract,
  ContractAttachment,
  ContractKind,
  FrameworkContract,
  ImportResult,
  LogEntry,
  RenewalRecord,
  RenewalTask,
} from '@/types/contract';
import { DEFAULTS, SCHEMA_VERSION } from '@/types/contract';

/**
 * 备份文件中携带的附件本体条目（P1「导出包含附件文件」用）。
 * `base64` 不含 `data:` 前缀；本模块只处理字符串，不做任何二进制转换。
 */
export interface AttachmentBody {
  fileId: string;
  base64: string;
  mimeType: string;
}

/** 收集错误的上限，避免超长错误列表 */
const MAX_ERRORS = 20;

/** 安全取对象（非对象返回空对象） */
function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** 安全取数组 */
function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** 安全取字符串 */
function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/** 安全取数字 */
function asNumber(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** 安全取布尔 */
function asBoolean(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** 容错还原日志数组 */
function migrateLogs(v: unknown): LogEntry[] {
  return asArray(v).map((raw, index) => {
    const r = asRecord(raw);
    return {
      id: asString(r.id, `log-${index}`),
      timestamp: asString(r.timestamp),
      operator: asString(r.operator, DEFAULTS.defaultOperator),
      action: (asString(r.action, '编辑') as LogEntry['action']),
      detail: asString(r.detail),
    };
  });
}

/** 容错还原续签历史 */
function migrateRenewalHistory(v: unknown): RenewalRecord[] {
  return asArray(v).map((raw, index) => {
    const r = asRecord(raw);
    return {
      id: asString(r.id, `renewal-${index}`),
      renewalDate: asString(r.renewalDate),
      previousExpiryDate: asString(r.previousExpiryDate),
      newExpiryDate: asString(r.newExpiryDate),
      operator: asString(r.operator, DEFAULTS.defaultOperator),
      note: asString(r.note),
    };
  });
}

/** 容错还原单份框架合同 */
function migrateFramework(raw: unknown, index: number): FrameworkContract {
  const r = asRecord(raw);
  const scope = asArray(r.businessScope).filter((x): x is string => typeof x === 'string');
  return {
    id: asString(r.id, `fw-${index}`),
    contractNo: asString(r.contractNo),
    insurerName: asString(r.insurerName),
    signingEntity: asString(r.signingEntity, DEFAULTS.signingEntity),
    contractType: (asString(r.contractType, DEFAULTS.contractType) as FrameworkContract['contractType']),
    signDate: asString(r.signDate),
    effectiveDate: asString(r.effectiveDate),
    termMonths: asNumber(r.termMonths, DEFAULTS.termMonths),
    expiryDate: asString(r.expiryDate),
    expiryDateOverridden: asBoolean(r.expiryDateOverridden, false),
    status: (asString(r.status, '生效中') as FrameworkContract['status']),
    renewalMode: (asString(r.renewalMode, DEFAULTS.renewalMode) as FrameworkContract['renewalMode']),
    remindDays: asNumber(r.remindDays, DEFAULTS.defaultRemindDays),
    businessScope: scope as FrameworkContract['businessScope'],
    contactPerson: asString(r.contactPerson),
    contactPhone: asString(r.contactPhone),
    remark: asString(r.remark),
    renewalHistory: migrateRenewalHistory(r.renewalHistory),
    createdAt: asString(r.createdAt),
    updatedAt: asString(r.updatedAt),
    logs: migrateLogs(r.logs),
  };
}

/** 容错还原单份业务合同 */
function migrateBusiness(raw: unknown, index: number): BusinessContract {
  const r = asRecord(raw);
  return {
    id: asString(r.id, `bz-${index}`),
    contractNo: asString(r.contractNo),
    clientName: asString(r.clientName),
    projectName: asString(r.projectName),
    frameworkContractNo: asString(r.frameworkContractNo),
    insurer: asString(r.insurer),
    insuranceType: (asString(r.insuranceType, DEFAULTS.insuranceType) as BusinessContract['insuranceType']),
    sumInsured: asNumber(r.sumInsured, 0),
    premium: asNumber(r.premium, 0),
    commissionRate: asNumber(r.commissionRate, DEFAULTS.commissionRate),
    commissionAmount: asNumber(r.commissionAmount, 0),
    commissionOverridden: asBoolean(r.commissionOverridden, false),
    policyNo: asString(r.policyNo),
    insuranceStart: asString(r.insuranceStart),
    insuranceEnd: asString(r.insuranceEnd),
    signDate: asString(r.signDate),
    performanceStatus: (asString(r.performanceStatus, DEFAULTS.performanceStatus) as BusinessContract['performanceStatus']),
    paymentStatus: (asString(r.paymentStatus, DEFAULTS.paymentStatus) as BusinessContract['paymentStatus']),
    status: (asString(r.status, '生效中') as BusinessContract['status']),
    remindDays: asNumber(r.remindDays, DEFAULTS.defaultRemindDays),
    handler: asString(r.handler),
    remark: asString(r.remark),
    createdAt: asString(r.createdAt),
    updatedAt: asString(r.updatedAt),
    logs: migrateLogs(r.logs),
  };
}

/** 容错还原单条续签待办 */
function migrateTask(raw: unknown, index: number): RenewalTask {
  const r = asRecord(raw);
  const frameworkId = asString(r.frameworkId, `fw-${index}`);
  const expiryDate = asString(r.expiryDate);
  const status = asString(r.status, 'open');
  return {
    id: asString(r.id, `task-${index}`),
    key: asString(r.key) === '' ? renewalTaskKey(frameworkId, expiryDate) : asString(r.key),
    frameworkId,
    frameworkContractNo: asString(r.frameworkContractNo),
    insurerName: asString(r.insurerName),
    expiryDate,
    renewalMode: (asString(r.renewalMode, DEFAULTS.renewalMode) as RenewalTask['renewalMode']),
    status: (status === 'completed' || status === 'closed' ? status : 'open') as RenewalTask['status'],
    createdAt: asString(r.createdAt),
    closedAt: typeof r.closedAt === 'string' && r.closedAt !== '' ? r.closedAt : null,
    closeReason: asString(r.closeReason),
    operator: asString(r.operator),
  };
}

/**
 * 容错还原单条附件元数据。
 * 兼容外部 JSON 的旧字段名：`fileSize` → `size`、`remark` → `note`；缺 `fileId` 时按 id 补齐。
 */
function migrateAttachment(raw: unknown, index: number): ContractAttachment {
  const r = asRecord(raw);
  const id = asString(r.id, `att-${index}`);
  const fileName = asString(r.fileName);
  const ext = fileExtOf(fileName);
  const fileExt = asString(r.fileExt, ext) || 'pdf';
  const kind: ContractKind = asString(r.ownerKind) === 'business' ? 'business' : 'framework';
  const fileId = asString(r.fileId);
  return {
    id,
    fileId: fileId === '' ? makeFileId(id) : fileId,
    ownerKind: kind,
    ownerId: asString(r.ownerId),
    ownerContractNo: asString(r.ownerContractNo),
    fileName,
    fileExt: fileExt as ContractAttachment['fileExt'],
    mimeType: asString(r.mimeType),
    // 兼容 PRD 的 fileSize 命名
    size: asNumber(r.size, asNumber(r.fileSize, 0)),
    category: attachmentCategoryOf(fileExt) ?? 'pdf',
    uploadedAt: asString(r.uploadedAt),
    uploadedBy: asString(r.uploadedBy, DEFAULTS.defaultOperator) || DEFAULTS.defaultOperator,
    // 兼容 PRD 的 remark 命名
    note: asString(r.note, asString(r.remark)),
    missing: asBoolean(r.missing, false),
  };
}

/** 丢弃无法定位归属的脏条目（不阻断导入） */
function isUsableAttachment(a: ContractAttachment): boolean {
  const usable = a.ownerId !== '' && a.fileName !== '' && a.fileId !== '';
  if (!usable) console.warn('[backup] 已跳过一条不完整的附件元数据：', a.id);
  return usable;
}

/**
 * 从备份原文中提取附件本体（P1「导入还原附件文件」用）。
 * 仅识别 `attachments[].dataBase64` 字段；无该字段时返回空数组。**不抛异常。**
 */
export function extractAttachmentBodies(rawText: string): AttachmentBody[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  const root = asRecord(parsed);
  const bodies: AttachmentBody[] = [];
  for (const [index, raw] of asArray(root.attachments).entries()) {
    const r = asRecord(raw);
    const base64 = asString(r.dataBase64);
    if (base64 === '') continue;
    const id = asString(r.id, `att-${index}`);
    const fileId = asString(r.fileId) === '' ? makeFileId(id) : asString(r.fileId);
    bodies.push({ fileId, base64, mimeType: asString(r.mimeType) });
  }
  return bodies;
}

/** 容错还原设置 */
function migrateSettings(raw: unknown): AppSettings {
  const r = asRecord(raw);
  return {
    signingEntity: asString(r.signingEntity, DEFAULTS.signingEntity) || DEFAULTS.signingEntity,
    defaultRemindDays: asNumber(r.defaultRemindDays, DEFAULTS.defaultRemindDays),
    defaultOperator: asString(r.defaultOperator, DEFAULTS.defaultOperator) || DEFAULTS.defaultOperator,
  };
}

/**
 * 构造一份全新的空数据。
 */
export function createEmptyAppData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    frameworkContracts: [],
    businessContracts: [],
    renewalTasks: [],
    attachments: [],
    settings: {
      signingEntity: DEFAULTS.signingEntity,
      defaultRemindDays: DEFAULTS.defaultRemindDays,
      defaultOperator: DEFAULTS.defaultOperator,
    },
  };
}

/**
 * 序列化为可导出的 JSON 文本（带 `exportedAt` 时间戳）。
 */
export function serializeAppData(data: AppData): string {
  return JSON.stringify(
    { ...data, schemaVersion: SCHEMA_VERSION, exportedAt: nowIso() },
    null,
    2,
  );
}

/**
 * 兼容旧版本/缺字段的容错补齐。**本函数不抛异常**，任何异常输入都会得到一份结构完整的 AppData。
 */
export function migrateAppData(raw: unknown): AppData {
  const root = asRecord(raw);
  return {
    schemaVersion: SCHEMA_VERSION,
    frameworkContracts: asArray(root.frameworkContracts).map(migrateFramework),
    businessContracts: asArray(root.businessContracts).map(migrateBusiness),
    renewalTasks: asArray(root.renewalTasks).map(migrateTask),
    // v1 数据无该字段 → asArray 返回 [] → 天然兜底，不报错
    attachments: asArray(root.attachments).map(migrateAttachment).filter(isUsableAttachment),
    settings: migrateSettings(root.settings),
  };
}

/**
 * 解析并校验导入文本。失败信息通过 `ImportResult.errors` 返回，不抛异常。
 */
export function parseAppData(rawText: string): ImportResult {
  const emptyStats = { frameworks: 0, businesses: 0, renewalTasks: 0, attachments: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errors: ['文件不是合法的 JSON 格式'], data: null, stats: emptyStats };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, errors: ['备份文件的根节点必须是对象'], data: null, stats: emptyStats };
  }

  const root = parsed as Record<string, unknown>;
  const errors: string[] = [];
  // 注意：attachments **不列入必需字段**，保证 v1 备份（无该字段）导入不报错
  for (const field of ['frameworkContracts', 'businessContracts', 'renewalTasks'] as const) {
    if (!Array.isArray(root[field])) errors.push(`缺少 ${field} 字段`);
  }
  if (errors.length > 0) {
    return { ok: false, errors, data: null, stats: emptyStats };
  }

  const frameworks = root.frameworkContracts as unknown[];
  const businesses = root.businessContracts as unknown[];
  const tasks = root.renewalTasks as unknown[];

  const frameworkNos = new Set<string>();
  frameworks.forEach((item, index) => {
    if (errors.length >= MAX_ERRORS) return;
    const r = asRecord(item);
    const id = asString(r.id).trim();
    const no = asString(r.contractNo).trim();
    if (id === '') errors.push(`第 ${index + 1} 条框架合同缺少 id`);
    if (no === '') {
      errors.push(`第 ${index + 1} 条框架合同缺少合同编号`);
      return;
    }
    if (frameworkNos.has(no)) errors.push(`框架合同编号重复：${no}`);
    frameworkNos.add(no);
  });

  const businessNos = new Set<string>();
  businesses.forEach((item, index) => {
    if (errors.length >= MAX_ERRORS) return;
    const r = asRecord(item);
    const id = asString(r.id).trim();
    const no = asString(r.contractNo).trim();
    if (id === '') errors.push(`第 ${index + 1} 条业务合同缺少 id`);
    if (no === '') {
      errors.push(`第 ${index + 1} 条业务合同缺少合同编号`);
      return;
    }
    if (businessNos.has(no)) errors.push(`业务合同编号重复：${no}`);
    businessNos.add(no);
  });

  const stats = {
    frameworks: frameworks.length,
    businesses: businesses.length,
    renewalTasks: tasks.length,
    // 附件脏条目不进 errors（不阻断整份导入），由 migrateAppData 静默丢弃
    attachments: Array.isArray(root.attachments) ? root.attachments.length : 0,
  };

  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, MAX_ERRORS), data: null, stats };
  }
  return { ok: true, errors: [], data: migrateAppData(root), stats };
}

/**
 * 导入落库策略。
 * - `replace`：整体替换（含 settings）
 * - `merge`：按 `contractNo` 去重（同编号以导入数据为准），待办按 `key` 去重，附件按 `fileId` 去重
 */
export function mergeImported(
  current: AppData,
  imported: AppData,
  mode: 'replace' | 'merge',
): AppData {
  if (mode === 'replace') {
    return {
      schemaVersion: SCHEMA_VERSION,
      frameworkContracts: [...imported.frameworkContracts],
      businessContracts: [...imported.businessContracts],
      renewalTasks: [...imported.renewalTasks],
      attachments: [...imported.attachments],
      settings: { ...imported.settings },
    };
  }

  const frameworkMap = new Map<string, FrameworkContract>();
  for (const f of current.frameworkContracts) frameworkMap.set(f.contractNo, f);
  for (const f of imported.frameworkContracts) frameworkMap.set(f.contractNo, f);

  const businessMap = new Map<string, BusinessContract>();
  for (const b of current.businessContracts) businessMap.set(b.contractNo, b);
  for (const b of imported.businessContracts) businessMap.set(b.contractNo, b);

  const taskMap = new Map<string, RenewalTask>();
  for (const t of current.renewalTasks) taskMap.set(t.key, t);
  for (const t of imported.renewalTasks) taskMap.set(t.key, t);

  return {
    schemaVersion: SCHEMA_VERSION,
    frameworkContracts: Array.from(frameworkMap.values()),
    businessContracts: Array.from(businessMap.values()),
    renewalTasks: Array.from(taskMap.values()),
    // 按 fileId 去重，冲突保留导入方
    attachments: mergeAttachments(current.attachments, imported.attachments),
    settings: { ...current.settings },
  };
}
