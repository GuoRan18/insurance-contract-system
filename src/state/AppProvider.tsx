/**
 * 全局状态 Provider：加载/落盘、启动自检（状态刷新 + 待办生成）、业务动作编排。
 * 组件只通过 `useAppData()` / `useAppDispatch()` / `useContracts()` 与数据层交互，
 * 不直接 import `appStorage`，也不直接调用 domain 做写操作。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { Dispatch, ReactNode } from 'react';
import { buildDemoData } from '@/data/demoData';
import {
  attachmentsOf,
  createAttachment,
  deleteLogDetail,
  noteLogDetail,
  uploadLogDetail,
  validateAttachmentFile,
} from '@/domain/attachment';
import { createEmptyAppData, mergeImported, serializeAppData } from '@/domain/backup';
import type { AttachmentBody } from '@/domain/backup';
import {
  canDeleteFramework,
  createBusinessContract,
  createFrameworkContract,
  makeLog,
  updateBusinessContract,
  updateFrameworkContract,
  validateBusiness,
  validateFramework,
} from '@/domain/contractOps';
import { nowIso, todayStr } from '@/domain/dateUtils';
import {
  closeRenewalTask,
  completeRenewalTask,
  generateRenewalTasks,
  renewFramework,
  startRenewal,
} from '@/domain/renewal';
import { applyTransition, refreshBusinessStatuses, refreshFrameworkStatuses } from '@/domain/status';
import { appReducer } from '@/state/appReducer';
import type { AppAction } from '@/state/appReducer';
import { useToast } from '@/state/SnackbarProvider';
import { clearAppData, isStorageAvailable, loadAppData, saveAppData } from '@/storage/appStorage';
import {
  AttachmentStorageError,
  clearAll as clearAllAttachmentFiles,
  deleteFile,
  deleteFiles,
  getFile,
  hasFiles,
  isAttachmentStorageAvailable,
  openAttachmentDb,
  putFile,
} from '@/storage/attachmentStorage';
import type {
  AppData,
  AppSettings,
  BusinessFormValues,
  ContractAttachment,
  ContractKind,
  DateString,
  FrameworkFormValues,
} from '@/types/contract';
import { ATTACHMENT_LIMITS, SCHEMA_VERSION } from '@/types/contract';
import { base64ToBlob, blobToBase64, downloadJson, timestampSuffix } from '@/utils/file';

/** 业务动作的统一返回值 */
export interface ActionResult {
  ok: boolean;
  /** 失败原因（中文），成功时为空串 */
  error: string;
  /** 成功提示语（含合同编号），失败时为空串 */
  message: string;
}

/** 续签执行参数 */
interface RenewOptions {
  newEffectiveDate: DateString;
  newTermMonths: number;
  newExpiryDate?: DateString;
  operator?: string;
  note?: string;
}

