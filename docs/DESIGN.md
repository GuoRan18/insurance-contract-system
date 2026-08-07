# 保险经纪公司合同管理系统 — 系统设计与任务分解（DESIGN.md）

> 文档版本：v1.0 ｜ 作者：高见远（架构师） ｜ 上游输入：`docs/PRD.md` v1.0
> 交付对象：寇豆码（工程师，一次性批量实现）、QA（Vitest 单测）
> 项目根目录：`insurance-contract-system/`
> **本文档为实现契约：文件路径、导出符号、函数签名一律以本文为准，工程师不得自行改名。**

---

## 0. 技术选型总览（已定，不推翻）

| 维度 | 选型 | 说明 |
|---|---|---|
| 构建 | Vite 5 | `@vitejs/plugin-react`，端口 5173 |
| 框架 | React 18.3 | 函数组件 + Hooks，无 class 组件 |
| 语言 | TypeScript 5.4 严格模式 | `strict: true`、`noUncheckedIndexedAccess: false`（避免过度啰嗦） |
| UI 组件 | MUI v5 (`@mui/material` + `@mui/icons-material`) | 表格用 `Table` 系列，**不用** DataGrid（Pro 版收费/体积大） |
| 原子样式 | Tailwind CSS v3 | 只用于布局/间距/文字排布，见 §9.7 |
| 路由 | react-router-dom v6（`HashRouter`） | HashRouter 保证 `dist/index.html` 双击也能跑 |
| 日期 | dayjs | **不装** `@mui/x-date-pickers`，日期输入用原生 `<TextField type="date">`，天然产出 `YYYY-MM-DD` |
| 状态 | React Context + `useReducer` | 见 §1.2 选型理由 |
| 持久化 | localStorage（单 key，全量 JSON） | 带 `schemaVersion` |
| 测试 | Vitest（+ jsdom） | 领域层为纯函数，零 React 依赖，直接单测 |

---

## 1. 架构分层

### 1.1 分层图

```mermaid
flowchart TB
    subgraph L1["① UI 层 (React / MUI / Tailwind)"]
        P["src/pages/*<br/>Dashboard · Framework · Business<br/>RenewalTodo · RelationQuery · DataManage"]
        C["src/components/*<br/>AppLayout · ui · ConfirmDialog<br/>FrameworkFormDialog · BusinessFormDialog<br/>RenewalDialog · ContractDetailDialog"]
        P --> C
    end

    subgraph L2["② 状态层 (React Context + useReducer)"]
        PR["src/state/AppProvider.tsx<br/>AppProvider · useAppData · useContracts"]
        RD["src/state/appReducer.ts<br/>appReducer(state, action) —— 纯函数"]
        SB["src/state/SnackbarProvider.tsx<br/>useToast"]
        PR --> RD
    end

    subgraph L3["③ 领域逻辑层 (纯函数 · 零 React 依赖 · 可直接单测)"]
        D1["dateUtils.ts"]
        D2["status.ts"]
        D3["contractOps.ts"]
        D4["renewal.ts"]
        D5["query.ts"]
        D6["csv.ts"]
        D7["backup.ts"]
    end

    subgraph L4["④ 持久化层"]
        ST["src/storage/appStorage.ts<br/>loadAppData / saveAppData / clearAppData"]
        LS[("localStorage<br/>key: icms:appData")]
        ST --> LS
    end

    T["src/types/contract.ts<br/>全项目唯一类型与枚举来源"]

    L1 -->|"dispatch / 调用 hook 方法"| L2
    L1 -.->|"只读调用：格式化 · 派生计算"| L3
    L2 -->|"编排：调用纯函数产出新实体"| L3
    L2 -->|"每次 state 变更后落盘"| L4
    L3 -.-> T
    L2 -.-> T
    L1 -.-> T
    L4 -.-> T

    style L3 fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    style L4 fill:#fff3e0,stroke:#ef6c00
    style T fill:#e3f2fd,stroke:#1565c0
```

**铁律**

1. `src/domain/**` 与 `src/types/**` **不得 import react / @mui / react-router / 任何浏览器 API（含 localStorage、window、document）**。唯一允许的外部依赖是 `dayjs`。这样 QA 可以 `import { calcExpiryDate } from '@/domain/dateUtils'` 直接在 node 环境跑。
2. 所有"业务判断"（状态推导、预警等级、编号生成、佣金计算、待办幂等、校验、CSV/JSON 序列化）**必须**落在 `src/domain/`，组件里不允许出现 `if (daysLeft <= 7)` 这类硬编码。
3. `appReducer` 只做**数据装配**（增删改数组、替换对象），不做业务计算；业务计算在调用 dispatch 之前由 `useContracts()` 里的方法调用 domain 完成。这样 reducer 也是纯函数、可单测。
4. 组件只通过 `useAppData()` / `useContracts()` / `useToast()` 三个 hook 与外界交互，不直接 import `appStorage`。

### 1.2 状态方案选型：Context + useReducer（不用 Zustand）

| 对比项 | 结论 |
|---|---|
| 数据规模 | 全量数据是**单个 `AppData` 对象**（三个数组 + settings），单机场景数据量在千条以内，一次性放在一个 Provider 里完全够用 |
| 渲染性能 | 页面之间靠路由切换，同屏订阅者不多；不存在高频局部更新，Context 重渲染代价可接受 |
| 依赖克制 | 团队明确要求"依赖要克制"，Context 是 React 内置，零安装成本、零版本风险 |
| 可测性 | 把 reducer 抽成独立纯函数 `appReducer`，测试等价于 Zustand 的 store 测试，无损失 |
| 结论 | **Context + useReducer**。若未来数据量暴涨再迁 Zustand，迁移面仅限 `src/state/`，UI 层不受影响（因为 UI 只依赖 hook 签名） |

---

## 2. 完整文件列表

> 共 **40 个文件**。路径相对项目根目录。`*` 标注的是纯函数文件（QA 单测重点）。

### 2.1 根目录与配置（8）

| 相对路径 | 职责 | 主要导出符号 / 关键内容 |
|---|---|---|
| `package.json` | 依赖与脚本 | `scripts: dev / build / preview / test / test:run / typecheck` |
| `index.html` | Vite 入口 HTML | `<div id="root">`、`<title>保险经纪合同管理系统</title>`、`lang="zh-CN"` |
| `vite.config.ts` | Vite + Vitest 配置 | `defineConfig`：react 插件、`resolve.alias['@'] = /src`、`test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.ts(x)'] }` |
| `tsconfig.json` | TS 配置（单文件，含 vite.config） | `strict: true`、`paths: { "@/*": ["./src/*"] }`、`include: ["src", "vite.config.ts"]`、`types: ["vitest/globals", "node"]` |
| `tailwind.config.js` | Tailwind 配置 | `content`、**`corePlugins: { preflight: false }`**、`theme.extend.colors.warn.{red,orange,yellow,green}` |
| `postcss.config.js` | PostCSS | `plugins: { tailwindcss: {}, autoprefixer: {} }` |
| `.gitignore` | 忽略项 | `node_modules dist .DS_Store *.local coverage` |
| `README.md` | 使用说明 | 安装/启动/构建/测试、目录说明、功能清单、数据备份说明 |

### 2.2 应用入口与主题（4）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/main.tsx` | 挂载根节点，装配 Provider 栈 | 默认无导出。顺序：`StyledEngineProvider injectFirst` → `ThemeProvider` → `CssBaseline` → `SnackbarProvider` → `AppProvider` → `HashRouter` → `<App/>` |
| `src/App.tsx` | 路由表 + 布局 | `export default function App()`；`<Routes>` 六条路由包在 `<AppLayout>` 内 |
| `src/index.css` | 全局样式 | `@tailwind base/components/utilities` + 少量滚动条/打印样式 |
| `src/theme.ts` | MUI 主题 | `export const theme: Theme`（中文字体栈、primary `#1565c0`、`MuiButton.defaultProps.disableElevation`、`MuiTextField.defaultProps.size='small'`） |

### 2.3 类型（1）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/types/contract.ts` * | **全项目唯一类型与枚举来源**，见 §3 完整代码 | `SCHEMA_VERSION` `ContractKind` `CONTRACT_TYPES` `ContractType` `RENEWAL_MODES` `RenewalMode` `INSURANCE_TYPES` `InsuranceType` `FRAMEWORK_STATUSES` `FrameworkStatus` `BUSINESS_STATUSES` `BusinessStatus` `AUTO_STATUSES` `MANUAL_STATUSES` `PERFORMANCE_STATUSES` `PerformanceStatus` `PAYMENT_STATUSES` `PaymentStatus` `WARNING_LEVELS` `WarningLevel` `WARNING_META` `LOG_ACTIONS` `LogAction` `DateString` `DateTimeString` `LogEntry` `RenewalRecord` `FrameworkContract` `BusinessContract` `RENEWAL_TASK_STATUSES` `RenewalTaskStatus` `RenewalTask` `AppSettings` `AppData` `FrameworkFormValues` `BusinessFormValues` `FrameworkFilter` `BusinessFilter` `EMPTY_FRAMEWORK_FILTER` `EMPTY_BUSINESS_FILTER` `WarningItem` `DashboardStats` `RelationSummary` `FieldError` `ValidationResult` `ImportResult` `DEFAULTS` `FRAMEWORK_FIELD_LABELS` `BUSINESS_FIELD_LABELS` |

