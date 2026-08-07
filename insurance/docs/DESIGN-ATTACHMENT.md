# 增量设计：合同文件附件上传 — 系统设计与任务分解（DESIGN-ATTACHMENT.md）

> 文档版本：v1.0 ｜ 作者：高见远（架构师）
> 上游输入：`docs/PRD-ATTACHMENT.md` v1.0（FR-ATT-001 ~ FR-ATT-023）
> 基线契约：`docs/DESIGN.md` v1.0（本文只描述**增量**，未提及部分一律沿用基线，不得改动）
> 交付对象：寇豆码（工程师）、QA（Vitest）
> **本文档为实现契约：文件路径、导出符号、函数签名、执行顺序一律以本文为准，工程师不得自行改名或调序。**

---

## 0. 增量总览

| 项 | 内容 |
|---|---|
| 新增能力 | 框架 / 业务两类合同详情弹窗内挂载附件（PDF / 图片 / Word），支持上传 · 预览 · 下载 · 删除 |
| 新增文件 | **3 个**：`src/domain/attachment.ts`、`src/storage/attachmentStorage.ts`、`src/components/AttachmentSection.tsx` |
| 修改文件 | **9 个**：types / backup / appReducer / AppProvider / ContractDetailDialog / utils.file / demoData / factories(测试) / 3 个页面（P1） |
| 新增依赖 | **0 个**（图标取自已装 `@mui/icons-material`；PDF 交浏览器原生；无 pdf.js / mammoth / file-saver / react-dropzone） |
| 存储 | 元数据 → `AppData.attachments`（localStorage，同步）；文件本体 → **IndexedDB**（异步，封装在 storage 新文件） |
| Schema | `SCHEMA_VERSION` **1 → 2**；`migrateAppData` 对 v1（无 `attachments` 字段）补 `[]`，绝不抛异常 |

### 0.1 增量分层图（灰色=既有，绿色=新增，橙色=修改）

```mermaid
flowchart TB
    subgraph L1["① UI 层"]
        CDD["ContractDetailDialog.tsx（改）<br/>注入附件区，ownerKind 由 kind 决定"]
        ATS["AttachmentSection.tsx（新）<br/>上传 · 列表 · 预览 · 下载 · 删除"]
        CDD --> ATS
    end

    subgraph L2["② 状态层"]
        HK["AppProvider.tsx（改）<br/>useAttachments(ownerKind, ownerId)"]
        RD["appReducer.ts（改）<br/>ADD/UPDATE/REMOVE_ATTACHMENT<br/>REMOVE_ATTACHMENTS_BY_OWNER<br/>APPEND_CONTRACT_LOG"]
        HK --> RD
    end

    subgraph L3["③ 领域层（纯函数 · 零浏览器 API）"]
        DA["domain/attachment.ts（新）<br/>validateAttachmentFile · createAttachment<br/>attachmentsOf · formatFileSize · mergeAttachments"]
        DB["domain/backup.ts（改）<br/>attachments 纳入 空数据/迁移/序列化/合并"]
    end

    subgraph L4["④ 持久化层"]
        AS["storage/appStorage.ts（不变）<br/>localStorage：元数据"]
        AT["storage/attachmentStorage.ts（新）<br/>IndexedDB：文件本体 Blob"]
        LS[("localStorage<br/>icms:appData")]
        IDB[("IndexedDB<br/>icms:attachments / files")]
        AS --> LS
        AT --> IDB
    end

    UT["utils/file.ts（改）<br/>downloadBlob · openBlobInNewTab"]
    T["types/contract.ts（改）<br/>ContractAttachment · SCHEMA_VERSION=2<br/>LOG_ACTIONS + 上传附件/删除附件"]

    ATS -->|"hook 调用"| HK
    ATS -.->|"只读：格式化 · 派生"| DA
    ATS -.-> UT
    HK -->|"编排：先本体后元数据"| AT
    HK -->|"构造元数据 · 校验"| DA
    L3 -.-> T
    L2 -.-> T
    L1 -.-> T

    style DA fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    style AT fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    style ATS fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    style DB fill:#fff3e0,stroke:#ef6c00
    style RD fill:#fff3e0,stroke:#ef6c00
    style HK fill:#fff3e0,stroke:#ef6c00
    style CDD fill:#fff3e0,stroke:#ef6c00
    style T fill:#e3f2fd,stroke:#1565c0
```

### 0.2 增量必须遵守的既有铁律（逐条落地方式）

| 铁律 | 本增量的落地方式 |
|---|---|
| `src/domain/**`、`src/types/**` 禁止 react / @mui / window / document / localStorage / IndexedDB，唯一外部依赖 dayjs | `domain/attachment.ts` **只接收 `{ name, size, type }` 纯数据结构，不接收 `File`/`Blob`**；不 import dayjs 之外任何包（仅 import `@/domain/dateUtils` 的 `nowIso` 与 `@/utils/id` 的 `newId`，与既有 `contractOps.ts` 的做法完全一致） |
| storage 层是唯一可碰浏览器存储的层 | IndexedDB 全部封装在 `src/storage/attachmentStorage.ts`；`appStorage.ts` 继续独占 localStorage，**两文件互不 import** |
| 组件只通过 hook 与外界交互，不直接 import storage | `AttachmentSection.tsx` 只用 `useAttachments()` / `useToast()`；**禁止**在组件内 import `@/storage/attachmentStorage` |
| reducer 只做数据装配 | 新增的 5 个 action 全部是数组增删改与日志追加，校验/构造在 dispatch 之前由 `domain/attachment.ts` 完成 |
| 破坏性操作走 `ConfirmDialog` 二次确认 | 删除附件使用现有 `ConfirmDialog`（`severity="error"`，`requireReason={false}`），标题「删除附件」，正文含**具体文件名** |
| 详情弹窗框架/业务共用 | `AttachmentSection` 只吃 `{ ownerKind, ownerId }` 两个 props，**两类合同 UI 完全同一套代码路径** |

---

## 1. 数据模型增量

### 1.1 `src/types/contract.ts` 增量代码（一字不差可用）

> 只列**新增/修改**片段，其余内容保持不变。

**① 改：版本号 1 → 2**

```ts
/**
 * 数据结构版本号，用于 localStorage / JSON 备份的迁移判断。
 * v1 → v2：新增 AppData.attachments（合同附件元数据）。
 * 迁移策略：v1 数据（无 attachments 字段）由 migrateAppData 补 []，不报错。
 */
export const SCHEMA_VERSION = 2;
```

**② 改：`LOG_ACTIONS` 扩展两个动作**

> 现有 `LogAction` 是中文字面量联合类型（`(typeof LOG_ACTIONS)[number]`），因此新动作值也必须是中文，与既有风格一致。
> 需求中的 `UPLOAD_ATTACHMENT` / `DELETE_ATTACHMENT` 为**概念名**，落到代码即下表两个中文值。

| 概念名 | 实际枚举值 | 用途 |
|---|---|---|
| `UPLOAD_ATTACHMENT` | `'上传附件'` | 上传成功后写入所属合同 `logs` |
| `DELETE_ATTACHMENT` | `'删除附件'` | 删除附件后写入所属合同 `logs` |

```ts
export const LOG_ACTIONS = [
  '新建', '编辑', '状态变更', '删除', '续签', '导入', '导出',
  '待办生成', '待办完成', '待办关闭', '设置变更',
  '上传附件', '删除附件',          // ← v2 新增
] as const;
export type LogAction = (typeof LOG_ACTIONS)[number];
```

> 兼容性说明：`backup.ts` 的 `migrateLogs` 对 `action` 做的是 `as LogEntry['action']` 断言而非白名单校验，因此**旧备份读入新代码、新备份读入旧代码都不会抛异常**，无需额外迁移逻辑。

**③ 新增：附件枚举、约束常量与实体（插入位置：`RenewalTask` 之后、`AppSettings` 之前）**

```ts
/* ============================ 合同附件 ============================ */

/** 允许上传的扩展名（小写、不含点）。UI 的 accept 与 domain 校验共用此唯一来源。 */
export const ATTACHMENT_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx'] as const;
export type AttachmentExt = (typeof ATTACHMENT_EXTS)[number];

/** 附件分类：由扩展名派生，决定预览行为（pdf=新标签 / image=内联弹层 / word=仅下载） */
export const ATTACHMENT_CATEGORIES = ['pdf', 'image', 'word'] as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

/** `<input type="file">` 的 accept 属性值，与 ATTACHMENT_EXTS 保持同步 */
export const ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.doc,.docx';

/** 附件约束常量（Q-ATT-1/2/3 的落地值） */
export const ATTACHMENT_LIMITS = {
  /** 单文件大小上限：10 MB */
  maxSizeBytes: 10 * 1024 * 1024,
  /** 单合同附件数：不限制（0 表示不限，仅作语义标记，不参与判断） */
  maxCountPerContract: 0,
  /** 备注长度上限（FR-ATT-019） */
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
  /** 备注（FR-ATT-019，P1），≤ 50 字 */
  note?: string;
  /**
   * 文件本体缺失标记。**仅作为导入侧的兼容字段读入，运行期不由本字段决定 UI**；
   * UI 的「文件缺失」以 AttachmentSection 的实时探测结果为准（见 §5.4 / A-ATT-2）。
   */
  missing?: boolean;
}

/** 附件字段中文名（备注编辑的差异日志用） */
export const ATTACHMENT_FIELD_LABELS: Record<string, string> = {
  fileName: '文件名', note: '备注',
};
```

**④ 改：`AppData` 新增 `attachments`（必填字段，非可选）**

```ts
/** localStorage / JSON 备份的根结构 */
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
```

> ⚠️ **`attachments` 设为必填**（不用 `?:`），目的是让 TypeScript 在编译期把所有构造 `AppData` 字面量的地方全部报出来，杜绝遗漏。
> 编译期会报错的 4 处，**必须一并修改**（见 §6 文件列表）：`domain/backup.ts`（3 处）、`data/demoData.ts`（1 处）、`__tests__/factories.ts`（1 处）。

