# 保险经纪公司合同管理系统

> 框架合同 + 业务合同双轨管理的单机 Web 应用。技术栈：Vite 5 + React 18.3 + TypeScript 5.4（严格模式）+ MUI v5 + Tailwind CSS v3 + react-router-dom v6（HashRouter）+ dayjs。

## 功能概览

- **框架合同管理**：与保险公司签署的框架/总对总/分销协议，含编号、期限、到期日、续签方式、预警提醒。
- **业务合同管理**：与客户签署的具体保单，必须挂靠一个框架合同，自动计算佣金、保费/保额汇总。
- **续签待办**：临近到期自动生成续签待办（幂等，不重复生成），支持续签执行与关闭。
- **预警体系**：红（≤7 天）/ 橙（≤30 天）/ 黄（≤提醒天数）/ 绿（正常）四色预警。
- **关联查询**：按框架合同聚合名下业务合同与保费/佣金汇总。
- **数据管理**：导出/导入 JSON 备份、导出 CSV（带 UTF-8 BOM）、载入演示数据、清空数据。

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 3. 构建生产包到 dist/
npm run build

# 4. 本地预览构建产物
npm run preview
```

## 脚本说明

| 脚本 | 作用 |
|---|---|
| `npm run dev` | 启动 Vite 开发服务器（端口 5173） |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run preview` | 预览 `dist/` 构建产物 |
| `npm run test` | 以 watch 模式运行 Vitest 单测 |
| `npm run test:run` | 单次运行 Vitest 单测 |
| `npm run typecheck` | 仅做 `tsc --noEmit` 类型检查 |

## 目录结构

```
insurance-contract-system/
├── docs/                      # PRD.md 业务背景、DESIGN.md 实现契约
├── src/
│   ├── main.tsx               # 入口：Provider 栈装配（MUI + Tailwind 共存）
│   ├── App.tsx                # 路由表（T1 占位，T5 替换为真实页面）
│   ├── index.css              # 全局样式（Tailwind 三指令 + 滚动条/打印）
│   ├── theme.ts               # MUI 主题（中文字体栈、配色、组件默认值）
│   ├── types/
│   │   └── contract.ts        # 全项目唯一类型与枚举来源（零运行时依赖）
│   ├── domain/                # 领域纯函数层（零 React/浏览器依赖，QA 单测重点）
│   │   ├── dateUtils.ts       # 日期计算（唯一允许 import dayjs 处之一）
│   │   ├── status.ts          # 预警等级 + 状态推导 + 状态机
│   │   ├── contractOps.ts     # 编号/佣金/工厂/差异日志/校验/删除守卫
│   │   ├── renewal.ts         # 续签待办生成（幂等）与续签执行
│   │   ├── query.ts           # 筛选/排序/汇总/预警清单/看板统计
│   │   ├── csv.ts             # CSV 序列化（含注入防护）
│   │   └── backup.ts          # JSON 备份/还原/迁移/空数据
│   ├── storage/
│   │   └── appStorage.ts      # localStorage 读写（唯一碰 window.localStorage 的文件）
│   ├── state/
│   │   ├── appReducer.ts      # 纯 reducer + Action 联合类型
│   │   ├── AppProvider.tsx    # Context、自动落盘、启动自检、业务编排 hook
│   │   └── SnackbarProvider.tsx
│   ├── utils/
│   │   ├── format.ts          # 展示层格式化纯函数
│   │   ├── file.ts            # 浏览器文件下载/读取
│   │   └── id.ts              # ID 生成（crypto.randomUUID + 降级）
│   └── data/
│       └── demoData.ts        # 相对"今天"动态生成演示数据
├── index.html
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
└── package.json
```

## 关键约定（节选）

- **分层铁律**：`src/domain/**` 与 `src/types/**` 不依赖 React/浏览器，唯一外部依赖是 `dayjs`；"今天"一律通过 `today` 参数注入，便于测试。
- **MUI + Tailwind 共存**：关闭 Tailwind preflight（`corePlugins.preflight = false`）、`StyledEngineProvider injectFirst`、index.css 在所有 MUI import 之后导入、禁止使用 `important: '#root'`。
- **数据持久化**：全量 `AppData` 存入 `localStorage`（key `icms:appData`），读取容错返回空数据；写入 try/catch 兜底。
- **到期日口径**：`到期日 = 生效日 + 期限月 − 1 天`（期满日含当日，符合保险行业惯例）。
- **续签待办幂等**：幂等键 `frameworkId::expiryDate`，已存在的待办（无论 open/completed/closed）不会被重复生成。
- **不可变更新**：reducer 与领域函数一律返回新对象/新数组，禁止 push/splice/直接赋值。

## 数据备份与还原

- **导出 JSON**：`数据管理` 页点击导出，文件形如 `合同管理系统备份_20260805_1148.json`，含 `schemaVersion` 与 `exportedAt`。
- **导入 JSON**：支持整体替换或按合同编号合并导入；导入前建议先导出当前数据备份。
- **导出 CSV**：框架合同 / 业务合同 / 续签待办可分别导出 CSV，已加 UTF-8 BOM，Excel 打开中文不乱码。
- **本地存储**：所有改动会实时写入 `localStorage`，刷新浏览器（F5）数据不丢失。

> 演示数据：首次进入可在 `数据管理` 页点击"载入演示数据"，会按当前日期动态生成覆盖红/橙/黄/绿四级预警、三种续签方式、已终止样本的多份合同。