### 2.4 领域层 · 纯函数（7）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/domain/dateUtils.ts` * | 日期计算（唯一允许 import dayjs 的地方之一） | `todayStr` `isValidDateString` `toDateString` `addMonths` `calcExpiryDate` `daysUntil` `compareDateStr` `nowIso` `yearOf` |
| `src/domain/status.ts` * | 预警等级 + 状态推导 + 状态机 | `getWarningLevel` `deriveFrameworkStatus` `deriveBusinessStatus` `FRAMEWORK_TRANSITIONS` `BUSINESS_TRANSITIONS` `canTransition` `applyTransition` `refreshFrameworkStatuses` `refreshBusinessStatuses` |
| `src/domain/contractOps.ts` * | 编号/佣金/实体工厂/更新差异日志/校验/删除守卫 | `makeLog` `nextContractNo` `calcCommission` `emptyFrameworkForm` `emptyBusinessForm` `toFrameworkForm` `toBusinessForm` `createFrameworkContract` `updateFrameworkContract` `createBusinessContract` `updateBusinessContract` `describeChanges` `validateFramework` `validateBusiness` `canDeleteFramework` |
| `src/domain/renewal.ts` * | 续签待办生成（幂等）与续签执行 | `renewalTaskKey` `shouldGenerateRenewalTask` `generateRenewalTasks` `renewFramework` `startRenewal` `completeRenewalTask` `closeRenewalTask` |
| `src/domain/query.ts` * | 筛选/排序/汇总/预警清单/看板统计 | `filterFrameworks` `filterBusinesses` `compareWarning` `buildWarningList` `calcDashboardStats` `findBusinessesByFrameworkNo` `summarizeBusinesses` `uniqueInsurers` `uniqueClients` |
| `src/domain/csv.ts` * | CSV 序列化 | `escapeCsvCell` `toCsv` `frameworksToCsv` `businessesToCsv` `renewalTasksToCsv` |
| `src/domain/backup.ts` * | JSON 备份/还原/迁移/空数据 | `createEmptyAppData` `serializeAppData` `parseAppData` `migrateAppData` `mergeImported` |

### 2.5 持久化层（1）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/storage/appStorage.ts` | localStorage 读写（唯一接触 `window.localStorage` 的文件） | `STORAGE_KEY` `isStorageAvailable` `loadAppData` `saveAppData` `clearAppData` |

### 2.6 状态层（3）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/state/appReducer.ts` * | 纯 reducer + Action 联合类型 | `AppAction` `appReducer` |
| `src/state/AppProvider.tsx` | Context、自动落盘、启动自检、业务编排 hook | `AppProvider` `useAppData` `useAppDispatch` `useContracts` |
| `src/state/SnackbarProvider.tsx` | 全局提示 | `SnackbarProvider` `useToast` |

### 2.7 工具（3）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/utils/format.ts` * | 展示层格式化（纯函数） | `formatMoney` `formatMoneyPlain` `formatPercent` `formatDateCN` `formatDateTimeCN` `formatDaysLeft` `truncate` |
| `src/utils/file.ts` | 浏览器文件下载/读取 | `downloadTextFile` `downloadCsv` `downloadJson` `readFileAsText` `timestampSuffix` |
| `src/utils/id.ts` | ID 生成 | `newId` |

### 2.8 通用组件（7）

| 相对路径 | 职责 | 主要导出符号（含 Props 类型） |
|---|---|---|
| `src/components/AppLayout.tsx` | 侧边导航 + 顶栏 + 内容容器 | `AppLayout({ children })`；`NAV_ITEMS` |
| `src/components/ui.tsx` | 小型展示组件合集 | `StatCard` `StatusChip` `WarningChip` `DaysLeftText` `EmptyState` `SectionCard` `FieldRow` |
| `src/components/ConfirmDialog.tsx` | 通用二次确认（可要求输入原因） | `ConfirmDialog`、`ConfirmDialogProps` |
| `src/components/FrameworkFormDialog.tsx` | 框架合同新建/编辑表单弹窗 | `FrameworkFormDialog`、`FrameworkFormDialogProps` |
| `src/components/BusinessFormDialog.tsx` | 业务合同新建/编辑表单弹窗 | `BusinessFormDialog`、`BusinessFormDialogProps` |
| `src/components/RenewalDialog.tsx` | 续签操作弹窗（新生效日/新期限/操作人/备注） | `RenewalDialog`、`RenewalDialogProps` |
| `src/components/ContractDetailDialog.tsx` | 合同详情（要素 + 续签历史 + 日志时间线） | `ContractDetailDialog`、`ContractDetailDialogProps` |

### 2.9 页面（6）

| 相对路径 | 路由 | 职责 |
|---|---|---|
| `src/pages/DashboardPage.tsx` | `/` | 6 张统计卡 + 预警清单表（红→橙→黄）+ 快捷入口 |
| `src/pages/FrameworkContractsPage.tsx` | `/frameworks` | 筛选栏 + 表格 + 新建/编辑/查看/续签/终止/删除 + 导出 CSV |
| `src/pages/BusinessContractsPage.tsx` | `/businesses` | 筛选栏 + 表格 + 新建/编辑/查看/终止/删除 + 导出 CSV |
| `src/pages/RenewalTodoPage.tsx` | `/renewals` | 续签待办列表 + 完成（走续签弹窗）/ 关闭（填原因）+ 筛选 |
| `src/pages/RelationQueryPage.tsx` | `/relation` | 选框架编号 → 概要卡片 + 名下业务合同表 + 汇总 |
| `src/pages/DataManagePage.tsx` | `/data` | 导出 JSON / 导入 JSON / 导出 CSV / 清空 / 系统设置 / 注入演示数据 |

### 2.10 演示数据（1）

| 相对路径 | 职责 | 主要导出符号 |
|---|---|---|
| `src/data/demoData.ts` | 生成演示数据（相对"今天"动态生成，保证四种预警等级都能出现） | `buildDemoData(today?: DateString): AppData` |

---

## 3. 核心类型定义（`src/types/contract.ts` 完整代码）

> **一字不差可用**。工程师直接复制到 `src/types/contract.ts`。

```ts
/**
 * 保险经纪合同管理系统 —— 全局类型与枚举定义
 * 本文件是全项目唯一的类型来源，禁止在其它文件重复声明业务枚举。
 * 约束：本文件零运行时依赖（不 import 任何包）。
 */

/** 数据结构版本号，用于 localStorage / JSON 备份的迁移判断 */
export const SCHEMA_VERSION = 1;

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

/* ============================ 设置与根数据 ============================ */

export interface AppSettings {
  /** 我司签约主体名称，新建框架合同时的默认值 */
  signingEntity: string;
  /** 默认提前提醒天数 */
  defaultRemindDays: number;
  /** 默认操作人，用于日志留痕 */
  defaultOperator: string;
}

/** localStorage / JSON 备份的根结构 */
export interface AppData {
  schemaVersion: number;
  frameworkContracts: FrameworkContract[];
  businessContracts: BusinessContract[];
  renewalTasks: RenewalTask[];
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
  stats: { frameworks: number; businesses: number; renewalTasks: number };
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
  termMonths: '合同期限(月)', expiryDate: '到期日', status: '状态',
  renewalMode: '续签方式', remindDays: '提前提醒天数', businessScope: '业务范围',
  contactPerson: '对接人', contactPhone: '联系方式', remark: '备注',
};

export const BUSINESS_FIELD_LABELS: Record<string, string> = {
  contractNo: '合同编号', clientName: '客户名称', projectName: '项目名称',
  frameworkContractNo: '关联框架合同', insurer: '承保保险公司', insuranceType: '险种',
  sumInsured: '保额', premium: '保费', commissionRate: '佣金比例',
  commissionAmount: '佣金金额', policyNo: '保单号', insuranceStart: '保险起期',
  insuranceEnd: '保险止期', signDate: '签订日期', performanceStatus: '履约状态',
  paymentStatus: '回款状态', status: '状态', remindDays: '提前提醒天数',
  handler: '经办人', remark: '备注',
};
```

---

## 4. 领域层函数签名清单

> 全部为**纯函数**：同样输入必得同样输出、不改入参、不读全局时间（`today` 一律可注入）。
> 所有"今天"参数默认值统一走 `todayStr()`，测试时显式传入。

### 4.1 `src/domain/dateUtils.ts`