**⑤ 改：`ImportResult.stats` 增加附件计数（FR-ATT-013 导入确认框展示）**

```ts
export interface ImportResult {
  ok: boolean;
  errors: string[];
  data: AppData | null;
  /** 解析出的条目数概览，用于确认弹窗展示 */
  stats: { frameworks: number; businesses: number; renewalTasks: number; attachments: number };
}
```

### 1.2 字段口径对齐说明（与 PRD §4.1 的差异，已定稿）

| PRD 字段名 | **本设计定稿字段名** | 决策理由 |
|---|---|---|
| `fileSize` | **`size`** | 与 `File.size` 同名，`createAttachment` 可直接透传，减少一次心智映射 |
| `remark` | **`note`** | 与 `RenewalRecord.note` 命名一致；合同实体的 `remark` 语义是"合同备注"，此处是"附件备注"，用 `note` 避免混淆 |
| （无） | **`fileId`** | PRD 让 `id` 兼任 IndexedDB key。本设计**拆成两个字段**：`id` 管元数据、`fileId` 管本体，语义清晰；且 `mergeImported` 按 `fileId` 去重时不会与合同 id 混淆。硬约定 `fileId === 'att_' + id`，二者一一对应，去重效果等价 |

> **向后兼容**：`migrateAppData` 的 `migrateAttachment` 同时接受 `size ?? fileSize`、`note ?? remark`、`fileId ?? 'att_' + id`，因此按 PRD 字段名产出的外部 JSON 也能正确导入。

---

## 2. 领域层：`src/domain/attachment.ts`（新增 · 纯函数 · QA 单测重点）

```ts
/**
 * 合同附件领域模块（纯函数）。
 * 职责：文件校验、分类派生、大小格式化、元数据工厂、按合同筛选、日志文案、备份合并去重。
 * 约束：零 React / 零浏览器 API —— **不接收 File / Blob，只接收 { name, size, type } 纯数据结构**；不抛异常。
 */
import { nowIso } from '@/domain/dateUtils';
import { newId } from '@/utils/id';
import type {
  AttachmentCategory, AttachmentExt, ContractAttachment, ContractKind, DateTimeString,
} from '@/types/contract';
import { ATTACHMENT_EXTS, ATTACHMENT_LIMITS } from '@/types/contract';
```

### 2.1 函数签名清单

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `interface AttachmentFileInput { name: string; size: number; type: string }` | **domain 与浏览器 File 的唯一桥接结构**。调用方（state 层）负责 `{ name: f.name, size: f.size, type: f.type }` 拆解 | — |
| `interface AttachmentOwnerRef { kind: ContractKind; id: string; contractNo: string }` | 归属合同引用 | — |
| `interface ValidateAttachmentOptions { maxSizeBytes?: number; allowedExts?: readonly string[] }` | 校验参数注入（便于单测覆盖不同阈值） | 默认取 `ATTACHMENT_LIMITS.maxSizeBytes` 与 `ATTACHMENT_EXTS` |
| `fileExtOf(fileName: string): string` | 取小写扩展名，不含点 | 无点 / 点在首位 / 点在末位 → 返回 `''`；`'a.b.PDF'` → `'pdf'`；两端 trim |
| `attachmentCategoryOf(ext: string): AttachmentCategory \| null` | 扩展名 → 分类 | `pdf`→`'pdf'`；`png/jpg/jpeg`→`'image'`；`doc/docx`→`'word'`；其它 → `null` |
| `formatFileSize(bytes: number): string` | 人类可读体积 | `<1KB` → `'860 B'`；`<1MB` → 四舍五入整数 `'860 KB'`；`<1GB` → 1 位小数并去掉多余 `.0`（`'2.3 MB'` / `'10 MB'`）；`≥1GB` → 2 位小数 `'1.25 GB'`；非有限数 / 负数 → `'0 B'` |
| **`validateAttachmentFile(input: AttachmentFileInput, opts?: ValidateAttachmentOptions): string \| null`** | **核心校验**。通过返回 `null`，不通过返回**中文原因**字符串 | 见 §2.2 判定顺序与必过断言 |
| `makeFileId(attachmentId: string): string` | 生成本体 key，实现固定为 `` `att_${attachmentId}` `` | 全项目唯一生成入口，禁止在别处拼接 |
| `createAttachment(input: AttachmentFileInput, owner: AttachmentOwnerRef, uploadedBy: string, now?: DateTimeString, note?: string): ContractAttachment` | 元数据工厂 | `id = newId()`；`fileId = makeFileId(id)`；`fileExt/category` 由 `fileName` 派生（**调用前必须已通过校验**，派生失败时兜底 `fileExt='pdf'` 不抛异常）；`uploadedBy` 为空串时回退 `DEFAULTS.defaultOperator`；`note` 截断到 50 字；`missing` 不写入 |
| `attachmentsOf(list: ContractAttachment[], ownerKind: ContractKind, ownerId: string): ContractAttachment[]` | 取某合同的附件，**已按 `uploadedAt` 倒序**（FR-ATT-004） | `ownerId` 为空串 → `[]`；返回新数组，不改入参；`uploadedAt` 相同时按 `id` 升序保证稳定 |
| `countAttachments(list, ownerKind, ownerId): number` | 计数（详情标题 `合同附件 (3)`） | 同上 |
| `attachmentCountMap(list: ContractAttachment[]): Record<string, number>` | 批量计数，key = `` `${ownerKind}:${ownerId}` ``（P1 列表页角标，避免 N² 遍历） | 空数组 → `{}` |
| `uploadLogDetail(a: ContractAttachment): string` | `` `上传附件：${a.fileName}（${formatFileSize(a.size)}）` `` | 唯一日志文案来源，UI 不得自行拼接 |
| `deleteLogDetail(a: ContractAttachment): string` | `` `删除附件：${a.fileName}` `` | 同上 |
| `noteLogDetail(prev: string, next: string): string` | `` `附件备注: ${prev \|\| '(空)'} → ${next \|\| '(空)'}` ``（P1） | 无变化返回 `''` |
| `mergeAttachments(current: ContractAttachment[], imported: ContractAttachment[]): ContractAttachment[]` | **按 `fileId` 去重，冲突保留导入方**（供 `mergeImported` 的 merge 模式调用） | 先放 current 再放 imported 覆盖；返回新数组；`fileId` 为空串的脏条目直接丢弃 |
| `orphanAttachments(list, frameworkIds: string[], businessIds: string[]): ContractAttachment[]` | 找出归属合同已不存在的孤儿元数据（P2 FR-ATT-023） | 用 `Set` 查表，O(n) |
| `totalAttachmentSize(list: ContractAttachment[]): number` | 体积合计字节（P2 用量统计） | 空数组 → 0 |

### 2.2 `validateAttachmentFile` 判定顺序（**顺序即优先级，不得调换**）

```
① name 去空格后为空                 → '文件名为空，无法上传'
② fileExtOf(name) === ''            → '无法识别文件扩展名，仅支持 PDF/图片/Word（pdf、png、jpg、jpeg、doc、docx）'
③ 扩展名不在 allowedExts 内          → `不支持的文件类型：.${ext}，仅支持 PDF/图片/Word（pdf、png、jpg、jpeg、doc、docx）`
④ size 非有限数 或 size <= 0        → '文件内容为空，无法上传'
⑤ size > maxSizeBytes               → `文件大小 ${formatFileSize(size)} 超过 ${formatFileSize(max)} 上限，请压缩后再上传`
⑥ 全部通过                          → null
```

> **`input.type`（MIME）不参与拦截**，只作为 `mimeType` 存档。理由：Windows / 部分浏览器对 `.docx` 上报空串、对 `.doc` 上报 `application/msword` 之外的杂值，用 MIME 拦截会误伤真实业务文件。**扩展名是唯一权威判据**。

### 2.3 必过单测断言（QA 直接照抄）

```ts
// —— 拒绝 ——
validateAttachmentFile({ name: '框架协议.pdf', size: 11 * 1024 * 1024, type: 'application/pdf' })
  // → '文件大小 11 MB 超过 10 MB 上限，请压缩后再上传'（非 null）
validateAttachmentFile({ name: 'setup.exe', size: 1024, type: 'application/octet-stream' })
  // → 包含 '不支持的文件类型：.exe'
validateAttachmentFile({ name: '扫描件', size: 1024, type: '' })            // 无扩展名 → 非 null
validateAttachmentFile({ name: '空文件.pdf', size: 0, type: 'application/pdf' })  // → 非 null
validateAttachmentFile({ name: '  .pdf', size: 1024, type: '' })            // 点在首位 → 非 null

// —— 通过 ——
validateAttachmentFile({ name: '补充协议.docx', size: 5 * 1024 * 1024, type: '' })          // → null
validateAttachmentFile({ name: '盖章页.JPG', size: 860 * 1024, type: 'image/jpeg' })        // 大小写不敏感 → null
validateAttachmentFile({ name: '刚好卡线.pdf', size: 10 * 1024 * 1024, type: 'application/pdf' }) // 等于上限 → null

// —— 阈值可注入 ——
validateAttachmentFile({ name: 'a.pdf', size: 2048, type: '' }, { maxSizeBytes: 1024 })     // → 非 null

// —— 辅助函数 ——
fileExtOf('a.b.PDF') === 'pdf';           fileExtOf('noext') === '';
attachmentCategoryOf('jpeg') === 'image'; attachmentCategoryOf('zip') === null;
formatFileSize(2_411_724) === '2.3 MB';   formatFileSize(10 * 1024 * 1024) === '10 MB';
formatFileSize(880_640) === '860 KB';     formatFileSize(-1) === '0 B';
makeFileId('abc') === 'att_abc';

// —— 工厂与筛选 ——
const a = createAttachment({ name: 'x.pdf', size: 100, type: 'application/pdf' },
  { kind: 'framework', id: 'FW-ID', contractNo: 'FW-2026-001' }, '管理员', '2026-08-05T00:00:00.000Z');
a.fileId === `att_${a.id}`; a.category === 'pdf'; a.ownerId === 'FW-ID'; a.ownerContractNo === 'FW-2026-001';

attachmentsOf([older, newer], 'framework', 'FW-ID')[0] === newer;   // 上传时间倒序
mergeAttachments([{...x, note: '旧'}], [{...x, note: '新'}]).length === 1;  // 同 fileId 去重
mergeAttachments([{...x, note: '旧'}], [{...x, note: '新'}])[0].note === '新'; // 冲突保留导入
```

