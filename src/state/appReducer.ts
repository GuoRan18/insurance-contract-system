/**
 * 全局状态 reducer（纯函数，可直接单测）。
 * **职责边界**：只做数据装配（数组增删改、对象替换），不做任何业务计算。
 * 业务计算（状态推导、待办生成、佣金/到期日重算）在 dispatch 之前由 `useContracts()` 调 domain 完成。
 * 所有更新一律不可变：不使用 push/splice/直接赋值。
 */
import type {
  AppData,
  AppSettings,
  BusinessContract,
  ContractAttachment,
  ContractKind,
  DateTimeString,
  FrameworkContract,
  LogEntry,
  RenewalTask,
} from '@/types/contract';

/** 全局 Action 联合类型 */
export type AppAction =
  /** 整体替换（加载/导入/清空还原） */
  | { type: 'SET_DATA'; payload: AppData }
  /** 启动或跨天刷新：payload 为已由 domain 算好的三份列表 */
  | {
      type: 'REFRESH';
      payload: {
        frameworkContracts: FrameworkContract[];
        businessContracts: BusinessContract[];
        renewalTasks: RenewalTask[];
      };
    }
  | { type: 'ADD_FRAMEWORK'; payload: FrameworkContract }
  | { type: 'UPDATE_FRAMEWORK'; payload: FrameworkContract }
  | { type: 'DELETE_FRAMEWORK'; payload: { id: string } }
  | { type: 'ADD_BUSINESS'; payload: BusinessContract }
  | { type: 'UPDATE_BUSINESS'; payload: BusinessContract }
  /** 批量替换业务合同（框架合同编号级联更新时使用） */
  | { type: 'UPDATE_BUSINESSES'; payload: BusinessContract[] }
  | { type: 'DELETE_BUSINESS'; payload: { id: string } }
  | { type: 'ADD_RENEWAL_TASKS'; payload: RenewalTask[] }
  | { type: 'UPDATE_RENEWAL_TASK'; payload: RenewalTask }
  | { type: 'REMOVE_RENEWAL_TASKS_BY_FRAMEWORK'; payload: { frameworkId: string } }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<AppSettings> }
  /* ---------------- v2 附件（元数据装配，文件本体由 storage 层管理） ---------------- */
  | { type: 'ADD_ATTACHMENT'; payload: ContractAttachment }
  | { type: 'UPDATE_ATTACHMENT'; payload: ContractAttachment }
  | { type: 'REMOVE_ATTACHMENT'; payload: { id: string } }
  | { type: 'REMOVE_ATTACHMENTS_BY_OWNER'; payload: { ownerKind: ContractKind; ownerId: string } }
  /** 给指定合同追加一条日志并刷新 updatedAt（log 由 domain 的 makeLog 在 dispatch 前构造） */
  | {
      type: 'APPEND_CONTRACT_LOG';
      payload: { kind: ContractKind; id: string; log: LogEntry; now: DateTimeString };
    }
  | { type: 'CLEAR_ALL'; payload: AppData };

/**
 * 全局 reducer。未知 action 原样返回旧 state。
 */
export function appReducer(state: AppData, action: AppAction): AppData {
  switch (action.type) {
    case 'SET_DATA':
      return { ...action.payload };

    case 'REFRESH':
      return {
        ...state,
        frameworkContracts: action.payload.frameworkContracts,
        businessContracts: action.payload.businessContracts,
        renewalTasks: action.payload.renewalTasks,
      };

    case 'ADD_FRAMEWORK':
      return { ...state, frameworkContracts: [...state.frameworkContracts, action.payload] };

    case 'UPDATE_FRAMEWORK':
      return {
        ...state,
        frameworkContracts: state.frameworkContracts.map((f) =>
          f.id === action.payload.id ? action.payload : f,
        ),
      };

    case 'DELETE_FRAMEWORK':
      return {
        ...state,
        frameworkContracts: state.frameworkContracts.filter((f) => f.id !== action.payload.id),
      };

    case 'ADD_BUSINESS':
      return { ...state, businessContracts: [...state.businessContracts, action.payload] };

    case 'UPDATE_BUSINESS':
      return {
        ...state,
        businessContracts: state.businessContracts.map((b) =>
          b.id === action.payload.id ? action.payload : b,
        ),
      };

    case 'UPDATE_BUSINESSES': {
      if (action.payload.length === 0) return state;
      const patch = new Map(action.payload.map((b) => [b.id, b]));
      return {
        ...state,
        businessContracts: state.businessContracts.map((b) => patch.get(b.id) ?? b),
      };
    }

    case 'DELETE_BUSINESS':
      return {
        ...state,
        businessContracts: state.businessContracts.filter((b) => b.id !== action.payload.id),
      };

    case 'ADD_RENEWAL_TASKS':
      if (action.payload.length === 0) return state;
      return { ...state, renewalTasks: [...state.renewalTasks, ...action.payload] };

    case 'UPDATE_RENEWAL_TASK':
      return {
        ...state,
        renewalTasks: state.renewalTasks.map((t) => (t.id === action.payload.id ? action.payload : t)),
      };

    case 'REMOVE_RENEWAL_TASKS_BY_FRAMEWORK':
      return {
        ...state,
        renewalTasks: state.renewalTasks.filter(
          (t) => t.frameworkId !== action.payload.frameworkId,
        ),
      };

    case 'UPDATE_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.payload } };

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
      // 无命中时保持引用不变，避免无谓重渲染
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

    case 'CLEAR_ALL':
      return { ...action.payload };

    default:
      return state;
  }
}