```ts
import dayjs from 'dayjs';
import type { DateString, DateTimeString } from '@/types/contract';
```

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `todayStr(): DateString` | 返回本地今天的 `'YYYY-MM-DD'` | 唯一读系统时间的函数；其它函数均把它作为默认参数 |
| `isValidDateString(s: unknown): s is DateString` | 是否合法 `YYYY-MM-DD` | 先正则 `/^\d{4}-\d{2}-\d{2}$/`，再 `dayjs(s, 'YYYY-MM-DD', true).isValid()`；`''`/`null`/`undefined`/`'2026-02-30'` 均返回 false |
| `toDateString(input: string \| number \| Date): DateString` | 任意可解析输入 → `YYYY-MM-DD` | 不可解析时返回 `''` |
| `addMonths(date: DateString, months: number): DateString` | 加/减整月 | 非法 date 原样返回；月末溢出由 dayjs 处理（`2026-01-31` + 1 月 = `2026-02-28`）；`months` 非整数先 `Math.trunc` |
| `calcExpiryDate(effectiveDate: DateString, termMonths: number): DateString` | **到期日 = 生效日 + 期限月 − 1 天**（期满日含当日，行业惯例） | `effectiveDate` 非法或 `termMonths <= 0` → 返回 `''`。**必过用例**：`calcExpiryDate('2026-01-01', 12) === '2026-12-31'`；`calcExpiryDate('2026-03-15', 6) === '2026-09-14'`；`calcExpiryDate('2026-01-31', 1) === '2026-02-27'` |
| `daysUntil(target: DateString, today: DateString = todayStr()): number` | `target − today` 的自然日差，正数=还剩，0=当天到期，负数=已过期 | 任一参数非法 → 返回 `Number.NaN`（调用方需用 `Number.isNaN` 兜底）。用 `dayjs(target).startOf('day').diff(dayjs(today).startOf('day'), 'day')` 避免时区/时分秒干扰 |
| `compareDateStr(a: DateString, b: DateString): number` | 字符串直接比较（`YYYY-MM-DD` 字典序 = 时间序） | 空串排最后 |
| `nowIso(): DateTimeString` | `new Date().toISOString()` | 供日志时间戳；所有需要"现在"的领域函数都接受 `now` 参数注入 |
| `yearOf(date: DateString = todayStr()): number` | 取年份数字 | 非法输入返回当前年 |

### 4.2 `src/domain/status.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `getWarningLevel(daysLeft: number, remindDays: number = DEFAULTS.defaultRemindDays): WarningLevel` | 预警分级 | `NaN` → `'green'`；`daysLeft <= 7`（含负数/已过期）→ `'red'`；`<= 30` → `'orange'`；`<= remindDays` → `'yellow'`；否则 `'green'`。**若 `remindDays < 30`，黄色区间为空，直接由橙跳绿**（不报错） |
| `deriveFrameworkStatus(c: FrameworkContract, today: DateString = todayStr()): FrameworkStatus` | 按到期日推导框架合同状态 | 若 `c.status ∈ MANUAL_STATUSES`（续签中/已续签/已终止）→ **原样返回**，不覆盖；否则：`daysLeft < 0` → 已到期，`daysLeft <= c.remindDays` → 即将到期，否则 生效中。`expiryDate` 非法 → 原样返回 `c.status` |
| `deriveBusinessStatus(c: BusinessContract, today: DateString = todayStr()): BusinessStatus` | 按保险止期推导业务合同状态 | 若 `c.status === '已终止'` → 原样返回；其余同上，目标日为 `insuranceEnd` |
| `FRAMEWORK_TRANSITIONS: Readonly<Record<FrameworkStatus, readonly FrameworkStatus[]>>` | 框架合同状态机邻接表 | 生效中→[即将到期,已到期,已终止]；即将到期→[已到期,续签中,已终止]；已到期→[续签中,已终止]；续签中→[已续签,已终止]；已续签→[生效中,已终止]；已终止→[] |
| `BUSINESS_TRANSITIONS: Readonly<Record<BusinessStatus, readonly BusinessStatus[]>>` | 业务合同状态机邻接表 | 生效中→[即将到期,已到期,已终止]；即将到期→[已到期,已终止]；已到期→[已终止]；已终止→[] |
| `canTransition(from: ContractStatus, to: ContractStatus, kind: ContractKind): boolean` | 状态流转合法性 | `from === to` → 返回 `true`（幂等，视为无操作）；未知状态 → `false` |
| `applyTransition<T extends FrameworkContract \| BusinessContract>(contract: T, to: ContractStatus, opts: { operator: string; reason?: string; kind: ContractKind; now?: DateTimeString }): { ok: true; contract: T } \| { ok: false; error: string }` | 校验并执行状态流转，写日志 | 非法流转返回 `{ ok:false, error:'不允许从「已终止」流转到「生效中」' }`；合法则返回**新对象**（不改入参），`status` 更新、`updatedAt` 更新、`logs` 追加一条 `action:'状态变更'`、`detail:'状态：生效中 → 已终止；原因：xxx'` |
| `refreshFrameworkStatuses(list: FrameworkContract[], today?: DateString, operator?: string, now?: DateTimeString): { list: FrameworkContract[]; changed: number }` | 批量刷新（应用启动/跨天时调用） | 只有状态实际变化的条目才产生新对象并追加日志（`detail:'到期自动流转：生效中 → 即将到期'`），未变化的**保持引用不变**以减少重渲染 |
| `refreshBusinessStatuses(list: BusinessContract[], today?: DateString, operator?: string, now?: DateTimeString): { list: BusinessContract[]; changed: number }` | 同上 | 同上 |

### 4.3 `src/domain/contractOps.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `makeLog(action: LogAction, operator: string, detail: string, now?: DateTimeString): LogEntry` | 构造日志条目 | `operator` 为空串时填 `DEFAULTS.defaultOperator`；`id` 用 `newId()` |
| `nextContractNo(kind: ContractKind, existingNos: string[], year: number = new Date().getFullYear()): string` | 生成下一个业务编号 | framework → `FW-{year}-{3位}`，business → `BZ-{year}-{4位}`。扫描 `existingNos` 中匹配 `^FW-{year}-(\d+)$` 的最大序号 +1；无匹配则从 1 开始；序号超过位数上限（如 1000）时自然增长为 4 位不截断。**必过用例**：`nextContractNo('framework', ['FW-2026-001','FW-2026-003','FW-2025-009'], 2026) === 'FW-2026-004'`；`nextContractNo('business', [], 2026) === 'BZ-2026-0001'` |
| `calcCommission(premium: number, rate: number): number` | 佣金 = 保费 × 比例%，保留 2 位小数 | 实现 `Math.round(premium * rate) / 100`。任一参数非有限数 → 返回 0；负数原样计算（允许冲销）。**必过用例**：`calcCommission(10000, 15) === 1500`；`calcCommission(1234.56, 12.5) === 154.32` |
| `emptyFrameworkForm(settings: AppSettings, existingNos: string[], today?: DateString): FrameworkFormValues` | 新建框架合同的初始表单值 | contractNo 自动生成；signingEntity 取设置；termMonths=12；signDate=effectiveDate=today；expiryDate 自动推算；expiryDateOverridden=false；remindDays 取设置 |
| `emptyBusinessForm(settings: AppSettings, existingNos: string[], today?: DateString, frameworkContractNo = ''): BusinessFormValues` | 新建业务合同的初始表单值 | 数值字段默认 0，commissionRate 默认 15，commissionOverridden=false |
| `toFrameworkForm(c: FrameworkContract): FrameworkFormValues` | 实体 → 表单值（编辑时用） | 深拷贝 `businessScope` 数组 |
| `toBusinessForm(c: BusinessContract): BusinessFormValues` | 实体 → 表单值 | — |
| `createFrameworkContract(values: FrameworkFormValues, operator: string, today?: DateString, now?: DateTimeString): FrameworkContract` | 表单值 → 新实体 | 补 `id/createdAt/updatedAt`；`renewalHistory: []`；`status` 由 `deriveFrameworkStatus` 以 `'生效中'` 为基准算出；`logs` 含一条 `action:'新建'`、`detail:'创建框架合同 FW-2026-001'`；若 `expiryDateOverridden === false` 则强制重算 `expiryDate` |
| `updateFrameworkContract(prev: FrameworkContract, values: FrameworkFormValues, operator: string, today?: DateString, now?: DateTimeString): FrameworkContract` | 合并表单值，生成差异日志 | 返回新对象；`createdAt/renewalHistory/id` 保留；`logs` 追加一条 `action:'编辑'`、`detail = describeChanges(...)`；**无任何字段变化时不追加日志且直接返回 `prev`**；若 `expiryDateOverridden === false` 则重算到期日；随后跑一次 `deriveFrameworkStatus` |
| `createBusinessContract(values, operator, today?, now?): BusinessContract` | 同上（业务合同） | `commissionOverridden === false` 时强制 `commissionAmount = calcCommission(premium, commissionRate)` |
| `updateBusinessContract(prev, values, operator, today?, now?): BusinessContract` | 同上 | 同上 |
| `describeChanges(prev: Record<string, unknown>, next: Record<string, unknown>, labels: Record<string, string>): string` | 生成"字段: 前值 → 后值"摘要，分号分隔 | 只比较 `labels` 里出现的键；数组用 `join('、')` 后比较；值为空串显示 `(空)`；无变化返回 `''`。**必过用例**：`describeChanges({premium:100},{premium:200},{premium:'保费'}) === '保费: 100 → 200'` |
| `validateFramework(values: FrameworkFormValues, existingNos: string[]): ValidationResult` | 框架合同必填与业务校验 | 校验项：contractNo 非空且不在 `existingNos`（调用方需先剔除自身编号）、格式不限制；insurerName/signingEntity/contractType/renewalMode 非空；signDate/effectiveDate 合法日期；termMonths 为 ≥1 的整数；expiryDate 合法且 `> effectiveDate`；remindDays 为 0~365 整数。全部通过返回 `{ ok:true, errors: [] }` |
| `validateBusiness(values: BusinessFormValues, existingNos: string[], frameworkNos: string[]): ValidationResult` | 业务合同校验 | 额外：`frameworkContractNo` 必须存在于 `frameworkNos`（否则"关联的框架合同不存在"）；sumInsured/premium ≥ 0；commissionRate 在 0~100；insuranceEnd 合法且 `>= insuranceStart` |
| `canDeleteFramework(framework: FrameworkContract, businesses: BusinessContract[]): { allowed: boolean; relatedCount: number; reason: string }` | 删除守卫 | 名下存在业务合同（`b.frameworkContractNo === framework.contractNo`）时 `allowed=false`、`reason='该框架合同下存在 N 份业务合同，请先删除或改挂后再删除'`；否则 `allowed=true, reason:''` |