---

## 3. 持久化层：`src/storage/attachmentStorage.ts`（新增 · 唯一接触 IndexedDB 的文件）

```ts
/**
 * 持久化层：附件文件本体（Blob）的 IndexedDB 读写。
 * **本文件是全项目唯一接触 IndexedDB 的地方**，与 appStorage.ts 平级且互不 import。
 * 全部 API 返回 Promise。写/删失败**抛出可捕获的 AttachmentStorageError**（调用方据此决定是否写元数据）；
 * 读失败返回 undefined 并 console.warn（读失败不该阻断 UI）。
 */
```

### 3.1 常量与错误类型

```ts
/** IndexedDB 数据库名 */
export const ATTACHMENT_DB_NAME = 'icms:attachments';
/** 对象仓库名，键为 fileId，值为 Blob */
export const ATTACHMENT_STORE = 'files';
/** 数据库版本 */
export const ATTACHMENT_DB_VERSION = 1;

export type AttachmentStorageErrorCode = 'UNAVAILABLE' | 'QUOTA_EXCEEDED' | 'IO_ERROR';

/** 附件存储异常。message 为**可直接 toast 的中文文案**。 */
export class AttachmentStorageError extends Error {
  readonly code: AttachmentStorageErrorCode;
  constructor(code: AttachmentStorageErrorCode, message: string) {
    super(message);
    this.name = 'AttachmentStorageError';
    this.code = code;
  }
}
```

**错误码 → 中文文案（唯一来源，UI 直接透传 `error.message`）**

| code | 触发场景 | message |
|---|---|---|
| `UNAVAILABLE` | `typeof indexedDB === 'undefined'` / 隐私模式 / 打开库被拒 | `当前浏览器不支持本地附件存储（IndexedDB 不可用），无法上传附件` |
| `QUOTA_EXCEEDED` | 写入抛 `DOMException.name === 'QuotaExceededError'` | `本地存储空间不足，请删除部分附件或导出备份后清理` |
| `IO_ERROR` | 其它事务/请求失败 | `附件本地存储读写失败，请重试` |

### 3.2 导出函数签名

| 签名 | 语义 | 失败行为 |
|---|---|---|
| `isAttachmentStorageAvailable(): boolean` | 同步探测 `typeof indexedDB !== 'undefined'`（不打开库，供 UI 决定是否禁用上传按钮） | 不抛 |
| `openAttachmentDb(): Promise<IDBDatabase>` | 打开/升级数据库，**模块内单例缓存 Promise**；`onupgradeneeded` 里 `createObjectStore(ATTACHMENT_STORE)`（无 keyPath，显式传 key）；监听 `onversionchange` 时 `db.close()` 并清空缓存 | reject `AttachmentStorageError('UNAVAILABLE' \| 'IO_ERROR')` |
| **`putFile(fileId: string, blob: Blob): Promise<void>`** | 写入/覆盖本体（`readwrite` 事务，`store.put(blob, fileId)`） | reject `QUOTA_EXCEEDED` / `IO_ERROR` / `UNAVAILABLE` |
| **`getFile(fileId: string): Promise<Blob \| undefined>`** | 读取本体 | 记录不存在 → `undefined`；读异常 → `console.warn` 后 `undefined`（**不抛**） |
| `hasFile(fileId: string): Promise<boolean>` | 存在性探测（内部用 `store.getKey(fileId)`，不读 Blob，零内存开销） | 异常 → `false` |
| `hasFiles(fileIds: string[]): Promise<Set<string>>` | 批量存在性探测，返回**存在**的 fileId 集合（供「文件缺失」标记） | 异常 → 返回空 `Set`（全部视为缺失需谨慎，故异常时改为返回**全集**，见下方注） |
| **`deleteFile(fileId: string): Promise<void>`** | 删除单个本体 | reject `IO_ERROR`（调用方 catch 后仅 console） |
| `deleteFiles(fileIds: string[]): Promise<void>` | 单事务批量删除（级联删合同用） | 同上；空数组直接 resolve |
| `listFileIds(): Promise<string[]>` | 列出全部 key（P2 孤儿清理） | 异常 → `[]` |
| **`clearAll(): Promise<void>`** | 清空整个 store（「清空全部数据」时调用） | reject `IO_ERROR` |
| `estimateAttachmentUsage(): Promise<{ count: number; bytes: number }>` | 用量统计（P2 FR-ATT-023），遍历 `openCursor` 累加 `blob.size` | 异常 → `{ count: 0, bytes: 0 }` |

> **注（`hasFiles` 异常兜底）**：探测失败时**返回传入的全集**（即"都当作存在"），避免因一次瞬时 IO 抖动把所有附件误标成「文件缺失」而误导用户。真实缺失会在点击预览/下载时以 toast 报出。
> **注（命名冲突）**：`clearAll` 与 `ContractActions.clearAll` 同名但分属不同模块。`AppProvider.tsx` 中**必须**用别名导入：`import { clearAll as clearAllAttachmentFiles } from '@/storage/attachmentStorage';`

### 3.3 实现骨架（工程师照此结构写）

```ts
let dbPromise: Promise<IDBDatabase> | null = null;

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(toStorageError(req.error));
  });
}

function toStorageError(err: unknown): AttachmentStorageError {
  if (err instanceof AttachmentStorageError) return err;
  const name = (err as DOMException | null)?.name ?? '';
  if (name === 'QuotaExceededError') {
    return new AttachmentStorageError('QUOTA_EXCEEDED', '本地存储空间不足，请删除部分附件或导出备份后清理');
  }
  return new AttachmentStorageError('IO_ERROR', '附件本地存储读写失败，请重试');
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await openAttachmentDb();
  const tx = db.transaction(ATTACHMENT_STORE, mode);
  const store = tx.objectStore(ATTACHMENT_STORE);
  const result = await run(store);
  // 写事务必须等 tx.oncomplete，否则「resolve 了但其实没落盘」
  if (mode === 'readwrite') {
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(toStorageError(tx.error));
      tx.onabort = () => reject(toStorageError(tx.error));
    });
  }
  return result;
}
```

> ⚠️ **写事务必须等待 `tx.oncomplete` 再 resolve**。只等 `request.onsuccess` 会出现"Promise 已完成但事务随后 abort（配额超限）"的假成功，直接破坏 §4 的一致性顺序。这是本文件最容易写错的一点。

---

## 4. 一致性顺序（**本增量最高优先级的硬约束**）

> 元数据在 localStorage（同步、随 state 落盘），本体在 IndexedDB（异步）。两者分处两个存储，顺序错了就会产生"列表有条目但文件打不开"或"文件占着空间但没人引用"的坏数据。

| 场景 | **强制顺序** | 失败处理 |
|---|---|---|
| **上传** | ① `validateAttachmentFile` 拦截 → ② `putFile(fileId, file)` **await 成功** → ③ `dispatch(ADD_ATTACHMENT)` → ④ `dispatch(APPEND_CONTRACT_LOG)` → ⑤ `toast.success` | ② 失败：**直接返回 fail，绝不 dispatch 元数据**，toast 用 `error.message`（→ 不产生孤儿元数据，FR-ATT-018） |
| **删除单个附件** | ① `dispatch(REMOVE_ATTACHMENT)` → ② `dispatch(APPEND_CONTRACT_LOG)` → ③ `await deleteFile(fileId)` | ③ 失败：**只 `console.warn`，不回滚、不阻断 UI、不报 toast**（残留本体由 P2 孤儿清理兜底） |
| **删除合同（级联）** | ① `dispatch(DELETE_FRAMEWORK / DELETE_BUSINESS)` → ② `dispatch(REMOVE_ATTACHMENTS_BY_OWNER)`（+框架合同额外 `REMOVE_RENEWAL_TASKS_BY_FRAMEWORK`，既有逻辑不变）→ ③ `void deleteFiles(fileIds).catch(console.warn)` | 同上，③ 不阻断，`removeFramework/removeBusiness` **保持同步签名不变**（不改成 async，避免污染既有页面调用点） |
| **清空全部数据** | ① `clearAppData()` → ② `dispatch(CLEAR_ALL, createEmptyAppData())` → ③ `void clearAllAttachmentFiles().catch(console.warn)` | 同上 |
| **导入（replace/merge）** | ① `dispatch(SET_DATA, merged)` → ②（P1 携带本体时）逐个 `putFile` 还原 → ③ UI 侧探测缺失 | 本体缺失不报错，列表行显示「文件缺失」灰标签 |

**为什么删除是"先元数据后本体"**：用户视角的"删掉了"= 列表里没了。先删元数据可保证 UI 立刻正确；即便本体删除失败，最坏结果只是**占用空间的孤儿文件**（可清理），而反过来（先删本体）一旦元数据删除环节出错，就会留下**点不开的死条目**——后者对用户的伤害大得多。

### 4.1 对象 URL 生命周期（**必须 revoke，防内存泄漏**）

