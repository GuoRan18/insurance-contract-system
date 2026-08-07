/**
 * 合同附件领域模块（纯函数）。
 * 职责：文件校验、分类派生、大小格式化、元数据工厂、按合同筛选、日志文案、备份合并去重。
 * 约束：零 React / 零浏览器 API —— **不接收浏览器文件对象，只接收 { name, size, type } 纯数据结构**；不抛异常。
 */
import { nowIso } from '@/domain/dateUtils';
import { newId } from '@/utils/id';
import type {
  AttachmentCategory,
  AttachmentExt,
  ContractAttachment,
  ContractKind,
  DateTimeString,
} from '@/types/contract';
import { ATTACHMENT_EXTS, ATTACHMENT_LIMITS, DEFAULTS } from '@/types/contract';

/* ============================ 桥接结构 ============================ */

/**
 * domain 与浏览器文件对象之间的**唯一桥接结构**。
 * 调用方（状态层）负责拆解为 `{ name, size, type }` 后传入，领域层永不感知浏览器类型。
 */
export interface AttachmentFileInput {
  /** 原始文件名（含扩展名） */
  name: string;
  /** 字节数 */
  size: number;
  /** 浏览器上报的 MIME，可能为空串 */
  type: string;
}

/** 归属合同引用 */
export interface AttachmentOwnerRef {
  kind: ContractKind;
  /** 合同**内部主键 id** */
  id: string;
  /** 合同编号快照 */
  contractNo: string;
}

/** 校验参数注入（便于单测覆盖不同阈值） */
export interface ValidateAttachmentOptions {
  /** 单文件大小上限，默认 ATTACHMENT_LIMITS.maxSizeBytes */
  maxSizeBytes?: number;
  /** 允许的扩展名白名单，默认 ATTACHMENT_EXTS */
  allowedExts?: readonly string[];
}

/** 支持类型的中文提示片段（错误文案唯一来源，与 ATTACHMENT_EXTS 同步） */
const SUPPORTED_HINT = `仅支持 PDF/图片/Word（${ATTACHMENT_EXTS.join('、')}）`;

/* ============================ 基础派生 ============================ */

/**
 * 取小写扩展名，不含点。
 * 无点 / 点在首位 / 点在末位 一律返回空串；`'a.b.PDF'` → `'pdf'`。
 */
export function fileExtOf(fileName: string): string {
  if (typeof fileName !== 'string') return '';
  const name = fileName.trim();
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).trim().toLowerCase();
}

/**
 * 扩展名 → 附件分类。无法识别时返回 null。
 */
export function attachmentCategoryOf(ext: string): AttachmentCategory | null {
  const key = typeof ext === 'string' ? ext.trim().toLowerCase() : '';
  if (key === 'pdf') return 'pdf';
  if (key === 'png' || key === 'jpg' || key === 'jpeg') return 'image';
  if (key === 'doc' || key === 'docx') return 'word';
  return null;
}