### 4.4 `src/domain/renewal.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `renewalTaskKey(frameworkId: string, expiryDate: DateString): string` | 幂等键 `` `${frameworkId}::${expiryDate}` `` | — |
| `shouldGenerateRenewalTask(c: FrameworkContract, today?: DateString): boolean` | 单合同是否满足生成条件 | `renewalMode ∈ {自动续签, 需重新谈判}` **且** `daysUntil(expiryDate, today) <= c.remindDays`（含已过期的负数） **且** `status ∉ {已终止, 续签中, 已续签}`。`expiryDate` 非法 → false |
| `generateRenewalTasks(frameworks: FrameworkContract[], existingTasks: RenewalTask[], today: DateString = todayStr(), now?: DateTimeString): RenewalTask[]` | **只返回新增的**待办数组（不含已存在的） | 幂等：若 `existingTasks` 中已存在相同 `key` 的待办（**无论 open/completed/closed**）则跳过，避免关闭后反复重生成。**必过用例**：`generateRenewalTasks(fws, [], today)` 得到 N 条；把结果并入后再调一次必须返回 `[]` |
| `renewFramework(contract: FrameworkContract, opts: { newEffectiveDate: DateString; newTermMonths: number; newExpiryDate?: DateString; operator: string; note?: string; today?: DateString; now?: DateTimeString }): { ok: true; contract: FrameworkContract } \| { ok: false; error: string }` | 执行续签：进入新周期 | 校验 `newEffectiveDate` 合法、`newTermMonths >= 1`，否则 `ok:false`。成功时返回**新对象**：`effectiveDate/termMonths` 更新；`expiryDate = newExpiryDate ?? calcExpiryDate(...)`；`expiryDateOverridden = Boolean(newExpiryDate)`；`renewalHistory` 追加 `{ renewalDate: today, previousExpiryDate: 旧到期日, newExpiryDate, operator, note }`；`status` 置为 `deriveFrameworkStatus({...新值, status:'生效中'})`；`logs` 追加两条：`action:'续签'`（`detail:'续签完成：到期日 2026-12-31 → 2027-12-30；新生效日 2027-01-01'`）与 `action:'状态变更'`（`detail:'状态：续签中 → 生效中（新周期）'`）；`updatedAt` 更新 |
| `startRenewal(contract: FrameworkContract, operator: string, now?: DateTimeString): { ok: true; contract: FrameworkContract } \| { ok: false; error: string }` | 「启动续签」：状态 → 续签中 | 内部调 `applyTransition(contract,'续签中',{kind:'framework',...})`；从 `生效中` 直接启动为非法（状态机不允许），UI 上仅对 即将到期/已到期 暴露该操作 |
| `completeRenewalTask(task: RenewalTask, operator: string, now?: DateTimeString): RenewalTask` | 待办标记完成 | 返回新对象：`status='completed'`、`closedAt=now`、`operator`；已是 completed/closed 时原样返回 |
| `closeRenewalTask(task: RenewalTask, reason: string, operator: string, now?: DateTimeString): { ok: true; task: RenewalTask } \| { ok: false; error: string }` | 待办标记关闭 | `reason.trim() === ''` → `{ ok:false, error:'请填写关闭原因' }`；否则 `status='closed'`、`closeReason=reason.trim()`、`closedAt`、`operator` |

### 4.5 `src/domain/query.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `filterFrameworks(list: FrameworkContract[], filter: FrameworkFilter): FrameworkContract[]` | 多条件与筛选 | 空串条件视为不过滤；`keyword` 去空格后不区分大小写匹配 `contractNo/insurerName/contactPerson`；`expiryFrom/expiryTo` 闭区间；返回新数组，不改原数组 |
| `filterBusinesses(list: BusinessContract[], filter: BusinessFilter): BusinessContract[]` | 同上 | `keyword` 匹配 `contractNo/clientName/projectName/policyNo`；`clientName` 用**包含**匹配（便于模糊查客户） |
| `compareWarning(a: WarningItem, b: WarningItem): number` | 预警排序比较器 | 先按 `WARNING_META[level].order` 升序（红最前），同级按 `daysLeft` 升序（越紧急越前），再按 `targetDate` 升序，最后按 `contractNo` 升序保证稳定 |
| `buildWarningList(frameworks: FrameworkContract[], businesses: BusinessContract[], today: DateString = todayStr(), includeGreen = false): WarningItem[]` | 汇总两类合同的预警项并排序 | 排除 `status === '已终止'` 的框架与业务、排除 `status === '已续签'` 的框架；`includeGreen=false` 时过滤掉 `level==='green'`；结果已用 `compareWarning` 排序 |
| `calcDashboardStats(data: AppData, today: DateString = todayStr()): DashboardStats` | 看板 6 项指标 | `frameworkExpiring30`：`0 <= daysLeft <= 30` 且 `status ∉ {已终止, 已续签}`；`activePremiumTotal`/`commissionTotal`：仅统计 `status ∈ {生效中, 即将到期}` 的业务合同；金额结果 `Math.round(x*100)/100` 消除浮点误差 |
| `findBusinessesByFrameworkNo(businesses: BusinessContract[], frameworkContractNo: string): BusinessContract[]` | 关联查询 | 精确匹配；`frameworkContractNo` 为空串返回 `[]` |
| `summarizeBusinesses(list: BusinessContract[]): RelationSummary` | 汇总数量/保费/佣金/保额 | 空数组返回全 0；金额同样 `Math.round(x*100)/100` |
| `uniqueInsurers(frameworks: FrameworkContract[]): string[]` | 去重排序的保险公司列表（筛选下拉用） | 过滤空串，`localeCompare('zh-CN')` 排序 |
| `uniqueClients(businesses: BusinessContract[]): string[]` | 去重排序的客户列表 | 同上 |

### 4.6 `src/domain/csv.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `escapeCsvCell(v: unknown): string` | 单元格转义 | `null/undefined` → `''`；数组 `join('、')`；含 `, " \n \r` 或以空格开头时用双引号包裹并把 `"` 转义为 `""`；**以 `=`/`+`/`-`/`@` 开头的字符串前置 `'` 防 CSV 注入** |
| `toCsv(headers: string[], rows: unknown[][]): string` | 拼接 CSV 文本 | 行分隔 `\r\n`（Excel 友好）；**不含 BOM**（BOM 在 `downloadCsv` 里加，保持本函数纯净可测） |
| `frameworksToCsv(list: FrameworkContract[], today?: DateString): string` | 框架合同 CSV | 表头：`合同编号,保险公司,签约主体,合同类型,签订日期,生效日期,期限(月),到期日,剩余天数,状态,续签方式,提醒天数,业务范围,对接人,联系方式,备注` |
| `businessesToCsv(list: BusinessContract[], today?: DateString): string` | 业务合同 CSV | 表头：`合同编号,客户名称,项目名称,关联框架合同,承保保险公司,险种,保额,保费,佣金比例(%),佣金金额,保单号,保险起期,保险止期,剩余天数,签订日期,履约状态,回款状态,状态,经办人,备注` |
| `renewalTasksToCsv(list: RenewalTask[], today?: DateString): string` | 续签待办 CSV | 表头：`框架合同编号,保险公司,到期日,剩余天数,续签方式,待办状态,创建时间,处理时间,处理人,关闭原因` |

### 4.7 `src/domain/backup.ts`

| 签名 | 语义 | 边界条件 |
|---|---|---|
| `createEmptyAppData(): AppData` | 全新空数据 | `schemaVersion: SCHEMA_VERSION`，三个空数组，`settings` 取 `DEFAULTS` |
| `serializeAppData(data: AppData): string` | 导出 JSON 文本 | `JSON.stringify({ ...data, schemaVersion: SCHEMA_VERSION, exportedAt: nowIso() }, null, 2)` |
| `migrateAppData(raw: unknown): AppData` | 兼容旧版本/缺字段的容错补齐 | 缺失数组补 `[]`；缺失 settings 字段用 `DEFAULTS` 补齐；每条记录缺失的可选字段补默认值（`expiryDateOverridden ?? false`、`commissionOverridden ?? false`、`logs ?? []`、`renewalHistory ?? []`、`remindDays ?? 60`、`key ?? renewalTaskKey(...)`）；`schemaVersion` 统一写为当前值。**该函数不抛异常** |
| `parseAppData(rawText: string): ImportResult` | 解析并校验导入文本 | ① JSON.parse 失败 → `errors:['文件不是合法的 JSON 格式']`；② 不是对象或缺三个数组中任一 → `errors:['缺少 frameworkContracts 字段']` 等；③ 每条记录缺 `id`/`contractNo` → `errors:['第 3 条框架合同缺少合同编号']`（最多收集 20 条）；④ 编号重复 → 报错；⑤ 全部通过 → `{ ok:true, data: migrateAppData(obj), errors: [], stats }` |
| `mergeImported(current: AppData, imported: AppData, mode: 'replace' \| 'merge'): AppData` | 导入落库策略 | `replace`：整体替换（settings 也替换）；`merge`：按 `contractNo` 去重，**同编号以导入数据为准（覆盖）**，新编号追加，`renewalTasks` 按 `key` 去重；返回新对象 |