| 用途 | 创建时机 | **释放时机（三处都要写）** |
|---|---|---|
| 图片内联预览 | 点击「预览」→ `getFile` → `URL.createObjectURL(blob)` 存入 `previewUrlRef` + state | ① 关闭预览弹层时 ② 打开新的预览前（先 revoke 旧的） ③ 组件卸载 `useEffect` cleanup |
| PDF 新标签 | 点击「预览」→ `openBlobInNewTab(blob)` | 新标签仍在加载，**不可立即 revoke** → `setTimeout(() => URL.revokeObjectURL(url), 60_000)`，同时把 url 压入 `pendingUrlsRef: Set<string>`，组件卸载时遍历兜底 revoke |
| 下载 | `downloadBlob(fileName, blob)` | `setTimeout(revoke, 1000)`（沿用既有 `downloadTextFile` 的成熟做法） |

> **禁止**在 `AttachmentSection` 之外的任何组件创建对象 URL；**禁止**把对象 URL 存进 React state 之外的全局变量。

---

## 5. 分层落点详解

### 5.1 状态层：`src/state/appReducer.ts`（改）

**新增 5 个 action（追加到 `AppAction` 联合类型末尾，`CLEAR_ALL` 之前）**

```ts
  | { type: 'ADD_ATTACHMENT'; payload: ContractAttachment }
  | { type: 'UPDATE_ATTACHMENT'; payload: ContractAttachment }
  | { type: 'REMOVE_ATTACHMENT'; payload: { id: string } }
  | { type: 'REMOVE_ATTACHMENTS_BY_OWNER'; payload: { ownerKind: ContractKind; ownerId: string } }
  /** 给指定合同追加一条日志并刷新 updatedAt（附件上传/删除留痕专用，log 由 domain 的 makeLog 构造） */
  | { type: 'APPEND_CONTRACT_LOG'; payload: { kind: ContractKind; id: string; log: LogEntry; now: DateTimeString } }
```

**新增 case（完整代码）**

```ts
    case 'ADD_ATTACHMENT':
      return { ...state, attachments: [...state.attachments, action.payload] };

    case 'UPDATE_ATTACHMENT':
      return {
        ...state,
        attachments: state.attachments.map((a) => (a.id === action.payload.id ? action.payload : a)),
      };

    case 'REMOVE_ATTACHMENT':
      return {
        ...state,
        attachments: state.attachments.filter((a) => a.id !== action.payload.id),
      };

    case 'REMOVE_ATTACHMENTS_BY_OWNER': {
      const { ownerKind, ownerId } = action.payload;
      const next = state.attachments.filter(
        (a) => !(a.ownerKind === ownerKind && a.ownerId === ownerId),
      );
      // 无命中时保持引用不变，避免无谓重渲染（§9.9）
      return next.length === state.attachments.length ? state : { ...state, attachments: next };
    }

    case 'APPEND_CONTRACT_LOG': {
      const { kind, id, log, now } = action.payload;
      if (kind === 'framework') {
        return {
          ...state,
          frameworkContracts: state.frameworkContracts.map((f) =>
            f.id === id ? { ...f, updatedAt: now, logs: [...f.logs, log] } : f,
          ),
        };
      }
      return {
        ...state,
        businessContracts: state.businessContracts.map((b) =>
          b.id === id ? { ...b, updatedAt: now, logs: [...b.logs, log] } : b,
        ),
      };
    }
```

> `APPEND_CONTRACT_LOG` 仍属"数据装配"（`log` 由 domain 的 `makeLog` 在 dispatch 前构造好），不违反 reducer 铁律。引入它的目的是避免在 hook 里重建整份合同对象。
> `DELETE_FRAMEWORK` / `DELETE_BUSINESS` 的 case **保持原样不动**，级联由 `AppProvider` 额外 dispatch `REMOVE_ATTACHMENTS_BY_OWNER` 完成——与既有 `REMOVE_RENEWAL_TASKS_BY_FRAMEWORK` 的处理模式完全一致。

### 5.2 状态层：`src/state/AppProvider.tsx`（改）

**① 新增导出的 hook 契约**

```ts
/** 单个合同的附件视图与操作（框架 / 业务共用） */
export interface AttachmentActions {
  /** 该合同的附件，已按上传时间倒序 */
  list: ContractAttachment[];
  /** = list.length */
  count: number;
  /** 上传中（按钮 loading 与禁用） */
  uploading: boolean;
  /** IndexedDB 是否可用；false 时 UI 禁用上传按钮并给 Tooltip */
  storageReady: boolean;
  /** 本体缺失的附件 **元数据 id** 集合（实时探测结果，FR-ATT-013） */
  missingIds: ReadonlySet<string>;
  /** 上传单个文件：校验 → 写本体 → 写元数据 → 写日志 */
  upload: (file: File) => Promise<ActionResult>;
  /** 批量上传（P1 FR-ATT-020），逐个走 upload，返回汇总结果 */
  uploadMany: (files: File[]) => Promise<ActionResult>;
  /** 删除附件：删元数据 → 写日志 → 删本体（失败仅 console） */
  remove: (attachmentId: string) => Promise<ActionResult>;
  /** 读取本体，供预览/下载；返回 undefined 表示文件缺失 */
  loadBlob: (attachmentId: string) => Promise<Blob | undefined>;
  /** 修改备注（P1 FR-ATT-019） */
  updateNote: (attachmentId: string, note: string) => ActionResult;
}

/**
 * 取某份合同的附件视图与操作。
 * @param ownerKind 合同种类（详情弹窗的 kind 直接透传）
 * @param ownerId   合同**内部主键 id**（不是 contractNo）
 */
export function useAttachments(ownerKind: ContractKind, ownerId: string): AttachmentActions;
```

> `ownerContractNo` **不作为入参**：hook 内部按 `ownerId` 从当前 state 查合同取 `contractNo`，保证快照永远是上传当刻的真实编号，避免调用方传错。

**② `upload` 实现（顺序不可调换）**

```ts
const upload = useCallback(async (file: File): Promise<ActionResult> => {
  const data = stateRef.current;
  const owner = ownerKind === 'framework'
    ? data.frameworkContracts.find((f) => f.id === ownerId)
    : data.businessContracts.find((b) => b.id === ownerId);
  if (!owner) return fail('未找到所属合同，无法上传附件');

  // ① domain 纯函数校验（只传纯数据结构，不传 File）
  const reason = validateAttachmentFile({ name: file.name, size: file.size, type: file.type });
  if (reason !== null) return fail(reason);

  const now = nowIso();
  const operator = stateRef.current.settings.defaultOperator;
  const meta = createAttachment(
    { name: file.name, size: file.size, type: file.type },
    { kind: ownerKind, id: ownerId, contractNo: owner.contractNo },
    operator,
    now,
  );

  // ② 先写本体，失败即中止（绝不产生孤儿元数据）
  setUploading(true);
  try {
    await putFile(meta.fileId, file);
  } catch (error) {
    return fail(error instanceof AttachmentStorageError ? error.message : '附件保存失败，请重试');
  } finally {
    setUploading(false);
  }

  // ③ 再写元数据 + ④ 合同留痕
  dispatch({ type: 'ADD_ATTACHMENT', payload: meta });
  dispatch({
    type: 'APPEND_CONTRACT_LOG',
    payload: { kind: ownerKind, id: ownerId, log: makeLog('上传附件', operator, uploadLogDetail(meta), now), now },
  });
  return ok(`附件「${meta.fileName}」已上传`);
}, [ownerKind, ownerId]);
```

**③ `remove` 实现（顺序相反）**

```ts
const remove = useCallback(async (attachmentId: string): Promise<ActionResult> => {
  const meta = stateRef.current.attachments.find((a) => a.id === attachmentId);
  if (!meta) return fail('未找到该附件');
  const now = nowIso();
  const operator = stateRef.current.settings.defaultOperator;

  // ① 先删元数据 + ② 留痕
  dispatch({ type: 'REMOVE_ATTACHMENT', payload: { id: attachmentId } });
  dispatch({
    type: 'APPEND_CONTRACT_LOG',
    payload: { kind: meta.ownerKind, id: meta.ownerId, log: makeLog('删除附件', operator, deleteLogDetail(meta), now), now },
  });

  // ③ 再删本体，失败仅 console，不阻断
  try {
    await deleteFile(meta.fileId);
  } catch (error) {
    console.warn('[attachment] 附件本体删除失败（元数据已移除，可后续清理孤儿）：', error);
  }
  return ok(`附件「${meta.fileName}」已删除`);
}, []);
```

**④ 既有动作的级联改造（3 处）**

```ts
// removeFramework：在既有两条 dispatch 之后追加
const fileIds = data.attachments
  .filter((a) => a.ownerKind === 'framework' && a.ownerId === id).map((a) => a.fileId);
dispatch({ type: 'REMOVE_ATTACHMENTS_BY_OWNER', payload: { ownerKind: 'framework', ownerId: id } });
if (fileIds.length > 0) {
  void deleteFiles(fileIds).catch((e) => console.warn('[attachment] 级联删除附件本体失败：', e));
}

// removeBusiness：同上，ownerKind 换成 'business'

// clearAll：在既有 clearAppData() + dispatch(CLEAR_ALL) 之后追加
void clearAllAttachmentFiles().catch((e) => console.warn('[attachment] 清空附件本体失败：', e));
```

> 三个方法**保持同步返回 `ActionResult`**（不改成 async），本体删除一律 fire-and-forget，既有页面调用点零改动。

**⑤ 缺失探测（`missingIds`）**

```ts
const list = useMemo(() => attachmentsOf(data.attachments, ownerKind, ownerId), [data.attachments, ownerKind, ownerId]);
const [missingIds, setMissingIds] = useState<ReadonlySet<string>>(new Set());
useEffect(() => {
  let alive = true;
  if (list.length === 0) { setMissingIds(new Set()); return; }
  void hasFiles(list.map((a) => a.fileId)).then((present) => {
    if (!alive) return;
    setMissingIds(new Set(list.filter((a) => !present.has(a.fileId)).map((a) => a.id)));
  });
  return () => { alive = false; };
}, [list]);
```

### 5.3 领域层：`src/domain/backup.ts`（改）