/** 去掉小数末尾多余的 0 与孤立小数点（'10.0' → '10'，'2.30' → '2.3'） */
function trimZeros(text: string): string {
  if (!text.includes('.')) return text;
  return text.replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * 人类可读体积。
 * `<1KB` → `'860 B'`；`<1MB` → 整数 KB；`<1GB` → 1 位小数 MB；`≥1GB` → 2 位小数 GB；
 * 非有限数 / 负数 / 0 → `'0 B'`。
 */
export function formatFileSize(bytes: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  if (bytes < KB) return `${Math.round(bytes)} B`;
  if (bytes < MB) return `${Math.round(bytes / KB)} KB`;
  if (bytes < GB) return `${trimZeros((bytes / MB).toFixed(1))} MB`;
  return `${trimZeros((bytes / GB).toFixed(2))} GB`;
}

/* ============================ 核心校验 ============================ */

/**
 * 附件校验。通过返回 `null`，不通过返回**中文原因**字符串。
 * 判定顺序即优先级：文件名 → 扩展名可识别 → 扩展名白名单 → 体积非空 → 体积上限。
 * **MIME 不参与拦截**（Windows 下 docx 常上报空串），扩展名是唯一权威判据。
 */
export function validateAttachmentFile(
  input: AttachmentFileInput,
  opts: ValidateAttachmentOptions = {},
): string | null {
  const maxSizeBytes = typeof opts.maxSizeBytes === 'number' && Number.isFinite(opts.maxSizeBytes)
    ? opts.maxSizeBytes
    : ATTACHMENT_LIMITS.maxSizeBytes;
  const allowedExts = opts.allowedExts ?? ATTACHMENT_EXTS;

  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (name === '') return '文件名为空，无法上传';

  const ext = fileExtOf(name);
  if (ext === '') return `无法识别文件扩展名，${SUPPORTED_HINT}`;

  if (!allowedExts.includes(ext)) return `不支持的文件类型：.${ext}，${SUPPORTED_HINT}`;

  const size = typeof input?.size === 'number' ? input.size : Number.NaN;
  if (!Number.isFinite(size) || size <= 0) return '文件内容为空，无法上传';

  if (size > maxSizeBytes) {
    return `文件大小 ${formatFileSize(size)} 超过 ${formatFileSize(maxSizeBytes)} 上限，请压缩后再上传`;
  }
  return null;
}

/* ============================ 工厂 ============================ */

/**
 * 生成文件本体在 IndexedDB 中的 key。**全项目唯一生成入口，禁止在别处手写拼接。**
 */
export function makeFileId(attachmentId: string): string {
  return `att_${attachmentId}`;
}

/**
 * 附件元数据工厂。**调用前必须已通过 `validateAttachmentFile`**；
 * 派生失败时兜底为 `fileExt='pdf'`，不抛异常。
 */
export function createAttachment(
  input: AttachmentFileInput,
  owner: AttachmentOwnerRef,
  uploadedBy: string,
  now: DateTimeString = nowIso(),
  note = '',
): ContractAttachment {
  const id = newId();
  const fileName = typeof input?.name === 'string' ? input.name.trim() : '';
  const rawExt = fileExtOf(fileName);
  const fileExt = (ATTACHMENT_EXTS.includes(rawExt as AttachmentExt) ? rawExt : 'pdf') as AttachmentExt;
  const size = typeof input?.size === 'number' && Number.isFinite(input.size) && input.size > 0
    ? input.size
    : 0;
  const who = typeof uploadedBy === 'string' && uploadedBy.trim() !== ''
    ? uploadedBy.trim()
    : DEFAULTS.defaultOperator;
  const trimmedNote = typeof note === 'string' ? note.trim().slice(0, ATTACHMENT_LIMITS.maxNoteLength) : '';

  return {
    id,
    fileId: makeFileId(id),
    ownerKind: owner.kind,
    ownerId: typeof owner.id === 'string' ? owner.id : '',
    ownerContractNo: typeof owner.contractNo === 'string' ? owner.contractNo : '',
    fileName,
    fileExt,
    mimeType: typeof input?.type === 'string' ? input.type : '',
    size,
    category: attachmentCategoryOf(fileExt) ?? 'pdf',
    uploadedAt: now,
    uploadedBy: who,
    note: trimmedNote,
  };
}

/* ============================ 筛选与统计 ============================ */

/**
 * 取某合同的附件，**已按 `uploadedAt` 倒序**（相同则按 id 升序保证稳定）。
 * 返回新数组，不修改入参。
 */
export function attachmentsOf(
  list: ContractAttachment[],
  ownerKind: ContractKind,
  ownerId: string,
): ContractAttachment[] {
  if (!Array.isArray(list) || typeof ownerId !== 'string' || ownerId === '') return [];
  return list
    .filter((a) => a.ownerKind === ownerKind && a.ownerId === ownerId)
    .sort((a, b) => {
      if (a.uploadedAt === b.uploadedAt) {
        if (a.id === b.id) return 0;
        return a.id < b.id ? -1 : 1;
      }
      return a.uploadedAt < b.uploadedAt ? 1 : -1;
    });
}

/** 某合同的附件条数 */
export function countAttachments(
  list: ContractAttachment[],
  ownerKind: ContractKind,
  ownerId: string,
): number {
  return attachmentsOf(list, ownerKind, ownerId).length;
}

/**
 * 批量计数，key = `` `${ownerKind}:${ownerId}` ``（列表页角标用，避免 N² 遍历）。
 */
export function attachmentCountMap(list: ContractAttachment[]): Record<string, number> {
  const map: Record<string, number> = {};
  if (!Array.isArray(list)) return map;
  for (const a of list) {
    if (typeof a?.ownerId !== 'string' || a.ownerId === '') continue;
    const key = `${a.ownerKind}:${a.ownerId}`;
    map[key] = (map[key] ?? 0) + 1;
  }
  return map;
}

/** 体积合计（字节） */
export function totalAttachmentSize(list: ContractAttachment[]): number {
  if (!Array.isArray(list)) return 0;
  return list.reduce((sum, a) => sum + (Number.isFinite(a.size) ? a.size : 0), 0);
}

/**
 * 找出归属合同已不存在的孤儿元数据。
 */
export function orphanAttachments(
  list: ContractAttachment[],
  frameworkIds: string[],
  businessIds: string[],
): ContractAttachment[] {
  if (!Array.isArray(list)) return [];
  const fw = new Set(frameworkIds);
  const bz = new Set(businessIds);
  return list.filter((a) => (a.ownerKind === 'framework' ? !fw.has(a.ownerId) : !bz.has(a.ownerId)));
}

/* ============================ 日志文案 ============================ */

/** 上传日志文案（唯一来源，UI 不得自行拼接） */
export function uploadLogDetail(a: ContractAttachment): string {
  return `上传附件：${a.fileName}（${formatFileSize(a.size)}）`;
}

/** 删除日志文案（唯一来源，UI 不得自行拼接） */
export function deleteLogDetail(a: ContractAttachment): string {
  return `删除附件：${a.fileName}`;
}

/** 备注变更日志文案；无变化返回空串 */
export function noteLogDetail(prev: string, next: string): string {
  const before = typeof prev === 'string' ? prev : '';
  const after = typeof next === 'string' ? next : '';
  if (before === after) return '';
  return `附件备注: ${before || '(空)'} → ${after || '(空)'}`;
}

/* ============================ 备份合并 ============================ */

/**
 * 按 `fileId` 去重合并，**冲突保留导入方**。`fileId` 为空串的脏条目直接丢弃。
 * 返回新数组，不修改入参。
 */
export function mergeAttachments(
  current: ContractAttachment[],
  imported: ContractAttachment[],
): ContractAttachment[] {
  const map = new Map<string, ContractAttachment>();
  for (const a of Array.isArray(current) ? current : []) {
    if (typeof a?.fileId === 'string' && a.fileId !== '') map.set(a.fileId, a);
  }
  for (const a of Array.isArray(imported) ? imported : []) {
    if (typeof a?.fileId === 'string' && a.fileId !== '') map.set(a.fileId, a);
  }
  return Array.from(map.values());
}