### 4.8 `src/utils/format.ts`（展示层纯函数，同样可单测）

| 签名 | 语义 |
|---|---|
| `formatMoney(v: number): string` | `¥1,234.56`；非有限数 → `¥0.00` |
| `formatMoneyPlain(v: number): string` | `1,234.56`（无货币符号，用于表格右对齐） |
| `formatPercent(v: number): string` | `15%` / `12.5%`（去掉多余的 `.0`） |
| `formatDateCN(d: DateString): string` | `2026-08-05`（空值 → `—`） |
| `formatDateTimeCN(d: DateTimeString): string` | `2026-08-05 11:48`（空值 → `—`） |
| `formatDaysLeft(n: number): string` | `n>0 → '剩 12 天'`；`n===0 → '今天到期'`；`n<0 → '已逾期 5 天'`；`NaN → '—'` |
| `truncate(s: string, max = 20): string` | 超长省略号 |

---

## 5. 数据结构与接口类图

```mermaid
classDiagram
    direction LR

    class AppData {
        +number schemaVersion
        +FrameworkContract[] frameworkContracts
        +BusinessContract[] businessContracts
        +RenewalTask[] renewalTasks
        +AppSettings settings
        +string exportedAt
    }

    class AppSettings {
        +string signingEntity
        +number defaultRemindDays
        +string defaultOperator
    }

    class FrameworkContract {
        +string id
        +string contractNo
        +string insurerName
        +string signingEntity
        +ContractType contractType
        +string signDate
        +string effectiveDate
        +number termMonths
        +string expiryDate
        +boolean expiryDateOverridden
        +FrameworkStatus status
        +RenewalMode renewalMode
        +number remindDays
        +InsuranceType[] businessScope
        +string contactPerson
        +string contactPhone
        +string remark
        +RenewalRecord[] renewalHistory
        +string createdAt
        +string updatedAt
        +LogEntry[] logs
    }

    class BusinessContract {
        +string id
        +string contractNo
        +string clientName
        +string projectName
        +string frameworkContractNo
        +string insurer
        +InsuranceType insuranceType
        +number sumInsured
        +number premium
        +number commissionRate
        +number commissionAmount
        +boolean commissionOverridden
        +string policyNo
        +string insuranceStart
        +string insuranceEnd
        +string signDate
        +PerformanceStatus performanceStatus
        +PaymentStatus paymentStatus
        +BusinessStatus status
        +number remindDays
        +string handler
        +string remark
        +string createdAt
        +string updatedAt
        +LogEntry[] logs
    }

    class RenewalRecord {
        +string id
        +string renewalDate
        +string previousExpiryDate
        +string newExpiryDate
        +string operator
        +string note
    }

    class LogEntry {
        +string id
        +string timestamp
        +string operator
        +LogAction action
        +string detail
    }

    class RenewalTask {
        +string id
        +string key
        +string frameworkId
        +string frameworkContractNo
        +string insurerName
        +string expiryDate
        +RenewalMode renewalMode
        +RenewalTaskStatus status
        +string createdAt
        +string closedAt
        +string closeReason
        +string operator
    }

    class WarningItem {
        +string id
        +ContractKind kind
        +string contractId
        +string contractNo
        +string title
        +string targetDate
        +number daysLeft
        +WarningLevel level
        +ContractStatus status
    }

    AppData "1" *-- "1" AppSettings : 包含
    AppData "1" *-- "0..*" FrameworkContract : 包含
    AppData "1" *-- "0..*" BusinessContract : 包含
    AppData "1" *-- "0..*" RenewalTask : 包含
    FrameworkContract "1" *-- "0..*" RenewalRecord : renewalHistory
    FrameworkContract "1" *-- "0..*" LogEntry : logs
    BusinessContract "1" *-- "0..*" LogEntry : logs
    BusinessContract "0..*" --> "1" FrameworkContract : frameworkContractNo 外键
    RenewalTask "0..*" --> "1" FrameworkContract : frameworkId 外键
    WarningItem ..> FrameworkContract : 由...派生
    WarningItem ..> BusinessContract : 由...派生

    class DateUtils {
        <<module 纯函数>>
        +todayStr() string
        +isValidDateString(s) boolean
        +addMonths(date, months) string
        +calcExpiryDate(effectiveDate, termMonths) string
        +daysUntil(target, today) number
        +nowIso() string
    }

    class StatusDomain {
        <<module 纯函数>>
        +getWarningLevel(daysLeft, remindDays) WarningLevel
        +deriveFrameworkStatus(c, today) FrameworkStatus
        +deriveBusinessStatus(c, today) BusinessStatus
        +canTransition(from, to, kind) boolean
        +applyTransition(contract, to, opts) TransitionResult
        +refreshFrameworkStatuses(list, today) RefreshResult
        +refreshBusinessStatuses(list, today) RefreshResult
    }

    class ContractOps {
        <<module 纯函数>>
        +nextContractNo(kind, existingNos, year) string
        +calcCommission(premium, rate) number
        +createFrameworkContract(values, operator) FrameworkContract
        +updateFrameworkContract(prev, values, operator) FrameworkContract
        +createBusinessContract(values, operator) BusinessContract
        +updateBusinessContract(prev, values, operator) BusinessContract
        +validateFramework(values, existingNos) ValidationResult
        +validateBusiness(values, existingNos, frameworkNos) ValidationResult
        +canDeleteFramework(framework, businesses) DeleteGuard
        +describeChanges(prev, next, labels) string
        +makeLog(action, operator, detail) LogEntry
    }

    class RenewalDomain {
        <<module 纯函数>>
        +renewalTaskKey(frameworkId, expiryDate) string
        +shouldGenerateRenewalTask(c, today) boolean
        +generateRenewalTasks(frameworks, existing, today) RenewalTask[]
        +renewFramework(contract, opts) RenewResult
        +startRenewal(contract, operator) TransitionResult
        +completeRenewalTask(task, operator) RenewalTask
        +closeRenewalTask(task, reason, operator) CloseResult
    }

    class QueryDomain {
        <<module 纯函数>>
        +filterFrameworks(list, filter) FrameworkContract[]
        +filterBusinesses(list, filter) BusinessContract[]
        +buildWarningList(fws, bcs, today) WarningItem[]
        +calcDashboardStats(data, today) DashboardStats
        +findBusinessesByFrameworkNo(list, no) BusinessContract[]
        +summarizeBusinesses(list) RelationSummary
    }

    class BackupDomain {
        <<module 纯函数>>
        +createEmptyAppData() AppData
        +serializeAppData(data) string
        +parseAppData(rawText) ImportResult
        +migrateAppData(raw) AppData
        +mergeImported(current, imported, mode) AppData
    }

    class AppStorage {
        <<module 副作用>>
        +STORAGE_KEY string
        +isStorageAvailable() boolean
        +loadAppData() AppData
        +saveAppData(data) void
        +clearAppData() void
    }

    class AppProvider {
        <<React Context>>
        +useAppData() AppData
        +useAppDispatch() Dispatch
        +useContracts() ContractActions
    }

    class ContractActions {
        <<hook 返回值>>
        +addFramework(values) Result
        +editFramework(id, values) Result
        +removeFramework(id) Result
        +terminateFramework(id, reason) Result
        +startFrameworkRenewal(id) Result
        +renewFrameworkById(id, opts) Result
        +addBusiness(values) Result
        +editBusiness(id, values) Result
        +removeBusiness(id) Result
        +terminateBusiness(id, reason) Result
        +completeTask(taskId, renewOpts) Result
        +closeTask(taskId, reason) Result
        +refreshAll() void
        +updateSettings(patch) void
        +importData(data, mode) void
        +clearAll() void
        +loadDemo() void
    }

    AppProvider ..> AppStorage : 落盘/加载
    AppProvider ..> ContractActions : 提供
    ContractActions ..> ContractOps : 调用
    ContractActions ..> RenewalDomain : 调用
    ContractActions ..> StatusDomain : 调用
    AppStorage ..> BackupDomain : migrateAppData
    QueryDomain ..> StatusDomain : getWarningLevel
    StatusDomain ..> DateUtils : daysUntil
    ContractOps ..> DateUtils : calcExpiryDate
    RenewalDomain ..> DateUtils : calcExpiryDate
    RenewalDomain ..> StatusDomain : applyTransition
```

---

## 6. 关键流程时序图

### 6.1 新建业务合同并关联框架合同