| 函数 | 改动 |
|---|---|
| `createEmptyAppData()` | 返回值增加 `attachments: []` |
| `serializeAppData(data)` | 无需改动（`{ ...data }` 自动带上 `attachments`），但需确认 `SCHEMA_VERSION` 已是 2 |
| **`migrateAppData(raw)`** | 增加 `attachments: asArray(root.attachments).map(migrateAttachment).filter(isUsableAttachment)`。**v1 数据无该字段 → `asArray` 返回 `[]` → 天然兜底，不报错** |
| **`parseAppData(rawText)`** | ① `attachments` **不列入必需字段**（`for (const field of [...])` 循环不加它），保证 v1 备份导入不报错；② `stats` 增加 `attachments: Array.isArray(root.attachments) ? root.attachments.length : 0`；③ **附件脏条目不进 `errors`**（不阻断整份导入），由 `migrateAppData` 的 `filter` 静默丢弃并 `console.warn` |
| **`mergeImported(current, imported, mode)`** | `replace` → `attachments: [...imported.attachments]`；`merge` → `attachments: mergeAttachments(current.attachments, imported.attachments)`（按 `fileId` 去重，**冲突保留导入**） |

**新增内部函数 `migrateAttachment`（容错 + 字段名兼容）**

```ts
function migrateAttachment(raw: unknown, index: number): ContractAttachment {
  const r = asRecord(raw);
  const id = asString(r.id, `att-${index}`);
  const fileName = asString(r.fileName);
  const ext = fileExtOf(fileName);                       // 来自 @/domain/attachment
  const kind = asString(r.ownerKind) === 'business' ? 'business' : 'framework';
  return {
    id,
    fileId: asString(r.fileId) === '' ? makeFileId(id) : asString(r.fileId),
    ownerKind: kind as ContractKind,
    ownerId: asString(r.ownerId),
    ownerContractNo: asString(r.ownerContractNo),
    fileName,
    fileExt: (asString(r.fileExt, ext) || 'pdf') as ContractAttachment['fileExt'],
    mimeType: asString(r.mimeType),
    // 兼容 PRD 的 fileSize 命名
    size: asNumber(r.size, asNumber(r.fileSize, 0)),
    category: (attachmentCategoryOf(asString(r.fileExt, ext)) ?? 'pdf'),
    uploadedAt: asString(r.uploadedAt),
    uploadedBy: asString(r.uploadedBy, DEFAULTS.defaultOperator),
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
```

> ⚠️ **循环依赖检查**：`backup.ts` → `attachment.ts` → `dateUtils.ts` / `utils/id.ts`，`attachment.ts` **不 import `backup.ts`**，无环。

### 5.4 UI 层：`src/components/AttachmentSection.tsx`（新增）

```ts
export interface AttachmentSectionProps {
  /** 归属合同种类，直接透传 ContractDetailDialog 的 kind */
  ownerKind: ContractKind;
  /** 归属合同**内部主键 id** */
  ownerId: string;
}
export function AttachmentSection({ ownerKind, ownerId }: AttachmentSectionProps): JSX.Element;
```

**内部结构**

```
Box（区块根）
├─ 标题行：Typography「合同附件 (N)」 + Button「上传附件」(startIcon=UploadFileIcon, loading 时 disabled)
│   └─ 隐藏 <input type="file" accept={ATTACHMENT_ACCEPT} multiple ref={inputRef} onChange=...>
├─ N === 0 → 空态文案「暂无合同附件，点击「上传附件」添加扫描件或电子版」
└─ N > 0 → 附件行卡片 ×N
    ├─ 左：类型图标（pdf→PictureAsPdfIcon / image→ImageIcon / word→DescriptionIcon）
    ├─ 中：第一行 fileName（Tooltip 全名 + Tailwind `truncate`）+「文件缺失」Chip（缺失时）
    │      第二行 `${formatFileSize(size)} · ${formatDateTimeCN(uploadedAt)} · ${uploadedBy}`
    └─ 右：IconButton 预览(VisibilityIcon) / 下载(DownloadIcon) / 删除(DeleteOutlineIcon, color="error")
├─ 图片预览 Dialog（maxWidth="md"，内含 <img src={previewUrl}> + 下载 + 关闭）
└─ ConfirmDialog（删除二次确认）
```

**按钮可用性矩阵（FR-ATT-008 / FR-ATT-013）**

| 条件 | 预览 | 下载 | 删除 |
|---|---|---|---|
| `category === 'word'` | **禁用** + Tooltip「Word 文档不支持在线预览，请下载后查看」 | 可用 | 可用 |
| `missingIds.has(a.id)` | **禁用** + Tooltip「文件本体缺失，无法预览」 | **禁用** + Tooltip「文件本体缺失，无法下载」 | **可用**（允许清理死条目） |
| `!storageReady` | 禁用 | 禁用 | 可用 |
| 其它 | 可用 | 可用 | 可用 |

**空态**：`ui.tsx` 的 `<EmptyState />` 是 `TableRow/TableCell` 结构（表格专用），**附件区不是表格，不能直接用**。
→ 决策：在 `AttachmentSection` 内部用一个 `<Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>` 呈现同款空态文案，**不改动 `ui.tsx`**（避免影响既有 6 个页面的表格空态）。

**样式分工**：Tailwind 只写 `flex items-center gap-2 min-w-0 truncate`；颜色/圆角/边框/hover 一律 MUI `sx`（遵守 DESIGN.md §9.7）。

### 5.5 UI 层：`src/components/ContractDetailDialog.tsx`（改）

**改动点（共 3 行级改动，其余不动）**

1. 顶部新增 `import { AttachmentSection } from '@/components/AttachmentSection';`
2. **插入位置**：框架分支的 `renewalHistory` 块之后 / 业务分支的字段区之后，**统一放在「操作日志」`<Box sx={{ mt: 2 }}>` 之前**（即 PRD §5.1 的"要素字段区之后、操作日志区之前"）。
   由于现有代码里框架/业务是两个并列分支，附件区**放在两个分支之外的公共位置**（`{isFramework ? (...) : (...)}` 之后、操作日志之前），**一处代码服务两类合同**：
   ```tsx
   <Box sx={{ mt: 2 }}>
     <AttachmentSection ownerKind={kind} ownerId={contract.id} />
   </Box>
   ```
3. `maxWidth` 由 `"sm"` 调整为 `"md"`（附件行含 3 个操作按钮，`sm` 下文件名可挤压过窄）。

> 4 个调用点（`FrameworkContractsPage` / `BusinessContractsPage` / `DashboardPage` / `RelationQueryPage`）**全部零改动**——它们已经在传 `kind` 与 `contract`。

### 5.6 工具层：`src/utils/file.ts`（改，新增 4 个函数）

```ts
/** 触发浏览器下载一个 Blob（原始二进制无损，文件名沿用上传原名） */
export function downloadBlob(filename: string, blob: Blob): void;

/**
 * 在新标签打开 Blob（PDF 预览）。返回 false 表示被浏览器弹窗拦截。
 * 对象 URL 60 秒后自动释放（新标签需要时间加载，不能立即 revoke）。
 * @returns 创建的对象 URL（调用方可存入 pendingUrlsRef 以便卸载时兜底 revoke），被拦截时返回 ''
 */
export function openBlobInNewTab(blob: Blob): string;

/** Blob → Base64（不含 data: 前缀）。P1 FR-ATT-016 备份携带文件本体用 */
export function blobToBase64(blob: Blob): Promise<string>;

/** Base64 → Blob。P1 导入还原用 */
export function base64ToBlob(base64: string, mimeType: string): Blob;
```

> `downloadBlob` 复用既有 `downloadTextFile` 的 anchor + `setTimeout(revoke, 1000)` 模式，**不要重复造轮子**。
> `blobToBase64` / `base64ToBlob` 属工具层（可碰 DOM API），**domain 层只处理已经转好的 Base64 字符串**，铁律不破。

---

## 6. 文件列表（相对项目根 `insurance-contract-system/`）

### 6.1 新增（3 个）

| 相对路径 | 层 | 职责 | 主要导出符号 |
|---|---|---|---|
| `src/domain/attachment.ts` * | 领域（纯函数） | 校验 / 分类 / 格式化 / 工厂 / 筛选 / 日志文案 / 合并去重 | `AttachmentFileInput` `AttachmentOwnerRef` `ValidateAttachmentOptions` `fileExtOf` `attachmentCategoryOf` `formatFileSize` `validateAttachmentFile` `makeFileId` `createAttachment` `attachmentsOf` `countAttachments` `attachmentCountMap` `uploadLogDetail` `deleteLogDetail` `noteLogDetail` `mergeAttachments` `orphanAttachments` `totalAttachmentSize` |
| `src/storage/attachmentStorage.ts` | 持久化 | IndexedDB 封装（唯一接触 IndexedDB 的文件） | `ATTACHMENT_DB_NAME` `ATTACHMENT_STORE` `ATTACHMENT_DB_VERSION` `AttachmentStorageError` `AttachmentStorageErrorCode` `isAttachmentStorageAvailable` `openAttachmentDb` `putFile` `getFile` `hasFile` `hasFiles` `deleteFile` `deleteFiles` `listFileIds` `clearAll` `estimateAttachmentUsage` |
| `src/components/AttachmentSection.tsx` | UI | 附件区（上传 / 列表 / 图片预览弹层 / PDF 新标签 / 下载 / 删除确认） | `AttachmentSection` `AttachmentSectionProps` |

`*` = 纯函数文件，QA 单测重点。

### 6.2 修改（9 个）