/** `useContracts()` 暴露的全部业务动作 */
interface ContractActions {
  addFramework: (values: FrameworkFormValues) => ActionResult;
  editFramework: (id: string, values: FrameworkFormValues) => ActionResult;
  removeFramework: (id: string) => ActionResult;
  terminateFramework: (id: string, reason: string, operator?: string) => ActionResult;
  startFrameworkRenewal: (id: string, operator?: string) => ActionResult;
  renewFrameworkById: (id: string, opts: RenewOptions) => ActionResult;
  addBusiness: (values: BusinessFormValues) => ActionResult;
  editBusiness: (id: string, values: BusinessFormValues) => ActionResult;
  removeBusiness: (id: string) => ActionResult;
  terminateBusiness: (id: string, reason: string, operator?: string) => ActionResult;
  completeTask: (taskId: string, renewOpts: RenewOptions) => ActionResult;
  closeTask: (taskId: string, reason: string, operator?: string) => ActionResult;
  refreshAll: () => void;
  updateSettings: (patch: Partial<AppSettings>) => ActionResult;
  importData: (data: AppData, mode: 'replace' | 'merge') => ActionResult;
  exportJson: () => ActionResult;
  /** 导出 JSON 并把附件本体以 Base64 内联写出（P1「包含附件文件」） */
  exportJsonWithFiles: () => Promise<ActionResult>;
  /** 把备份中携带的附件本体还原写回 IndexedDB（P1「导入还原附件文件」） */
  restoreAttachmentBodies: (bodies: AttachmentBody[]) => Promise<ActionResult>;
  clearAll: () => ActionResult;
  loadDemo: () => ActionResult;
}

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
  /** 本体缺失的附件**元数据 id** 集合（实时探测结果） */
  missingIds: ReadonlySet<string>;
  /** 上传单个文件：校验 → 写本体 → 写元数据 → 写日志 */
  upload: (file: File) => Promise<ActionResult>;
  /** 批量上传，逐个走 upload，返回汇总结果 */
  uploadMany: (files: File[]) => Promise<ActionResult>;
  /** 删除附件：删元数据 → 写日志 → 删本体（失败仅 console） */
  remove: (attachmentId: string) => Promise<ActionResult>;
  /** 读取本体，供预览/下载；返回 undefined 表示文件缺失 */
  loadBlob: (attachmentId: string) => Promise<Blob | undefined>;
  /** 修改备注 */
  updateNote: (attachmentId: string, note: string) => ActionResult;
}

const ok = (message: string): ActionResult => ({ ok: true, error: '', message });
const fail = (error: string): ActionResult => ({ ok: false, error, message: '' });

const AppDataContext = createContext<AppData | null>(null);
const AppDispatchContext = createContext<Dispatch<AppAction> | null>(null);
const ContractActionsContext = createContext<ContractActions | null>(null);

export interface AppProviderProps {
  children: ReactNode;
}

/**
 * 全局数据 Provider。挂载时执行一次状态刷新与待办生成，state 变化时自动落盘，跨天自动重刷。
 */