```mermaid
sequenceDiagram
    autonumber
    actor U as 经办人
    participant PG as BusinessContractsPage
    participant DLG as BusinessFormDialog
    participant OPS as domain/contractOps
    participant AC as useContracts()
    participant RD as appReducer
    participant ST as storage/appStorage
    participant TS as useToast()

    U->>PG: 点击「+ 新建业务合同」
    PG->>OPS: emptyBusinessForm(settings, existingNos, today)
    OPS->>OPS: nextContractNo('business', existingNos, 2026)
    OPS-->>PG: BusinessFormValues(contractNo='BZ-2026-0007')
    PG->>DLG: open=true, initialValues, frameworkOptions
    DLG-->>U: 弹出表单（关联框架合同为下拉，选项来自 frameworkContracts）

    U->>DLG: 选择框架合同 FW-2026-002 / 填写客户·项目·险种
    U->>DLG: 输入 保费=200000
    DLG->>OPS: calcCommission(200000, 15)
    OPS-->>DLG: 30000
    DLG->>DLG: setValues({commissionAmount:30000}) 仅当 commissionOverridden=false
    Note over DLG: 用户若手动改佣金金额 → commissionOverridden=true，此后不再自动覆盖

    U->>DLG: 点击「保存」
    DLG->>OPS: validateBusiness(values, existingNos, frameworkNos)
    alt 校验失败
        OPS-->>DLG: {ok:false, errors:[{field:'clientName', message:'请填写客户名称'}]}
        DLG-->>U: 字段级红色错误提示，弹窗不关闭
    else 校验通过
        OPS-->>DLG: {ok:true, errors:[]}
        DLG->>AC: addBusiness(values)
        AC->>OPS: createBusinessContract(values, operator, today, now)
        OPS->>OPS: 补 id/createdAt/updatedAt；重算佣金；deriveBusinessStatus；makeLog('新建')
        OPS-->>AC: BusinessContract
        AC->>RD: dispatch({type:'ADD_BUSINESS', payload})
        RD-->>AC: 新的 AppData（不可变更新）
        AC-->>DLG: {ok:true}
        DLG->>PG: onClose()
        PG->>TS: toast.success('业务合同 BZ-2026-0007 已创建')
    end

    Note over RD,ST: AppProvider 的 useEffect 监听 state 变化
    RD->>ST: saveAppData(newState)
    ST->>ST: localStorage.setItem('icms:appData', JSON.stringify(data))
```

### 6.2 续签待办生成 → 完成续签 → 状态回到「生效中」

```mermaid
sequenceDiagram
    autonumber
    actor U as 业务管理员
    participant APP as AppProvider(启动/跨天)
    participant RN as domain/renewal
    participant STA as domain/status
    participant RD as appReducer
    participant TD as RenewalTodoPage
    participant DLG as RenewalDialog
    participant AC as useContracts()
    participant ST as storage/appStorage

    Note over APP: ① 应用启动或检测到日期跨天
    APP->>ST: loadAppData()
    ST-->>APP: AppData（已 migrateAppData 容错补齐）
    APP->>STA: refreshFrameworkStatuses(frameworks, today, '系统')
    STA->>STA: deriveFrameworkStatus 逐条推导；变化则追加「状态变更」日志
    STA-->>APP: {list: 生效中→即将到期, changed: 3}
    APP->>STA: refreshBusinessStatuses(businesses, today, '系统')
    STA-->>APP: {list, changed}
    APP->>RN: generateRenewalTasks(frameworks, existingTasks, today)
    RN->>RN: 逐条 shouldGenerateRenewalTask + key 去重（key = id::expiryDate）
    RN-->>APP: 仅新增的 RenewalTask[]（已存在的一律跳过 → 幂等）
    APP->>RD: dispatch({type:'REFRESH', payload:{today}})
    RD-->>APP: 新 AppData
    APP->>ST: saveAppData(...)

    Note over U,TD: ② 处理待办
    U->>TD: 打开「续签待办」页
    TD-->>U: 列表：FW-2026-002 / 平安财险 / 2026-09-30 / 剩 56 天 / 黄 / open
    U->>TD: 点击「完成续签」
    TD->>DLG: open=true, framework=FW-2026-002
    DLG-->>U: 预填 新生效日 = 旧到期日+1天，新期限 = 12 月，自动算出新到期日
    U->>DLG: 确认操作人 + 备注，点击「确认续签」

    DLG->>AC: completeTask(taskId, {newEffectiveDate, newTermMonths, operator, note})
    AC->>RN: startRenewal(framework, operator)
    RN->>STA: applyTransition(framework,'续签中',{kind:'framework'})
    STA->>STA: canTransition('即将到期','续签中','framework') → true
    STA-->>RN: {ok:true, contract: status='续签中' + 状态变更日志}
    RN-->>AC: {ok:true, contract}
    AC->>RN: renewFramework(contract, {newEffectiveDate, newTermMonths, operator, note})
    RN->>RN: 新 expiryDate = calcExpiryDate(newEffectiveDate, newTermMonths)
    RN->>RN: renewalHistory.push({renewalDate, previousExpiryDate, newExpiryDate, operator, note})
    RN->>RN: status: 续签中 → 已续签 → 生效中（新周期）；写 2 条日志
    RN-->>AC: {ok:true, contract: status='生效中', expiryDate='2027-09-30'}
    AC->>RN: completeRenewalTask(task, operator)
    RN-->>AC: RenewalTask(status='completed', closedAt, operator)
    AC->>RD: dispatch({type:'UPDATE_FRAMEWORK'}) + dispatch({type:'UPDATE_RENEWAL_TASK'})
    RD-->>AC: 新 AppData
    AC->>ST: saveAppData(...)
    TD-->>U: Snackbar「FW-2026-002 续签完成，新到期日 2027-09-30」；待办移入「已完成」筛选

    Note over RN: ③ 下次刷新时，新到期日距今 > remindDays → shouldGenerateRenewalTask=false，不会重复生成；<br/>即使将来再次进入提醒期，key 变为 id::2027-09-30 与旧 key 不同，会生成新一轮待办
```

---

## 7. 有序任务列表

> **共 5 个任务**，按「可批量执行」分组。工程师按 T1 → T5 顺序实现，每个任务内部的文件可一次性批量创建。

| 任务编号 | 任务描述 | 涉及文件 | 依赖任务 | 优先级 | 建议实现顺序 |
|---|---|---|---|---|---|
| **T1** | **脚手架与全局配置**：初始化 Vite+React+TS 工程，装依赖，配好 Tailwind 与 MUI 共存（`corePlugins.preflight:false` + `StyledEngineProvider injectFirst`），配置路径别名 `@`、Vitest，写 MUI 主题与全局样式，搭好 Provider 栈与空路由骨架（6 个页面先用占位组件），确保 `npm run dev` 能跑起来、`npm run build` 能过。附 README。 | `package.json`、`index.html`、`vite.config.ts`、`tsconfig.json`、`tailwind.config.js`、`postcss.config.js`、`.gitignore`、`README.md`、`src/main.tsx`、`src/App.tsx`、`src/index.css`、`src/theme.ts` | — | P0 | 1 |
| **T2** | **类型层 + 领域纯函数层 + 工具层**：完整落地 §3 类型代码与 §4 全部函数签名。**此任务产物零 React 依赖**，是 QA 单测的主战场。实现完毕后应能 `npx tsc --noEmit` 通过。 | `src/types/contract.ts`、`src/domain/dateUtils.ts`、`src/domain/status.ts`、`src/domain/contractOps.ts`、`src/domain/renewal.ts`、`src/domain/query.ts`、`src/domain/csv.ts`、`src/domain/backup.ts`、`src/utils/format.ts`、`src/utils/file.ts`、`src/utils/id.ts` | T1 | P0 | 2 |
| **T3** | **持久化层 + 状态层 + 演示数据**：localStorage 读写（含损坏容错、`migrateAppData` 兜底），纯 reducer，`AppProvider`（挂载即 `REFRESH`、state 变更即落盘、跨天自动刷新），`SnackbarProvider`，以及相对"今天"动态生成的演示数据（覆盖红/橙/黄/绿四级 + 各种续签方式 + 已终止样本）。 | `src/storage/appStorage.ts`、`src/state/appReducer.ts`、`src/state/AppProvider.tsx`、`src/state/SnackbarProvider.tsx`、`src/data/demoData.ts` | T2 | P0 | 3 |
| **T4** | **通用组件层**：布局导航、展示原子组件、二次确认弹窗、两个表单弹窗（含自动推算/覆盖标记联动 + 字段级校验提示）、续签弹窗、详情弹窗（要素 + 续签历史 + 日志时间线）。 | `src/components/AppLayout.tsx`、`src/components/ui.tsx`、`src/components/ConfirmDialog.tsx`、`src/components/FrameworkFormDialog.tsx`、`src/components/BusinessFormDialog.tsx`、`src/components/RenewalDialog.tsx`、`src/components/ContractDetailDialog.tsx` | T3 | P0 | 4 |
| **T5** | **页面层与集成**：6 个页面全部实现（筛选/表格/分页/行操作/导出/统计/关联/数据管理），把 `App.tsx` 的占位组件替换为真实页面，跑通端到端：新建→预警→待办→续签→导出→清空→导入还原。 | `src/pages/DashboardPage.tsx`、`src/pages/FrameworkContractsPage.tsx`、`src/pages/BusinessContractsPage.tsx`、`src/pages/RenewalTodoPage.tsx`、`src/pages/RelationQueryPage.tsx`、`src/pages/DataManagePage.tsx`、`src/App.tsx`（改） | T4 | P0 | 5 |