| 相对路径 | 层 | 改动摘要 |
|---|---|---|
| `src/types/contract.ts` | 类型 | `SCHEMA_VERSION` 1→2；`LOG_ACTIONS` +2；新增附件枚举/常量/`ContractAttachment`/`ATTACHMENT_FIELD_LABELS`；`AppData.attachments`；`ImportResult.stats.attachments` |
| `src/domain/backup.ts` | 领域 | `createEmptyAppData` / `migrateAppData` / `parseAppData` / `mergeImported` 纳入 attachments；新增 `migrateAttachment` `isUsableAttachment` |
| `src/state/appReducer.ts` | 状态 | 新增 5 个 action 与 case |
| `src/state/AppProvider.tsx` | 状态 | 新增 `useAttachments` / `AttachmentActions` 导出；`removeFramework` `removeBusiness` `clearAll` 三处级联改造 |
| `src/components/ContractDetailDialog.tsx` | UI | 注入 `<AttachmentSection>`；`maxWidth` sm→md |
| `src/utils/file.ts` | 工具 | 新增 `downloadBlob` `openBlobInNewTab` `blobToBase64` `base64ToBlob` |
| `src/data/demoData.ts` | 数据 | 返回的 `AppData` 补 `attachments: []`（**类型必填，不改则编译失败**） |
| `src/__tests__/factories.ts` | 测试 | `makeAppData()` 补 `attachments: []`，`schemaVersion: 1` → `SCHEMA_VERSION` |
| `src/pages/DataManagePage.tsx` | UI | 导入确认框统计增加「X 个附件」（P0）；导出「包含附件文件」开关（P1） |

### 6.3 修改（P1，2 个）

| 相对路径 | 改动摘要 |
|---|---|
| `src/pages/FrameworkContractsPage.tsx` | 表格行附件数角标 📎 N（FR-ATT-017），数据源 `attachmentCountMap` |
| `src/pages/BusinessContractsPage.tsx` | 同上 |

---

## 7. 类图（增量部分）

```mermaid
classDiagram
    direction LR

    class AppData {
        +number schemaVersion  «2»
        +FrameworkContract[] frameworkContracts
        +BusinessContract[] businessContracts
        +RenewalTask[] renewalTasks
        +ContractAttachment[] attachments  «v2 新增»
        +AppSettings settings
        +string exportedAt
    }

    class ContractAttachment {
        +string id
        +string fileId  «= att_$id»
        +ContractKind ownerKind
        +string ownerId  «合同内部主键»
        +string ownerContractNo  «编号快照»
        +string fileName
        +AttachmentExt fileExt
        +string mimeType
        +number size  «字节»
        +AttachmentCategory category
        +string uploadedAt
        +string uploadedBy
        +string note
        +boolean missing
    }

    class FrameworkContract {
        +string id
        +string contractNo
        +LogEntry[] logs
    }

    class BusinessContract {
        +string id
        +string contractNo
        +LogEntry[] logs
    }

    class LogEntry {
        +string id
        +string timestamp
        +string operator
        +LogAction action  «+上传附件 +删除附件»
        +string detail
    }

    AppData "1" *-- "0..*" ContractAttachment : attachments
    ContractAttachment "0..*" --> "1" FrameworkContract : ownerKind=framework & ownerId
    ContractAttachment "0..*" --> "1" BusinessContract : ownerKind=business & ownerId
    FrameworkContract "1" *-- "0..*" LogEntry : logs
    BusinessContract "1" *-- "0..*" LogEntry : logs

    class AttachmentDomain {
        <<module 纯函数>>
        +validateAttachmentFile(input, opts) string|null
        +createAttachment(input, owner, uploadedBy, now, note) ContractAttachment
        +attachmentsOf(list, ownerKind, ownerId) ContractAttachment[]
        +attachmentCountMap(list) Record
        +formatFileSize(bytes) string
        +fileExtOf(fileName) string
        +attachmentCategoryOf(ext) AttachmentCategory|null
        +makeFileId(id) string
        +uploadLogDetail(a) string
        +deleteLogDetail(a) string
        +mergeAttachments(current, imported) ContractAttachment[]
        +orphanAttachments(list, fwIds, bzIds) ContractAttachment[]
    }

    class AttachmentStorage {
        <<module 副作用 · IndexedDB>>
        +ATTACHMENT_DB_NAME string
        +ATTACHMENT_STORE string
        +isAttachmentStorageAvailable() boolean
        +openAttachmentDb() Promise~IDBDatabase~
        +putFile(fileId, blob) Promise~void~
        +getFile(fileId) Promise~Blob~
        +hasFiles(fileIds) Promise~Set~
        +deleteFile(fileId) Promise~void~
        +deleteFiles(fileIds) Promise~void~
        +clearAll() Promise~void~
    }

    class AttachmentStorageError {
        <<Error>>
        +AttachmentStorageErrorCode code
        +string message  «中文，可直接 toast»
    }

    class BackupDomain {
        <<module 纯函数 · 改>>
        +createEmptyAppData() AppData
        +migrateAppData(raw) AppData
        +parseAppData(text) ImportResult
        +mergeImported(cur, imp, mode) AppData
    }

    class AppReducer {
        <<纯函数 · 改>>
        +ADD_ATTACHMENT
        +UPDATE_ATTACHMENT
        +REMOVE_ATTACHMENT
        +REMOVE_ATTACHMENTS_BY_OWNER
        +APPEND_CONTRACT_LOG
    }

    class UseAttachments {
        <<hook 返回值>>
        +ContractAttachment[] list
        +number count
        +boolean uploading
        +boolean storageReady
        +Set missingIds
        +upload(file) Promise~ActionResult~
        +uploadMany(files) Promise~ActionResult~
        +remove(attachmentId) Promise~ActionResult~
        +loadBlob(attachmentId) Promise~Blob~
        +updateNote(attachmentId, note) ActionResult
    }

    class AttachmentSection {
        <<React 组件>>
        +ownerKind ContractKind
        +ownerId string
    }

    AttachmentStorage ..> AttachmentStorageError : throws
    UseAttachments ..> AttachmentDomain : 校验/构造/筛选
    UseAttachments ..> AttachmentStorage : 本体读写
    UseAttachments ..> AppReducer : dispatch
    AttachmentSection ..> UseAttachments : 唯一数据入口
    AttachmentSection ..> AttachmentDomain : 只读格式化
    BackupDomain ..> AttachmentDomain : mergeAttachments / fileExtOf
    AttachmentDomain ..> ContractAttachment : 产出
```

---

## 8. 关键流程时序图

### 8.1 上传附件（先本体、后元数据）

```mermaid
sequenceDiagram
    autonumber
    actor U as 业务管理员
    participant SEC as AttachmentSection
    participant HK as useAttachments()
    participant DA as domain/attachment
    participant IDB as storage/attachmentStorage
    participant RD as appReducer
    participant LS as storage/appStorage
    participant TS as useToast()

    U->>SEC: 点击「上传附件」
    SEC->>SEC: inputRef.current.click()（隐藏 input，accept=ATTACHMENT_ACCEPT）
    U->>SEC: 选中「框架协议扫描件.pdf」(2.3 MB)
    SEC->>HK: upload(file)

    HK->>HK: 从 state 按 ownerId 找到合同，取 contractNo 快照
    HK->>DA: validateAttachmentFile({name, size, type})
    alt 校验不通过（类型/体积）
        DA-->>HK: '文件大小 15.2 MB 超过 10 MB 上限，请压缩后再上传'
        HK-->>SEC: {ok:false, error}
        SEC->>TS: toast.error(error)
        Note over HK,IDB: 未触碰 IndexedDB，未产生任何元数据
    else 校验通过
        DA-->>HK: null
        HK->>DA: createAttachment(input, {kind, id, contractNo}, operator, now)
        DA-->>HK: ContractAttachment（id / fileId=att_${id} / category='pdf'）
        HK->>SEC: setUploading(true) → 按钮 loading+disabled

        HK->>IDB: ① await putFile(fileId, file)
        IDB->>IDB: openAttachmentDb() → readwrite 事务 → store.put(blob, fileId)
        IDB->>IDB: 等待 tx.oncomplete（避免假成功）
        alt 写入失败（配额/IO/不可用）
            IDB-->>HK: throw AttachmentStorageError(code, 中文 message)
            HK-->>SEC: {ok:false, error: message}
            SEC->>TS: toast.error('本地存储空间不足，请删除部分附件或导出备份后清理')
            Note over RD: **不 dispatch 任何元数据** → 无孤儿元数据（FR-ATT-018）
        else 写入成功
            IDB-->>HK: void
            HK->>RD: ② dispatch(ADD_ATTACHMENT, meta)
            HK->>DA: uploadLogDetail(meta)
            DA-->>HK: '上传附件：框架协议扫描件.pdf（2.3 MB）'
            HK->>RD: ③ dispatch(APPEND_CONTRACT_LOG, {kind, id, log, now})
            RD-->>HK: 新 AppData（attachments +1，合同 logs +1，updatedAt 刷新）
            HK-->>SEC: {ok:true, message:'附件「框架协议扫描件.pdf」已上传'}
            SEC->>TS: toast.success(message)
            Note over RD,LS: AppProvider 的 useEffect 监听 state 变化
            RD->>LS: saveAppData(newState)（只含元数据，二进制不进 localStorage）
        end
    end
```

### 8.2 预览 / 下载（对象 URL 生命周期）