export function AppProvider({ children }: AppProviderProps): JSX.Element {
  const [state, dispatch] = useReducer(appReducer, undefined, loadAppData);
  const toast = useToast();
  /** 始终持有最新 state，供定时器与动作闭包读取，避免闭包过期 */
  const stateRef = useRef<AppData>(state);
  /** 上次执行自动刷新的日期，用于跨天检测 */
  const lastRefreshDate = useRef<DateString>('');

  stateRef.current = state;

  /** 状态刷新 + 待办生成：由系统触发，operator 固定为「系统」 */
  const runRefresh = useCallback((data: AppData, today: DateString): void => {
    const now = nowIso();
    const frameworkResult = refreshFrameworkStatuses(data.frameworkContracts, today, '系统', now);
    const businessResult = refreshBusinessStatuses(data.businessContracts, today, '系统', now);
    const newTasks = generateRenewalTasks(frameworkResult.list, data.renewalTasks, today, now);
    if (frameworkResult.changed === 0 && businessResult.changed === 0 && newTasks.length === 0) {
      return;
    }
    dispatch({
      type: 'REFRESH',
      payload: {
        frameworkContracts: frameworkResult.list,
        businessContracts: businessResult.list,
        renewalTasks: newTasks.length === 0 ? data.renewalTasks : [...data.renewalTasks, ...newTasks],
      },
    });
  }, []);

  // 挂载自检：存储可用性提示 + 一次全量刷新
  useEffect(() => {
    if (!isStorageAvailable()) {
      toast.error('浏览器本地存储不可用，本次修改将无法保存');
    }
    const today = todayStr();
    lastRefreshDate.current = today;
    runRefresh(stateRef.current, today);
  }, [runRefresh, toast]);

  // 跨天检测：每分钟比对一次日期，跨天则重新刷新状态与待办
  useEffect(() => {
    const timer = window.setInterval(() => {
      const today = todayStr();
      if (today === lastRefreshDate.current) return;
      lastRefreshDate.current = today;
      runRefresh(stateRef.current, today);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [runRefresh]);

  // 每次 state 变化落盘
  useEffect(() => {
    saveAppData(state);
  }, [state]);

  const actions = useMemo<ContractActions>(() => {
    const operatorOf = (input?: string): string => {
      const value = (input ?? '').trim();
      return value === '' ? stateRef.current.settings.defaultOperator : value;
    };

    const addFramework = (values: FrameworkFormValues): ActionResult => {
      const data = stateRef.current;
      const existingNos = data.frameworkContracts.map((f) => f.contractNo);
      const validation = validateFramework(values, existingNos);
      if (!validation.ok) return fail(validation.errors[0].message);
      const created = createFrameworkContract(values, operatorOf(), todayStr(), nowIso());
      dispatch({ type: 'ADD_FRAMEWORK', payload: created });
      return ok(`框架合同 ${created.contractNo} 已创建`);
    };

    const editFramework = (id: string, values: FrameworkFormValues): ActionResult => {
      const data = stateRef.current;
      const prev = data.frameworkContracts.find((f) => f.id === id);
      if (!prev) return fail('未找到要编辑的框架合同');
      const existingNos = data.frameworkContracts.filter((f) => f.id !== id).map((f) => f.contractNo);
      const validation = validateFramework(values, existingNos);
      if (!validation.ok) return fail(validation.errors[0].message);

      const today = todayStr();
      const now = nowIso();
      const operator = operatorOf();
      const next = updateFrameworkContract(prev, values, operator, today, now);
      if (next === prev) return ok('内容未发生变化');
      dispatch({ type: 'UPDATE_FRAMEWORK', payload: next });

      // 合同编号变化时，级联更新名下所有业务合同的外键并留痕
      if (next.contractNo !== prev.contractNo) {
        const affected = data.businessContracts
          .filter((b) => b.frameworkContractNo === prev.contractNo)
          .map((b) => ({
            ...b,
            frameworkContractNo: next.contractNo,
            updatedAt: now,
            logs: [
              ...b.logs,
              makeLog(
                '编辑',
                operator,
                `关联框架合同: ${prev.contractNo} → ${next.contractNo}（级联更新）`,
                now,
              ),
            ],
          }));
        if (affected.length > 0) {
          dispatch({ type: 'UPDATE_BUSINESSES', payload: affected });
        }
      }
      return ok(`框架合同 ${next.contractNo} 已更新`);
    };

    const removeFramework = (id: string): ActionResult => {
      const data = stateRef.current;
      const target = data.frameworkContracts.find((f) => f.id === id);
      if (!target) return fail('未找到要删除的框架合同');
      const guard = canDeleteFramework(target, data.businessContracts);
      if (!guard.allowed) return fail(guard.reason);
      dispatch({ type: 'DELETE_FRAMEWORK', payload: { id } });
      dispatch({ type: 'REMOVE_RENEWAL_TASKS_BY_FRAMEWORK', payload: { frameworkId: id } });
      // 级联清理附件：先删元数据，本体 fire-and-forget（本方法保持同步签名）
      const fileIds = data.attachments
        .filter((a) => a.ownerKind === 'framework' && a.ownerId === id)
        .map((a) => a.fileId);
      dispatch({ type: 'REMOVE_ATTACHMENTS_BY_OWNER', payload: { ownerKind: 'framework', ownerId: id } });
      if (fileIds.length > 0) {
        void deleteFiles(fileIds).catch((e: unknown) =>
          console.warn('[attachment] 级联删除附件本体失败：', e),
        );
      }
      return ok(`框架合同 ${target.contractNo} 已删除`);
    };

    const terminateFramework = (id: string, reason: string, operator?: string): ActionResult => {
      const data = stateRef.current;
      const target = data.frameworkContracts.find((f) => f.id === id);
      if (!target) return fail('未找到要终止的框架合同');
      if ((reason ?? '').trim() === '') return fail('请填写终止原因');
      const result = applyTransition(target, '已终止', {
        operator: operatorOf(operator),
        reason,
        kind: 'framework',
        now: nowIso(),
      });
      if (!result.ok) return fail(result.error);
      dispatch({ type: 'UPDATE_FRAMEWORK', payload: result.contract });
      return ok(`框架合同 ${target.contractNo} 已终止`);
    };

    const startFrameworkRenewal = (id: string, operator?: string): ActionResult => {
      const data = stateRef.current;
      const target = data.frameworkContracts.find((f) => f.id === id);
      if (!target) return fail('未找到该框架合同');
      const result = startRenewal(target, operatorOf(operator), nowIso());
      if (!result.ok) return fail(result.error);
      dispatch({ type: 'UPDATE_FRAMEWORK', payload: result.contract });
      return ok(`框架合同 ${target.contractNo} 已进入续签中`);
    };

    const renewFrameworkById = (id: string, opts: RenewOptions): ActionResult => {
      const data = stateRef.current;
      const target = data.frameworkContracts.find((f) => f.id === id);
      if (!target) return fail('未找到该框架合同');
      const operator = operatorOf(opts.operator);
      const now = nowIso();
      const today = todayStr();
      // 先尝试流转到「续签中」；当前状态不允许（如生效中）时直接续签，不阻断用户
      const started = startRenewal(target, operator, now);
      const base = started.ok ? started.contract : target;
      const result = renewFramework(base, {
        newEffectiveDate: opts.newEffectiveDate,
        newTermMonths: opts.newTermMonths,
        newExpiryDate: opts.newExpiryDate,
        operator,
        note: opts.note ?? '',
        today,
        now,
      });
      if (!result.ok) return fail(result.error);
      dispatch({ type: 'UPDATE_FRAMEWORK', payload: result.contract });
      return ok(
        `框架合同 ${result.contract.contractNo} 续签完成，新到期日 ${result.contract.expiryDate}`,
      );
    };

    const addBusiness = (values: BusinessFormValues): ActionResult => {
      const data = stateRef.current;
      const existingNos = data.businessContracts.map((b) => b.contractNo);
      const frameworkNos = data.frameworkContracts.map((f) => f.contractNo);
      const validation = validateBusiness(values, existingNos, frameworkNos);
      if (!validation.ok) return fail(validation.errors[0].message);
      const created = createBusinessContract(values, operatorOf(), todayStr(), nowIso());
      dispatch({ type: 'ADD_BUSINESS', payload: created });
      return ok(`业务合同 ${created.contractNo} 已创建`);
    };

    const editBusiness = (id: string, values: BusinessFormValues): ActionResult => {
      const data = stateRef.current;
      const prev = data.businessContracts.find((b) => b.id === id);
      if (!prev) return fail('未找到要编辑的业务合同');
      const existingNos = data.businessContracts.filter((b) => b.id !== id).map((b) => b.contractNo);
      const frameworkNos = data.frameworkContracts.map((f) => f.contractNo);
      const validation = validateBusiness(values, existingNos, frameworkNos);
      if (!validation.ok) return fail(validation.errors[0].message);
      const next = updateBusinessContract(prev, values, operatorOf(), todayStr(), nowIso());
      if (next === prev) return ok('内容未发生变化');
      dispatch({ type: 'UPDATE_BUSINESS', payload: next });
      return ok(`业务合同 ${next.contractNo} 已更新`);
    };

    const removeBusiness = (id: string): ActionResult => {
      const data = stateRef.current;
      const target = data.businessContracts.find((b) => b.id === id);
      if (!target) return fail('未找到要删除的业务合同');
      dispatch({ type: 'DELETE_BUSINESS', payload: { id } });
      // 级联清理附件：先删元数据，本体 fire-and-forget（本方法保持同步签名）
      const fileIds = data.attachments
        .filter((a) => a.ownerKind === 'business' && a.ownerId === id)
        .map((a) => a.fileId);
      dispatch({ type: 'REMOVE_ATTACHMENTS_BY_OWNER', payload: { ownerKind: 'business', ownerId: id } });
      if (fileIds.length > 0) {
        void deleteFiles(fileIds).catch((e: unknown) =>
          console.warn('[attachment] 级联删除附件本体失败：', e),
        );
      }
      return ok(`业务合同 ${target.contractNo} 已删除`);
    };

    const terminateBusiness = (id: string, reason: string, operator?: string): ActionResult => {
      const data = stateRef.current;
      const target = data.businessContracts.find((b) => b.id === id);
      if (!target) return fail('未找到要终止的业务合同');
      if ((reason ?? '').trim() === '') return fail('请填写终止原因');
      const result = applyTransition(target, '已终止', {
        operator: operatorOf(operator),
        reason,
        kind: 'business',
        now: nowIso(),
      });
      if (!result.ok) return fail(result.error);
      dispatch({ type: 'UPDATE_BUSINESS', payload: result.contract });
      return ok(`业务合同 ${target.contractNo} 已终止`);
    };

    const completeTask = (taskId: string, renewOpts: RenewOptions): ActionResult => {
      const data = stateRef.current;
      const task = data.renewalTasks.find((t) => t.id === taskId);
      if (!task) return fail('未找到该续签待办');
      if (task.status !== 'open') return fail('该待办已处理，无需重复操作');
      const operator = operatorOf(renewOpts.operator);
      const renewResult = renewFrameworkById(task.frameworkId, { ...renewOpts, operator });
      if (!renewResult.ok) return renewResult;
      const completed = completeRenewalTask(task, operator, nowIso());
      dispatch({ type: 'UPDATE_RENEWAL_TASK', payload: completed });
      return ok(`${task.frameworkContractNo} 续签待办已完成，${renewResult.message}`);
    };

    const closeTask = (taskId: string, reason: string, operator?: string): ActionResult => {
      const data = stateRef.current;
      const task = data.renewalTasks.find((t) => t.id === taskId);
      if (!task) return fail('未找到该续签待办');
      if (task.status !== 'open') return fail('该待办已处理，无需重复操作');
      const result = closeRenewalTask(task, reason, operatorOf(operator), nowIso());
      if (!result.ok) return fail(result.error);
      dispatch({ type: 'UPDATE_RENEWAL_TASK', payload: result.task });
      return ok(`${task.frameworkContractNo} 续签待办已关闭`);
    };

    const refreshAll = (): void => {
      const today = todayStr();
      lastRefreshDate.current = today;
      runRefresh(stateRef.current, today);
    };

    const updateSettings = (patch: Partial<AppSettings>): ActionResult => {
      dispatch({ type: 'UPDATE_SETTINGS', payload: patch });
      return ok('系统设置已保存');
    };

    const importData = (data: AppData, mode: 'replace' | 'merge'): ActionResult => {
      const merged = mergeImported(stateRef.current, data, mode);
      dispatch({ type: 'SET_DATA', payload: merged });
      const label = mode === 'replace' ? '覆盖导入' : '合并导入';
      return ok(
        `${label}成功：框架合同 ${merged.frameworkContracts.length} 份 / 业务合同 ${merged.businessContracts.length} 份`,
      );
    };

    const exportJson = (): ActionResult => {
      const text = serializeAppData(stateRef.current);
      downloadJson(`合同管理系统备份_${timestampSuffix()}.json`, text);
      return ok('数据已导出为 JSON 备份文件');
    };

    const clearAll = (): ActionResult => {
      clearAppData();
      dispatch({ type: 'CLEAR_ALL', payload: createEmptyAppData() });
      // 一并清空附件本体（IndexedDB），避免孤儿 Blob 残留
      void clearAllAttachmentFiles().catch((e: unknown) =>
        console.warn('[attachment] 清空附件本体失败：', e),
      );
      return ok('全部数据已清空');
    };

    const loadDemo = (): ActionResult => {
      const demo = buildDemoData(todayStr());
      dispatch({ type: 'SET_DATA', payload: demo });
      return ok(
        `演示数据已载入：框架合同 ${demo.frameworkContracts.length} 份 / 业务合同 ${demo.businessContracts.length} 份`,
      );
    };

    /**
     * 导出 JSON 并把附件本体以 Base64 内联写入（P1「包含附件文件」开关开启时调用）。
     * 逐个读取 IndexedDB 本体，转换为 Base64 挂到对应 attachment 元数据的 `dataBase64` 字段；
     * 读取失败/缺失的条目仅导出元数据（不阻断整份导出）。
     */
    const exportJsonWithFiles = async (): Promise<ActionResult> => {
      const data = stateRef.current;
      try {
        const attachmentsWithBodies = await Promise.all(
          data.attachments.map(async (a) => {
            try {
              const blob = await getFile(a.fileId);
              if (!blob) return a;
              const base64 = await blobToBase64(blob);
              return { ...a, dataBase64: base64 };
            } catch (e) {
              console.warn('[attachment] 导出附件本体失败，仅导出元数据：', a.fileName, e);
              return a;
            }
          }),
        );
        const payload = {
          ...data,
          attachments: attachmentsWithBodies,
          schemaVersion: SCHEMA_VERSION,
          exportedAt: nowIso(),
        };
        const text = JSON.stringify(payload, null, 2);
        downloadJson(`合同管理系统备份（含附件文件）_${timestampSuffix()}.json`, text);
        return ok(`已导出备份（含 ${data.attachments.length} 个附件文件）`);
      } catch (e) {
        console.error('[attachment] 导出含附件的备份失败：', e);
        return fail('导出含附件的备份失败，请重试');
      }
    };

    /**
     * 把备份中携带的附件本体（Base64）还原写回 IndexedDB（P1「导入还原附件文件」开关开启时调用）。
     * 逐个 base64→Blob 后 `putFile`；部分失败仅汇总提示，不抛异常。
     */
    const restoreAttachmentBodies = async (bodies: AttachmentBody[]): Promise<ActionResult> => {
      if (!isAttachmentStorageAvailable()) {
        return fail('当前浏览器不支持本地附件存储，无法还原附件文件');
      }
      if (!Array.isArray(bodies) || bodies.length === 0) {
        return ok('备份中未包含附件文件，无需还原');
      }
      let okCount = 0;
      const failed: string[] = [];
      for (const body of bodies) {
        try {
          const blob = base64ToBlob(body.base64, body.mimeType);
          await putFile(body.fileId, blob);
          okCount += 1;
        } catch (e) {
          failed.push(`${body.fileId}（${e instanceof Error ? e.message : '未知错误'}）`);
        }
      }
      if (failed.length === 0) return ok(`已还原 ${okCount} 个附件文件`);
      if (okCount === 0) return fail(`附件文件还原全部失败：${failed.join('；')}`);
      return { ok: true, error: '', message: `已还原 ${okCount} 个附件文件，失败 ${failed.length} 个` };
    };

    return {
      addFramework,
      editFramework,
      removeFramework,
      terminateFramework,
      startFrameworkRenewal,
      renewFrameworkById,
      addBusiness,
      editBusiness,
      removeBusiness,
      terminateBusiness,
      completeTask,
      closeTask,
      refreshAll,
      updateSettings,
      importData,
      exportJson,
      exportJsonWithFiles,
      restoreAttachmentBodies,
      clearAll,
      loadDemo,
    };
  }, [runRefresh]);

  return (
    <AppDataContext.Provider value={state}>
      <AppDispatchContext.Provider value={dispatch}>
        <ContractActionsContext.Provider value={actions}>{children}</ContractActionsContext.Provider>
      </AppDispatchContext.Provider>
    </AppDataContext.Provider>
  );
}

/**
 * 读取全量数据。
 */
export function useAppData(): AppData {
  const ctx = useContext(AppDataContext);
  if (ctx === null) throw new Error('useAppData 必须在 AppProvider 内部使用');
  return ctx;
}

/**
 * 读取底层 dispatch（一般不建议直接使用，优先用 `useContracts()`）。
 */
export function useAppDispatch(): Dispatch<AppAction> {
  const ctx = useContext(AppDispatchContext);
  if (ctx === null) throw new Error('useAppDispatch 必须在 AppProvider 内部使用');
  return ctx;
}

/**
 * 读取全部业务动作。
 */
export function useContracts(): ContractActions {
  const ctx = useContext(ContractActionsContext);
  if (ctx === null) throw new Error('useContracts 必须在 AppProvider 内部使用');
  return ctx;
}

/**
 * 单合同附件视图与操作 Hook（框架 / 业务共用）。
 *
 * **一致性铁律（务必遵守）**：
 * - 上传：**先写 IndexedDB 本体成功** → 再派发元数据 → 再追加日志；
 *   本体写入抛错（配额/IO）则**不写元数据**，直接返回失败，避免产生「有元数据无文件」的孤儿。
 * - 删除：**先删元数据 + 日志** → 再异步删本体（失败仅 console，不阻断）。
 *
 * `storageReady`：由 `isAttachmentStorageAvailable` 同步初判 + 挂载后 `openAttachmentDb` 异步确认；
 * `missingIds`：挂载/列表变化后 fire-and-forget 调 `hasFiles` 实时探测本体缺失（与 storageReady 区分）。
 */
export function useAttachments(ownerKind: ContractKind, ownerId: string): AttachmentActions {
  const data = useAppData();
  const dispatch = useAppDispatch();

  const [uploading, setUploading] = useState<boolean>(false);
  const [storageReady, setStorageReady] = useState<boolean>(() => isAttachmentStorageAvailable());
  const [missingIds, setMissingIds] = useState<ReadonlySet<string>>(() => new Set<string>());

  const list = useMemo(
    () => attachmentsOf(data.attachments, ownerKind, ownerId),
    [data.attachments, ownerKind, ownerId],
  );
  const count = list.length;

  // 挂载时探测 IndexedDB 是否真正可用（同步初值 + 异步确认）
  useEffect(() => {
    let cancelled = false;
    setStorageReady(isAttachmentStorageAvailable());
    void openAttachmentDb()
      .then(() => { if (!cancelled) setStorageReady(true); })
      .catch(() => { if (!cancelled) setStorageReady(false); });
    return () => { cancelled = true; };
  }, []);

  // 列表变化时实时探测本体缺失态（只查 key，不读 Blob，零内存开销）
  useEffect(() => {
    let cancelled = false;
    const ids = list.map((a) => a.fileId);
    if (ids.length === 0) {
      setMissingIds(new Set<string>());
      return;
    }
    void hasFiles(ids)
      .then((present) => {
        if (cancelled) return;
        const missing = new Set<string>();
        for (const a of list) {
          if (!present.has(a.fileId)) missing.add(a.id);
        }
        setMissingIds(missing);
      })
      .catch(() => { if (!cancelled) setMissingIds(new Set<string>()); });
    return () => { cancelled = true; };
  }, [list]);

  const upload = useCallback(
    async (file: File): Promise<ActionResult> => {
      const validationError = validateAttachmentFile({
        name: file.name,
        size: file.size,
        type: file.type,
      });
      if (validationError) return fail(validationError);
      if (!storageReady) return fail('当前浏览器不支持本地附件存储，无法上传附件');

      const ownerContract =
        ownerKind === 'framework'
          ? data.frameworkContracts.find((f) => f.id === ownerId)
          : data.businessContracts.find((b) => b.id === ownerId);
      const operator = data.settings.defaultOperator;
      const now = nowIso();

      const meta = createAttachment(
        { name: file.name, size: file.size, type: file.type },
        { kind: ownerKind, id: ownerId, contractNo: ownerContract?.contractNo ?? '' },
        operator,
        now,
        '',
      );

      setUploading(true);
      try {
        // 第一步：写本体，失败则中止（不写元数据）
        await putFile(meta.fileId, file);
      } catch (e) {
        const msg = e instanceof AttachmentStorageError ? e.message : '附件上传失败，请重试';
        return fail(msg);
      } finally {
        setUploading(false);
      }

      // 第二步：写元数据
      dispatch({ type: 'ADD_ATTACHMENT', payload: meta });
      // 第三步：追加合同日志
      dispatch({
        type: 'APPEND_CONTRACT_LOG',
        payload: {
          kind: ownerKind,
          id: ownerId,
          log: makeLog('上传附件', operator, uploadLogDetail(meta), now),
          now,
        },
      });
      return ok(`已上传附件 ${meta.fileName}`);
    },
    [ownerKind, ownerId, storageReady, data, dispatch],
  );

  const uploadMany = useCallback(
    async (files: File[]): Promise<ActionResult> => {
      if (!Array.isArray(files) || files.length === 0) return fail('未选择任何文件');
      const results = await Promise.all(files.map((f) => upload(f)));
      const succeeded = results.filter((r) => r.ok).length;
      const failed = results.length - succeeded;
      if (failed === 0) return ok(`已上传 ${succeeded} 个附件`);
      const firstError = results.find((r) => !r.ok)?.error ?? '部分附件上传失败';
      return {
        ok: succeeded > 0,
        error: firstError,
        message: succeeded > 0 ? `成功 ${succeeded} 个，失败 ${failed} 个` : '',
      };
    },
    [upload],
  );

  const remove = useCallback(
    async (attachmentId: string): Promise<ActionResult> => {
      const target = data.attachments.find((a) => a.id === attachmentId);
      if (!target) return fail('未找到要删除的附件');
      const now = nowIso();
      const operator = data.settings.defaultOperator;

      // 先删元数据 + 日志
      dispatch({ type: 'REMOVE_ATTACHMENT', payload: { id: attachmentId } });
      dispatch({
        type: 'APPEND_CONTRACT_LOG',
        payload: {
          kind: target.ownerKind,
          id: target.ownerId,
          log: makeLog('删除附件', operator, deleteLogDetail(target), now),
          now,
        },
      });
      // 再删本体（fire-and-forget，失败仅 console）
      void deleteFile(target.fileId).catch((e: unknown) =>
        console.warn('[attachment] 删除附件本体失败：', e),
      );
      return ok(`已删除附件 ${target.fileName}`);
    },
    [data, dispatch],
  );

  const loadBlob = useCallback(
    async (attachmentId: string): Promise<Blob | undefined> => {
      const target = data.attachments.find((a) => a.id === attachmentId);
      if (!target) return undefined;
      try {
        return await getFile(target.fileId);
      } catch {
        return undefined;
      }
    },
    [data],
  );

  const updateNote = useCallback(
    (attachmentId: string, note: string): ActionResult => {
      const target = data.attachments.find((a) => a.id === attachmentId);
      if (!target) return fail('未找到要修改备注的附件');
      const trimmed = typeof note === 'string'
        ? note.trim().slice(0, ATTACHMENT_LIMITS.maxNoteLength)
        : '';
      if (trimmed === (target.note ?? '')) return ok('备注未发生变化');
      const now = nowIso();
      const operator = data.settings.defaultOperator;
      // 写元数据
      dispatch({ type: 'UPDATE_ATTACHMENT', payload: { ...target, note: trimmed } });
      // 追加日志
      dispatch({
        type: 'APPEND_CONTRACT_LOG',
        payload: {
          kind: target.ownerKind,
          id: target.ownerId,
          log: makeLog('编辑', operator, noteLogDetail(target.note ?? '', trimmed), now),
          now,
        },
      });
      return ok('附件备注已更新');
    },
    [data, dispatch],
  );

  return {
    list,
    count,
    uploading,
    storageReady,
    missingIds,
    upload,
    uploadMany,
    remove,
    loadBlob,
    updateNote,
  };
}