### 7.1 任务依赖图

```mermaid
graph LR
    T1["T1 脚手架与全局配置<br/>configs · main · App骨架 · theme · css"] --> T2["T2 类型层 + 领域纯函数 + 工具<br/>types · domain×7 · utils×3"]
    T2 --> T3["T3 持久化 + 状态 + 演示数据<br/>storage · reducer · Provider×2 · demoData"]
    T3 --> T4["T4 通用组件<br/>Layout · ui · 弹窗×4"]
    T4 --> T5["T5 页面与集成<br/>pages×6 · App路由接线"]
    T2 -.-> QA["QA：Vitest 单测<br/>重点覆盖 domain/**"]
    T5 -.-> QA
    style T2 fill:#e8f5e9,stroke:#2e7d32
    style QA fill:#f3e5f5,stroke:#6a1b9a,stroke-dasharray: 5 5
```

---

## 8. 依赖包列表

### 8.1 dependencies

| 包 | 版本范围 | 用途 | 不可替代性 |
|---|---|---|---|
| `react` | `^18.3.1` | UI 框架 | 技术边界已定 |
| `react-dom` | `^18.3.1` | DOM 渲染 | 同上 |
| `@mui/material` | `^5.15.20` | 组件库（Table/Dialog/TextField/Chip/Card/Grid/Snackbar…） | 技术边界已定 |
| `@mui/icons-material` | `^5.15.20` | 图标（导航、行操作按钮） | 与 MUI 同版本线，避免图标手绘 SVG |
| `@emotion/react` | `^11.11.4` | MUI v5 的样式引擎 peer 依赖 | 必装，否则 MUI 无法运行 |
| `@emotion/styled` | `^11.11.5` | 同上 | 必装 |
| `react-router-dom` | `^6.23.1` | 6 个页面的路由（用 `HashRouter`） | 6 个页面 + 深链接跳转（预警项点击跳合同列表并带筛选参数），手写路由不划算 |
| `dayjs` | `^1.11.11` | 日期加减/差值/合法性校验 | 体积 2KB，领域层唯一外部依赖 |

### 8.2 devDependencies

| 包 | 版本范围 | 用途 |
|---|---|---|
| `vite` | `^5.2.11` | 构建与开发服务器 |
| `@vitejs/plugin-react` | `^4.3.0` | React 快速刷新 + JSX 转换 |
| `typescript` | `^5.4.5` | 类型检查 |
| `@types/react` | `^18.3.3` | React 类型 |
| `@types/react-dom` | `^18.3.0` | ReactDOM 类型 |
| `@types/node` | `^20.12.12` | `vite.config.ts` 里的 `path`/`__dirname` |
| `tailwindcss` | `^3.4.4` | 原子样式 |
| `postcss` | `^8.4.38` | Tailwind 依赖 |
| `autoprefixer` | `^10.4.19` | 浏览器前缀 |
| `vitest` | `^1.6.0` | 单元测试（与 Vite 5 版本线匹配） |
| `jsdom` | `^24.0.0` | Vitest 的 DOM 环境（storage 层与组件测试需要） |

> **QA 若要做组件级测试**，再补 `@testing-library/react@^15.0.7`、`@testing-library/jest-dom@^6.4.5`、`@testing-library/user-event@^14.5.2`（作为 devDependencies）。**领域层单测不需要这三个包**，因为 `src/domain/**` 是纯函数。

### 8.3 明确不引入的包及理由

| 未引入 | 理由 |
|---|---|
| `@mui/x-date-pickers` + `@mui/x-date-pickers/AdapterDayjs` | 原生 `<TextField type="date">` 直接产出 `YYYY-MM-DD`，与存储格式天然一致；避免 adapter/locale 配置踩坑与额外体积 |
| `@mui/x-data-grid` | 社区版功能受限、体积大；用 MUI `Table` + 自写分页足够 |
| `zustand` / `redux` / `@reduxjs/toolkit` | 见 §1.2，Context+useReducer 足够 |
| `uuid` | `crypto.randomUUID()` 现代浏览器原生支持，`src/utils/id.ts` 内做降级兜底 |
| `papaparse` / `xlsx` | CSV 只需导出不需解析；导出用自写 `toCsv`（30 行），且能精确控制中文 BOM 与注入防护 |
| `zod` / `yup` | 校验规则固定且不多，`validateFramework/validateBusiness` 手写返回 `ValidationResult` 更直观、更好测 |
| `axios` / `swr` / `react-query` | 无后端、无网络请求 |
| `date-fns` | 已有 dayjs，不重复 |
| `notistack` | MUI 自带 `Snackbar`，`SnackbarProvider` 自写 40 行即可 |

---

## 9. 共享知识与跨文件约定

> **以下 12 条为硬约定，所有文件必须遵守。**

### 9.1 命名规范

| 对象 | 规范 | 示例 |
|---|---|---|
| 组件文件 | `PascalCase.tsx`，默认导出与文件同名的**具名导出**（不用 default，`App.tsx` 除外） | `export function StatCard(...)` |
| 纯函数文件 | `camelCase.ts` | `dateUtils.ts` |
| 类型/接口 | `PascalCase`，不加 `I` 前缀 | `FrameworkContract` |
| 常量数组 | `SCREAMING_SNAKE_CASE`，`as const` | `INSURANCE_TYPES` |
| 枚举联合类型 | 由常量数组派生 `(typeof X)[number]` | `type InsuranceType` |
| Props 类型 | `组件名 + Props` | `ConfirmDialogProps` |
| 事件回调 Props | `on + 动词` | `onSubmit` `onClose` `onConfirm` |
| import 路径 | **一律用别名 `@/`**，禁止 `../../` | `import { calcCommission } from '@/domain/contractOps'` |

### 9.2 日期与时间

- **存储格式**：所有"日期"字段统一 `'YYYY-MM-DD'` 字符串（`DateString`），**绝不存 `Date` 对象、绝不存时间戳**。JSON 导出/导入天然一致。
- **时间戳格式**：`createdAt/updatedAt/LogEntry.timestamp/RenewalTask.createdAt|closedAt` 统一 ISO 8601（`new Date().toISOString()`）。
- **展示格式**：日期 `formatDateCN` → `2026-08-05`；时间 `formatDateTimeCN` → `2026-08-05 11:48`；空值一律显示 `—`。
- **"今天"**：领域函数一律接受 `today?: DateString` 参数，默认值 `todayStr()`。**组件里不要出现 `new Date()`**，需要今天就调 `todayStr()`。
- **到期日口径**：`到期日 = 生效日 + 期限月 − 1 天`（期满日含当日）。全项目唯一口径，见 §4.1。

### 9.3 金额与百分比

- 单位一律**元**，`number` 类型，允许 2 位小数。
- 计算结果一律 `Math.round(x * 100) / 100` 消除浮点误差。
- 佣金比例存**百分数值**（`15` 表示 15%），展示带 `%`。
- 表格中金额列**右对齐**（`align="right"`），用 `formatMoneyPlain`；卡片/汇总用 `formatMoney`（带 ¥）。

### 9.4 预警等级与颜色

- 唯一来源：`WARNING_META`（`src/types/contract.ts`）。**禁止在组件里硬编码颜色十六进制或 `if (daysLeft <= 7)`**。
- 等级判定唯一入口：`getWarningLevel(daysLeft, remindDays)`。
- Chip 渲染统一用 `<WarningChip level={...} />`；状态渲染统一用 `<StatusChip status={...} />`。
- `StatusChip` 的配色映射（写在 `ui.tsx` 内部常量）：生效中=success、即将到期=warning、已到期=error、续签中=info、已续签=primary、已终止=default。

### 9.5 localStorage 约定

- **唯一 key**：`'icms:appData'`（`STORAGE_KEY`，定义在 `src/storage/appStorage.ts`）。
- 存全量 `AppData` 的 JSON 字符串，`schemaVersion` 随数据一起存。
- **读取容错**：`loadAppData()` 遇到 key 不存在 / JSON 解析失败 / 结构异常，**一律返回 `createEmptyAppData()` 且不抛异常**；解析成功则过 `migrateAppData()` 补齐字段。
- **写入容错**：`saveAppData()` 用 try/catch 包裹，`QuotaExceededError` 时 `console.error` 并返回，不让应用崩溃（UI 层由 `AppProvider` 弹一次错误 toast）。
- 只有 `src/storage/appStorage.ts` 可以碰 `window.localStorage`。

### 9.6 错误处理与提示（Snackbar）

- 全局 `useToast()` 返回 `{ success(msg), error(msg), info(msg), warning(msg) }`，内部用 MUI `Snackbar + Alert`，默认 3 秒自动关闭，位置 `{ vertical:'bottom', horizontal:'center' }`。
- **领域层纯函数一律不抛异常**，用返回值表达失败：`ValidationResult` / `{ ok:false, error }` / `ImportResult`。
- 表单校验错误 → **字段级红色 helperText**（不弹 toast）；业务操作失败（如删除被阻止、状态流转非法）→ **toast.error**；成功操作 → **toast.success 且必须带上合同编号**（如"框架合同 FW-2026-001 已删除"）。
- 破坏性操作（删除、清空、导入覆盖、终止合同）**一律走 `ConfirmDialog` 二次确认**；「关闭续签待办」「终止合同」需在确认框内**必填原因**（`ConfirmDialog` 的 `requireReason` 属性）。