```mermaid
sequenceDiagram
    autonumber
    actor U as 经办人
    participant SEC as AttachmentSection
    participant HK as useAttachments()
    participant IDB as storage/attachmentStorage
    participant FU as utils/file
    participant BR as 浏览器

    Note over SEC: 挂载时批量探测缺失
    SEC->>HK: （effect）hasFiles(list.map(a=>a.fileId))
    HK->>IDB: hasFiles([...])
    IDB-->>HK: Set<存在的 fileId>
    HK-->>SEC: missingIds = 元数据 id 集合 → 缺失行显示「文件缺失」且预览/下载置灰

    alt 图片附件（png/jpg/jpeg）
        U->>SEC: 点击「预览」
        SEC->>HK: loadBlob(attachmentId)
        HK->>IDB: getFile(fileId)
        IDB-->>HK: Blob | undefined
        alt undefined（本体缺失）
            HK-->>SEC: undefined
            SEC->>BR: toast.error('文件本体缺失，无法预览')
        else Blob
            SEC->>SEC: revoke 旧 previewUrl（若有）
            SEC->>BR: URL.createObjectURL(blob) → setPreviewUrl(url)
            BR-->>U: 图片预览 Dialog（含「下载」「关闭」）
            U->>SEC: 关闭弹层
            SEC->>BR: URL.revokeObjectURL(url); setPreviewUrl(null)
        end
    else PDF 附件
        U->>SEC: 点击「预览」
        SEC->>HK: loadBlob(attachmentId)
        HK->>IDB: getFile(fileId)
        IDB-->>HK: Blob
        SEC->>FU: openBlobInNewTab(blob)
        FU->>BR: window.open(objectUrl, '_blank', 'noopener')
        BR-->>U: 新标签用浏览器内置 PDF 阅读器渲染（无第三方库）
        FU->>FU: pendingUrls.add(url); setTimeout(revokeObjectURL, 60_000)
        Note over SEC: 组件卸载时遍历 pendingUrlsRef 兜底 revoke
    else Word 附件（doc/docx）
        Note over SEC: 预览按钮 disabled + Tooltip「Word 文档不支持在线预览，请下载后查看」
    end

    U->>SEC: 点击「下载」（任意类型）
    SEC->>HK: loadBlob(attachmentId)
    HK->>IDB: getFile(fileId)
    IDB-->>HK: Blob
    SEC->>FU: downloadBlob(fileName, blob)
    FU->>BR: a[download=原始文件名].click() → setTimeout(revoke, 1000)
    BR-->>U: 保存到本地，二进制与文件名与上传原件一致
```

### 8.3 删除附件 / 级联删除合同 / 备份导入

```mermaid
sequenceDiagram
    autonumber
    actor U as 业务管理员
    participant SEC as AttachmentSection
    participant PG as 合同列表页
    participant AC as useContracts()
    participant HK as useAttachments()
    participant RD as appReducer
    participant IDB as storage/attachmentStorage
    participant DM as DataManagePage
    participant BK as domain/backup

    rect rgb(253, 236, 234)
    Note over U,IDB: ① 删除单个附件：先元数据 → 后本体
    U->>SEC: 点击「删除」
    SEC->>U: ConfirmDialog「删除附件」/「确定删除附件「框架协议扫描件.pdf」？删除后不可恢复。」
    U->>SEC: 确认
    SEC->>HK: remove(attachmentId)
    HK->>RD: ① dispatch(REMOVE_ATTACHMENT)
    HK->>RD: ② dispatch(APPEND_CONTRACT_LOG, '删除附件：框架协议扫描件.pdf')
    RD-->>SEC: 列表实时移除
    HK->>IDB: ③ await deleteFile(fileId)
    alt 本体删除失败
        IDB-->>HK: throw
        HK->>HK: console.warn（**不回滚、不阻断、不 toast**）
    end
    HK-->>SEC: {ok:true}
    SEC->>U: toast.success('附件「框架协议扫描件.pdf」已删除')
    end

    rect rgb(255, 244, 229)
    Note over U,IDB: ② 删除合同：级联清理（附件不构成删除阻断条件）
    U->>PG: 删除框架合同 FW-2026-001（ConfirmDialog 确认）
    PG->>AC: removeFramework(id)
    AC->>AC: canDeleteFramework() —— 只看名下业务合同，**与附件无关**
    AC->>RD: dispatch(DELETE_FRAMEWORK)
    AC->>RD: dispatch(REMOVE_RENEWAL_TASKS_BY_FRAMEWORK)（既有）
    AC->>RD: dispatch(REMOVE_ATTACHMENTS_BY_OWNER, {ownerKind:'framework', ownerId:id})
    AC->>IDB: void deleteFiles(fileIds).catch(console.warn)（fire-and-forget，方法保持同步签名）
    AC-->>PG: {ok:true, message:'框架合同 FW-2026-001 已删除'}
    Note over IDB: IndexedDB 无残留（FR-ATT-014）
    end

    rect rgb(232, 245, 233)
    Note over U,BK: ③ 备份导入：v1 兼容 + 附件合并
    U->>DM: 选择备份 JSON
    DM->>BK: parseAppData(text)
    BK->>BK: attachments **不列入必需字段** → v1 备份（无该字段）不报错
    BK->>BK: migrateAppData → attachments: asArray(undefined) = []（v1 兜底）
    BK-->>DM: {ok:true, stats:{frameworks, businesses, renewalTasks, attachments}}
    DM->>U: ConfirmDialog 展示「· 附件 12 个」
    U->>DM: 选择「覆盖导入」或「合并导入」
    DM->>AC: importData(data, mode)
    AC->>BK: mergeImported(current, imported, mode)
    alt merge
        BK->>BK: mergeAttachments(current, imported) —— 按 fileId 去重，冲突保留导入
    else replace
        BK->>BK: attachments = [...imported.attachments]
    end
    AC->>RD: dispatch(SET_DATA, merged)
    Note over SEC,IDB: 打开合同详情时 hasFiles 探测 → 无本体者显示「文件缺失」，预览/下载置灰、删除可用
    end
```

---

## 9. 有序任务列表

> **共 5 个任务**，按实现顺序执行。T-ATT-1 ~ T-ATT-4 交付 P0 完整闭环；T-ATT-5 为 P1 增强，可单独排期。

| 任务编号 | 所属层 | 任务描述 | 涉及文件 | 依赖 | 优先级 |
|---|---|---|---|---|---|
| **T-ATT-1** | 类型层 + 领域层（纯函数） | 落地 §1.1 全部类型增量（`SCHEMA_VERSION`=2、`LOG_ACTIONS`+2、附件枚举/常量/`ContractAttachment`、`AppData.attachments`、`ImportResult.stats.attachments`）；新建 `domain/attachment.ts` 全量函数（§2）；改造 `domain/backup.ts` 四个函数 + `migrateAttachment`；补齐因 `attachments` 必填而编译失败的 `demoData.ts` 与 `__tests__/factories.ts`。**产物零 React / 零浏览器 API，`npx tsc --noEmit` 必须通过，§2.3 断言必须全绿。** | `src/types/contract.ts`(改)、`src/domain/attachment.ts`(新)、`src/domain/backup.ts`(改)、`src/data/demoData.ts`(改)、`src/__tests__/factories.ts`(改) | — | **P0** |
| **T-ATT-2** | 持久化层 + 工具层 | 新建 `storage/attachmentStorage.ts`（§3 全部签名，Promise 化、单例 DB、**写事务等 `tx.oncomplete`**、三类错误码中文文案）；`utils/file.ts` 增加 `downloadBlob` / `openBlobInNewTab` / `blobToBase64` / `base64ToBlob`。自测：Chrome DevTools → Application → IndexedDB 能看到 `icms:attachments/files` 中的 Blob。 | `src/storage/attachmentStorage.ts`(新)、`src/utils/file.ts`(改) | T-ATT-1 | **P0** |
| **T-ATT-3** | 状态层 | `appReducer.ts` 新增 5 个 action 与 case（§5.1 代码可直接抄）；`AppProvider.tsx` 新增 `useAttachments` / `AttachmentActions` 并严格按 §4 的一致性顺序实现 `upload` / `remove` / `loadBlob` / `missingIds` 探测；改造 `removeFramework` / `removeBusiness` / `clearAll` 三处级联（保持同步签名）。 | `src/state/appReducer.ts`(改)、`src/state/AppProvider.tsx`(改) | T-ATT-1、T-ATT-2 | **P0** |
| **T-ATT-4** | UI 层 | 新建 `AttachmentSection.tsx`（上传按钮 + 隐藏 input + 行卡片列表 + 类型图标 + 空态 + 图片预览 Dialog + PDF 新标签 + 下载 + 删除 ConfirmDialog + 按钮可用性矩阵 + 对象 URL 三处 revoke）；`ContractDetailDialog.tsx` 注入组件并把 `maxWidth` 调为 `md`；`DataManagePage.tsx` 导入确认框补「X 个附件」统计。**完成即 P0 端到端闭环。** | `src/components/AttachmentSection.tsx`(新)、`src/components/ContractDetailDialog.tsx`(改)、`src/pages/DataManagePage.tsx`(改) | T-ATT-3 | **P0** |
| **T-ATT-5** | UI + 领域（P1 增强） | FR-ATT-016 导出「包含附件文件」开关（`blobToBase64` → 内联 JSON，导入时还原 `putFile`）；FR-ATT-017 两个列表页附件数角标（用 `attachmentCountMap`）；FR-ATT-019 附件备注编辑（`UPDATE_ATTACHMENT` + `noteLogDetail`）；FR-ATT-020 多文件批量上传（`uploadMany`，汇总「成功 3 个，失败 1 个」）。 | `src/pages/DataManagePage.tsx`(改)、`src/pages/FrameworkContractsPage.tsx`(改)、`src/pages/BusinessContractsPage.tsx`(改)、`src/components/AttachmentSection.tsx`(改)、`src/domain/backup.ts`(改) | T-ATT-4 | P1 |

### 9.1 任务依赖图

```mermaid
graph LR
    T1["T-ATT-1 类型 + 领域纯函数<br/>types · attachment.ts · backup.ts<br/>demoData · factories"] --> T2["T-ATT-2 持久化 + 工具<br/>attachmentStorage.ts · file.ts"]
    T1 --> T3["T-ATT-3 状态层<br/>appReducer · AppProvider(useAttachments)"]
    T2 --> T3
    T3 --> T4["T-ATT-4 UI 闭环 (P0)<br/>AttachmentSection · ContractDetailDialog · DataManage统计"]
    T4 --> T5["T-ATT-5 P1 增强<br/>本体备份 · 列表角标 · 备注 · 批量上传"]
    T1 -.-> QA["QA：Vitest<br/>attachment.ts 校验断言<br/>backup v1→v2 迁移<br/>appReducer 附件 action"]
    T4 -.-> QA
    style T1 fill:#e8f5e9,stroke:#2e7d32
    style T2 fill:#e8f5e9,stroke:#2e7d32
    style T5 fill:#f5f5f5,stroke:#9e9e9e,stroke-dasharray: 5 5
    style QA fill:#f3e5f5,stroke:#6a1b9a,stroke-dasharray: 5 5
```