### 9.7 MUI + Tailwind 共存方案（**重点，必须严格照做**）

**问题**：Tailwind 的 preflight 会重置 `h1~h6/button/ul` 等元素样式，与 MUI 的 `CssBaseline` 冲突（表现为 MUI Button 变透明、Typography 字号失效）；同时 emotion 运行时注入的 `<style>` 默认排在 `<head>` 靠后，会盖掉 Tailwind 的工具类。

**解决方案（三条同时生效）**：

1. **关掉 Tailwind preflight**，全局重置交给 MUI 的 `CssBaseline`：

```js
// tailwind.config.js
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: { preflight: false },   // ← 关键：避免与 MUI CssBaseline 冲突
  theme: {
    extend: {
      colors: {
        warn: { red: '#d32f2f', orange: '#ed6c02', yellow: '#b28900', green: '#2e7d32' },
      },
    },
  },
  plugins: [],
};
```

2. **`StyledEngineProvider injectFirst`**，把 emotion 的样式表插到 `<head>` **最前面**，让后加载的 Tailwind 工具类在同等特异性下获胜：

```tsx
// src/main.tsx —— import 顺序与嵌套顺序都必须照抄
import React from 'react';
import ReactDOM from 'react-dom/client';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { HashRouter } from 'react-router-dom';
import { theme } from '@/theme';
import { SnackbarProvider } from '@/state/SnackbarProvider';
import { AppProvider } from '@/state/AppProvider';
import App from '@/App';
import './index.css';   // ← 必须放在所有 MUI import 之后

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <SnackbarProvider>
          <AppProvider>
            <HashRouter>
              <App />
            </HashRouter>
          </AppProvider>
        </SnackbarProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  </React.StrictMode>,
);
```

3. **`src/index.css` 内容与顺序固定**：

```css
@tailwind base;        /* preflight 已关闭，这里只注入 Tailwind 的变量与 @layer base */
@tailwind components;
@tailwind utilities;

html, body, #root { height: 100%; }
body { margin: 0; }

/* 表格滚动区滚动条 */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: #c7ced6; border-radius: 4px; }

@media print {
  .no-print { display: none !important; }
}
```

**分工铁律（避免样式打架的根本手段）**：

- **Tailwind 只负责**：布局（`flex` `grid` `gap-*`）、间距（`p-*` `m-*`）、宽高（`w-full` `min-w-0`）、文字排布（`truncate` `text-right` `whitespace-nowrap`）、简单显隐。
- **MUI `sx` / `theme` 只负责**：组件内部视觉（颜色、圆角、阴影、边框、hover 态、断点响应）。
- **禁止**用 Tailwind 类去覆盖 MUI 组件的内部样式（如给 `<Button className="bg-red-500">`）——要改颜色请用 `sx={{ bgcolor: ... }}` 或 `color="error"`。
- **禁止**使用 `important: '#root'`：MUI 的 `Dialog`/`Menu`/`Popover` 通过 Portal 渲染在 `#root` **之外**，加了 `#root` 前缀后弹窗内的 Tailwind 类会全部失效。

### 9.8 ID 生成

```ts
// src/utils/id.ts
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // 降级：时间戳 + 随机串，足够单机场景使用
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
```

- `id` 是**内部主键**（UUID），`contractNo` 是**业务编号**（人可读、唯一、可改）。
- **外键一律用 `contractNo`**（`BusinessContract.frameworkContractNo`），因为用户是按编号关联的；`RenewalTask` 用 `frameworkId`（内部主键）+ 编号快照，避免编号被改后待办失联。
- **改框架合同编号时**：`useContracts().editFramework` 必须级联更新其名下所有业务合同的 `frameworkContractNo`，并给每份业务合同追加一条「编辑」日志（`detail:'关联框架合同: FW-2026-001 → FW-2026-002（级联更新）'`）。

### 9.9 不可变更新

- reducer 与所有领域函数**一律返回新对象/新数组**，禁止 `push/splice/直接赋值` 修改入参。
- 更新单条记录统一写法：`list.map(x => x.id === id ? next : x)`。
- 未变化的条目**保持原引用**（如 `refreshFrameworkStatuses`），减少无谓重渲染。

### 9.10 表格与分页

- 统一用 MUI `Table + TableContainer + TablePagination`，每页默认 10 条（`DEFAULTS.pageSize`），可选 `[10, 25, 50]`。
- 筛选条件变化时**分页重置到第 0 页**。
- 空结果统一渲染 `<EmptyState text="没有符合条件的合同" />`（跨行 `colSpan`）。
- 行操作按钮统一用 `IconButton + Tooltip`，顺序固定：查看 → 编辑 →（续签）→（终止）→ 删除；删除按钮 `color="error"`。

### 9.11 CSV / JSON 文件命名

- CSV：`框架合同_20260805_1148.csv` / `业务合同_20260805_1148.csv` / `续签待办_20260805_1148.csv`
- JSON：`合同管理系统备份_20260805_1148.json`
- 时间戳后缀由 `timestampSuffix()`（`src/utils/file.ts`）生成，格式 `YYYYMMDD_HHmm`。
- **CSV 必须加 UTF-8 BOM**（`'\ufeff' + csv`），否则 Excel 打开中文乱码；BOM 在 `downloadCsv` 里加，`toCsv` 保持纯净。

### 9.12 操作人（operator）取值

- 无登录体系。所有写日志的操作，`operator` 默认取 `settings.defaultOperator`（默认「管理员」）。
- 需要显式记录处理人的场景（续签、关闭待办、终止合同）在弹窗里提供「操作人」输入框，默认填 `settings.defaultOperator`，用户可改。
- 系统自动触发的状态刷新，`operator` 固定为 `'系统'`。

---

## 10. 待明确事项（每条已给默认决策，不回复即采用）

| 编号 | 问题 | **默认决策（直接实现）** |
|---|---|---|
| A1 | 到期日口径：`生效日 + 期限` 是否含当日？即 2026-01-01 起 12 个月，到期日是 2026-12-31 还是 2027-01-01？ | **采用 2026-12-31（减 1 天，期满日含当日）**，符合保险行业"保险期间自起期零时起至止期二十四时止"的惯例。写死在 `calcExpiryDate`，QA 按 §4.1 的必过用例断言。 |
| A2 | 删除框架合同时其名下存在业务合同，是阻止还是级联删除？ | **阻止**。`canDeleteFramework` 返回 `allowed:false`，toast 提示"该框架合同下存在 N 份业务合同，请先删除或改挂后再删除"，并在提示中提供「查看关联业务合同」的跳转（跳 `/businesses?framework=FW-xxx`）。不提供级联删除，防误操作。 |
| A3 | 续签待办被「关闭」后，若该合同到期日未变，下次刷新是否重新生成？ | **不重新生成**。幂等键 `frameworkId::expiryDate` 在 `existingTasks` 中命中即跳过（无论 open/completed/closed）。只有续签成功导致到期日变化后，才会在新一轮提醒期生成新 key 的待办。 |
| A4 | 业务合同是否也需要独立的 `remindDays`？PRD 只在框架合同定义了该字段。 | **需要，且已加入 `BusinessContract.remindDays`**，新建时默认取 `settings.defaultRemindDays`（60）。理由：不同险种续保提前量差异大（车险 30 天、团险 90 天），且 `getWarningLevel` 需要一个 per-contract 的黄色阈值。 |
| A5 | 导入 JSON 时是「整体替换」还是「按编号合并」？ | **默认整体替换**，导入前弹 `ConfirmDialog` 展示"将导入 X 份框架合同 / Y 份业务合同，现有数据将被覆盖，建议先导出备份"。同时 `mergeImported` 已实现 `'merge'` 模式（同编号以导入为准），在确认框里提供「合并导入」次要按钮供用户选择。 |

---

## 11. 验收自检清单（工程师提交前逐条勾）

- [ ] `npm install` → `npm run dev` 无报错，`npm run build` 产物可用 `npm run preview` 打开
- [ ] `npx tsc --noEmit` 零错误（严格模式）
- [ ] `src/domain/**` 与 `src/types/**` 中 **grep 不到** `react` / `@mui` / `localStorage` / `window` / `document`
- [ ] 六个页面均可访问，侧边栏高亮正确
- [ ] 新建框架合同：编号自动生成、到期日自动推算、手改到期日后再改期限**不被覆盖**
- [ ] 新建业务合同：关联框架下拉有值、佣金自动计算、手改佣金后再改保费**不被覆盖**
- [ ] 删除有业务合同的框架合同被**阻止**并给出提示
- [ ] 仪表盘 6 张卡片数字正确，预警清单红→橙→黄排序，点击可跳转
- [ ] 续签待办幂等：刷新页面多次，待办数量不增长
- [ ] 完成续签后：合同状态回到「生效中」、到期日更新、`renewalHistory` 多一条、`logs` 多两条
- [ ] 导出 CSV 用 Excel 打开中文不乱码
- [ ] 导出 JSON → 清空数据 → 导入 JSON，数据完全还原
- [ ] 刷新浏览器（F5）数据不丢
- [ ] MUI Dialog 内的 Tailwind 类（如 `flex gap-4`）生效，MUI Button 外观正常（无 preflight 冲突）