---

## 10. 依赖包

### 10.1 新增依赖：**0 个** ✅

| 能力 | 实现方式（零新增依赖） |
|---|---|
| 文件本体存储 | 浏览器原生 `indexedDB` API（自行 Promise 化，约 120 行） |
| PDF 预览 | `URL.createObjectURL` + `window.open`，交浏览器内置 PDF 阅读器 |
| 图片预览 | MUI `Dialog` + `<img src={objectUrl}>` |
| Word 预览 | 不支持，降级为下载（按钮置灰 + Tooltip） |
| 文件下载 | 复用 `src/utils/file.ts` 的 anchor 下载模式，新增 `downloadBlob` |
| 类型图标 | 已装的 `@mui/icons-material`：`UploadFileIcon` `PictureAsPdfIcon` `ImageIcon` `DescriptionIcon` `DownloadIcon` `VisibilityIcon` `DeleteOutlineIcon` |
| 拖拽上传（P2） | 原生 `onDragOver` / `onDrop` 事件 |
| Base64 转换（P1） | `FileReader.readAsDataURL` / `atob`，浏览器原生 |

### 10.2 明确不引入（与 PRD §7.6 一致）

`pdf.js` · `react-pdf` · `mammoth` · `docx-preview` · `react-dropzone` · `file-saver` · `idb` / `dexie` · `localforage`

> 特别说明：`idb`（IndexedDB 的 Promise 封装，约 1KB）看似划算，但本项目只用到 put/get/delete/clear/getKey 五个操作，自封装约 120 行、可控可测，且团队明确要求"依赖要克制"。**不引入。**

---

## 11. 跨文件硬约定（新增 10 条，与 DESIGN.md §9 的 12 条并行生效）

| 编号 | 约定 | 违反后果 |
|---|---|---|
| **A9.13** | **`ownerId` 一律取合同的内部主键 `contract.id`，绝不取 `contractNo`** | 用户改合同编号后附件全部失联 |
| **A9.14** | **`fileId` 恒等于 `` `att_${id}` ``，唯一生成入口是 `makeFileId(id)`**，任何地方禁止手写拼接、生成后永不变更 | 元数据与本体对不上，附件全部变成「文件缺失」 |
| **A9.15** | **domain 层只接收 `{ name, size, type }`，绝不接收 `File` / `Blob`**；`File → AttachmentFileInput` 的拆解只发生在 `AppProvider.useAttachments` 内 | 破坏领域层零浏览器 API 铁律，QA 无法在 node 环境单测 |
| **A9.16** | **写入顺序：本体成功 → 元数据；删除顺序：元数据 → 本体（失败仅 `console.warn`）** | 产生孤儿元数据（点不开的死条目）或孤儿文件 |
| **A9.17** | **`attachmentStorage` 的写/删失败必须 `throw AttachmentStorageError`（与 `appStorage` 的"永不抛"风格刻意不同）**；读失败返回 `undefined` 不抛 | 上传失败感知不到 → 直接违反 A9.16 |
| **A9.18** | **对象 URL 必须 revoke**：图片预览在关闭/切换/卸载三处；PDF 新标签 60s 定时 + 卸载兜底；下载 1s 定时。**只允许 `AttachmentSection` 与 `utils/file.ts` 创建对象 URL** | 长时间使用后内存泄漏 |
| **A9.19** | **附件文案唯一来源**：日志文案走 `uploadLogDetail` / `deleteLogDetail`；体积文案走 `formatFileSize`；错误文案走 `AttachmentStorageError.message` 与 `validateAttachmentFile` 返回值。**UI 层不得自行拼接这四类文案** | 文案口径分裂，改一处漏三处 |
| **A9.20** | **`accept` 与校验白名单同源**：UI 用 `ATTACHMENT_ACCEPT`，domain 用 `ATTACHMENT_EXTS`，二者定义在 `types/contract.ts` 同一处、必须同步 | 用户能选中但传不上，体验割裂 |
| **A9.21** | **附件列表排序唯一入口 `attachmentsOf()`（上传时间倒序）**，组件不得自行 `sort` | 两处排序不一致 |
| **A9.22** | **组件禁止 import `@/storage/attachmentStorage`**，一律通过 `useAttachments()` | 破坏分层，无法统一保证 A9.16 顺序 |

---

## 12. 待明确事项（每条已给默认决策，不回复即采用）

| 编号 | 问题 | **默认决策（直接实现）** | 理由 |
|---|---|---|---|
| **A-ATT-1** | PRD 字段名 `fileSize`/`remark` 与本设计 `size`/`note` 不一致，以谁为准？ | **以本设计的 `size` / `note` 为准**；`migrateAttachment` 同时兼容读入 `fileSize` / `remark` | 与 `File.size`、`RenewalRecord.note` 命名对齐；兼容层成本仅两行 |
| **A-ATT-2** | 「文件缺失」用持久化字段 `missing` 还是运行时探测？ | **运行时探测**：`AttachmentSection` 挂载时对**当前合同的少量附件**批量 `hasFiles`；`ContractAttachment.missing` 字段保留但仅作导入兼容读入，不参与 UI 判定 | 探测只覆盖当前打开的合同（通常 <10 条），成本极低；且能覆盖"用户手动清了 IndexedDB"等持久化字段无法感知的场景；避免为同步 missing 引入全库遍历与额外 action |
| **A-ATT-3** | 上传/删除附件是否刷新合同的 `updatedAt`？ | **刷新**（`APPEND_CONTRACT_LOG` 同时更新 `updatedAt`） | 附件是合同资料的一部分，其变动属于"该合同有更新"；与日志留痕语义一致 |
| **A-ATT-4** | IndexedDB 完全不可用（隐私模式）时如何降级？ | **上传按钮 `disabled` + Tooltip「当前浏览器不支持本地附件存储（IndexedDB 不可用）」**；已有元数据仍正常展示但全部标「文件缺失」，允许删除元数据。**不阻断系统其余功能** | 附件是增量能力，不能让它拖垮主流程 |
| **A-ATT-5** | v2 备份被旧版本（v1 代码）导入怎么办？ | **只保证前向兼容（v1→v2），不保证后向**。v1 代码读 v2 备份时会忽略 `attachments` 字段，合同数据正常导入、附件丢失，**不报错** | 单机工具，用户升级后不会回退；`migrateAppData` 的 `asArray` 天然容错 |
| **A-ATT-6** | 同名文件重复上传是否去重/覆盖？ | **不去重、不覆盖，各自独立成条**（Q-ATT-9 已定），靠 `note` 区分「V1 / 已盖章版」 | 版本管理复杂度不划算 |
| **A-ATT-7** | merge 导入后出现"归属合同不存在"的孤儿元数据怎么办？ | **保留不清理**（详情页自然不显示），留给 P2 FR-ATT-023 的「清理孤儿附件」处理 | 导入过程静默删数据比留下孤儿更危险；孤儿只占少量 localStorage 空间 |

---

## 13. 验收自检清单（工程师提交前逐条勾）

**P0 基线**

- [ ] `npx tsc --noEmit` 零错误（`AppData.attachments` 必填带出的 5 处编译错误已全部修复）
- [ ] `npm run test:run` 全绿，含 §2.3 全部断言
- [ ] `src/domain/**`、`src/types/**` **grep 不到** `indexedDB` / `IDB` / `window` / `document` / `localStorage` / `File` / `Blob` / `createObjectURL`
- [ ] `src/components/**` **grep 不到** `@/storage/attachmentStorage`
- [ ] 框架合同详情、业务合同详情**两类都能**上传 / 预览 / 下载 / 删除，走的是同一个 `AttachmentSection`
- [ ] 上传 11MB PDF 被拦截且**不产生任何元数据**；上传 `.exe` 被拦截；上传 5MB `.docx` 成功
- [ ] 图片附件点预览弹层放大；PDF 点预览新标签打开；Word 预览按钮置灰且 Tooltip 正确
- [ ] 下载文件名 = 上传原名，二进制无损（用 `certutil -hashfile` 或 `fc /b` 比对上传前后文件一致）
- [ ] 删除附件走 `ConfirmDialog` 且提示语含具体文件名；确认后列表实时移除，IndexedDB 中对应 key 消失
- [ ] 上传/删除后，合同详情「操作日志」新增 `上传附件` / `删除附件` 条目，文案含文件名与体积
- [ ] **F5 刷新后附件仍可预览与下载**
- [ ] 删除框架/业务合同后，DevTools → IndexedDB 中其附件本体**无残留**；「清空全部数据」后 store 为空
- [ ] 导出 JSON 含 `attachments` 且 `schemaVersion: 2`
- [ ] **v1 旧备份（无 `attachments` 字段）导入不报错**，附件区显示空态
- [ ] 手动清空 IndexedDB 后重开详情，附件行显示「文件缺失」，预览/下载置灰、删除可用
- [ ] 反复打开关闭图片预览 20 次，DevTools → Memory 无对象 URL 持续增长
- [ ] MUI Dialog 内的 Tailwind 类（`flex gap-2 truncate`）生效，附件行文件名超长正确省略且 Tooltip 显示全名

**P1（T-ATT-5 完成后）**

- [ ] 导出勾选「包含附件文件」→ 清空 → 导入，附件本体完整还原、可预览
- [ ] 两个列表页附件数角标与详情内实际条数一致，为 0 时不显示
- [ ] 批量选择 4 个文件（含 1 个超大）→ 提示「成功 3 个，失败 1 个」，失败项单独说明原因
