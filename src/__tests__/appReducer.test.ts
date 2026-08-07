/**
 * src/state/appReducer.ts 单元测试
 * 契约来源：DESIGN.md §4.10（全局状态 reducer，纯函数、不可变）
 *
 * 重点：
 * 1. 每个 action 返回「新顶层对象」（引用 ≠ 旧 state），除非明确是 no-op；
 * 2. 绝不修改入参 state 及其内部数组（不可变更新）；
 * 3. 用 toBe 做引用相等断言，确保没有原地 push/splice/赋值。
 */
import { describe, expect, it } from 'vitest';
import { appReducer } from '@/state/appReducer';
import type { AppData, LogEntry } from '@/types/contract';
import { makeAppData, makeAttachment, makeBusiness, makeFramework, makeTask, NOW } from './factories';

/** 构造一份含多份实体、便于做增删改断言的初始 state */
function seededState(): AppData {
  return makeAppData({
    frameworkContracts: [
      makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' }),
      makeFramework({ id: 'fw-2', contractNo: 'FW-2026-002' }),
    ],
    businessContracts: [
      makeBusiness({ id: 'bz-1', contractNo: 'BZ-2026-0001', frameworkContractNo: 'FW-2026-001' }),
    ],
    renewalTasks: [
      makeTask({ id: 't-1', key: 'fw-1::2026-12-31', frameworkId: 'fw-1', expiryDate: '2026-12-31' }),
    ],
  });
}

describe('appReducer.SET_DATA', () => {
  it('返回新对象且内容等于 payload', () => {
    const state = makeAppData();
    const payload = seededState();
    const result = appReducer(state, { type: 'SET_DATA', payload });
    expect(result).not.toBe(state);
    expect(result).not.toBe(payload);
    expect(result.frameworkContracts).toHaveLength(2);
  });

  it('不修改 payload 原对象', () => {
    const payload = seededState();
    const snapshot = JSON.parse(JSON.stringify(payload));
    appReducer(makeAppData(), { type: 'SET_DATA', payload });
    expect(payload).toEqual(snapshot);
  });
});

describe('appReducer.REFRESH', () => {
  it('返回新顶层对象，并替换三份列表', () => {
    const state = seededState();
    const fresh = {
      frameworkContracts: [makeFramework({ id: 'fw-new' })],
      businessContracts: [makeBusiness({ id: 'bz-new' })],
      renewalTasks: [makeTask({ id: 't-new' })],
    };
    const result = appReducer(state, { type: 'REFRESH', payload: fresh });
    expect(result).not.toBe(state);
    expect(result.frameworkContracts).toHaveLength(1);
    expect(result.businessContracts).toHaveLength(1);
    expect(result.renewalTasks).toHaveLength(1);
  });

  it('保留 state 的其它字段（如 settings）', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'REFRESH',
      payload: { frameworkContracts: [], businessContracts: [], renewalTasks: [] },
    });
    expect(result.settings).toBe(state.settings);
  });

  it('不修改原 state 的数组引用与长度', () => {
    const state = seededState();
    const oldFw = state.frameworkContracts;
    appReducer(state, {
      type: 'REFRESH',
      payload: { frameworkContracts: [], businessContracts: [], renewalTasks: [] },
    });
    expect(state.frameworkContracts).toBe(oldFw);
    expect(state.frameworkContracts).toHaveLength(2);
  });
});

describe('appReducer.ADD_FRAMEWORK', () => {
  it('返回新对象，框架数组长度 +1，末位为 payload', () => {
    const state = seededState();
    const newFw = makeFramework({ id: 'fw-3', contractNo: 'FW-2026-003' });
    const result = appReducer(state, { type: 'ADD_FRAMEWORK', payload: newFw });
    expect(result).not.toBe(state);
    expect(result.frameworkContracts).toHaveLength(3);
    expect(result.frameworkContracts[2]).toBe(newFw);
  });

  it('不修改原 state 的框架数组（引用与长度不变）', () => {
    const state = seededState();
    const oldFw = state.frameworkContracts;
    appReducer(state, {
      type: 'ADD_FRAMEWORK',
      payload: makeFramework({ id: 'fw-3' }),
    });
    expect(state.frameworkContracts).toBe(oldFw);
    expect(oldFw).toHaveLength(2);
  });
});

describe('appReducer.UPDATE_FRAMEWORK', () => {
  it('匹配 id 被替换为 payload，其它项保持原引用', () => {
    const state = seededState();
    const updated = makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001', insurerName: '已更新' });
    const result = appReducer(state, { type: 'UPDATE_FRAMEWORK', payload: updated });
    expect(result).not.toBe(state);
    expect(result.frameworkContracts).toHaveLength(2);
    expect(result.frameworkContracts[0]).toBe(updated);
    expect(result.frameworkContracts[1]).toBe(state.frameworkContracts[1]);
  });

  it('不修改原 state 的框架数组', () => {
    const state = seededState();
    const oldFw = state.frameworkContracts;
    appReducer(state, {
      type: 'UPDATE_FRAMEWORK',
      payload: makeFramework({ id: 'fw-1', insurerName: 'x' }),
    });
    expect(state.frameworkContracts).toBe(oldFw);
    expect(state.frameworkContracts[0].insurerName).toBe('平安财险');
  });
});

describe('appReducer.DELETE_FRAMEWORK', () => {
  it('按 id 删除对应框架', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'DELETE_FRAMEWORK',
      payload: { id: 'fw-1' },
    });
    expect(result).not.toBe(state);
    expect(result.frameworkContracts.map((f) => f.id)).toEqual(['fw-2']);
  });

  it('不修改原 state 的框架数组', () => {
    const state = seededState();
    const oldFw = state.frameworkContracts;
    appReducer(state, { type: 'DELETE_FRAMEWORK', payload: { id: 'fw-1' } });
    expect(state.frameworkContracts).toBe(oldFw);
    expect(oldFw).toHaveLength(2);
  });
});

describe('appReducer.ADD_BUSINESS', () => {
  it('返回新对象，业务数组长度 +1', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'ADD_BUSINESS',
      payload: makeBusiness({ id: 'bz-2', contractNo: 'BZ-2026-0002' }),
    });
    expect(result).not.toBe(state);
    expect(result.businessContracts).toHaveLength(2);
  });

  it('不修改原 state 的业务数组', () => {
    const state = seededState();
    const oldBz = state.businessContracts;
    appReducer(state, {
      type: 'ADD_BUSINESS',
      payload: makeBusiness({ id: 'bz-2' }),
    });
    expect(state.businessContracts).toBe(oldBz);
    expect(oldBz).toHaveLength(1);
  });
});

describe('appReducer.UPDATE_BUSINESS', () => {
  it('匹配 id 被替换为 payload', () => {
    const state = seededState();
    const updated = makeBusiness({ id: 'bz-1', contractNo: 'BZ-2026-0001', clientName: '已更新' });
    const result = appReducer(state, { type: 'UPDATE_BUSINESS', payload: updated });
    expect(result).not.toBe(state);
    expect(result.businessContracts[0]).toBe(updated);
  });

  it('不修改原 state 的业务数组', () => {
    const state = seededState();
    const oldBz = state.businessContracts;
    appReducer(state, {
      type: 'UPDATE_BUSINESS',
      payload: makeBusiness({ id: 'bz-1', clientName: 'x' }),
    });
    expect(state.businessContracts).toBe(oldBz);
    expect(oldBz[0].clientName).toBe('甲方集团');
  });
});

describe('appReducer.UPDATE_BUSINESSES', () => {
  it('空 payload 为 no-op：返回同一 state 引用', () => {
    const state = seededState();
    const result = appReducer(state, { type: 'UPDATE_BUSINESSES', payload: [] });
    expect(result).toBe(state);
  });

  it('非空 payload 按 id 批量 patch，返回新对象', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'UPDATE_BUSINESSES',
      payload: [
        makeBusiness({ id: 'bz-1', contractNo: 'BZ-2026-0001', clientName: '批量更新' }),
      ],
    });
    expect(result).not.toBe(state);
    expect(result.businessContracts[0].clientName).toBe('批量更新');
    // 框架数组等不受影响
    expect(result.frameworkContracts).toBe(state.frameworkContracts);
  });

  it('不修改原 state 的业务数组', () => {
    const state = seededState();
    const oldBz = state.businessContracts;
    appReducer(state, {
      type: 'UPDATE_BUSINESSES',
      payload: [makeBusiness({ id: 'bz-1', clientName: 'x' })],
    });
    expect(state.businessContracts).toBe(oldBz);
  });
});

describe('appReducer.DELETE_BUSINESS', () => {
  it('按 id 删除对应业务', () => {
    const state = seededState();
    const result = appReducer(state, { type: 'DELETE_BUSINESS', payload: { id: 'bz-1' } });
    expect(result).not.toBe(state);
    expect(result.businessContracts).toHaveLength(0);
  });

  it('不修改原 state 的业务数组', () => {
    const state = seededState();
    const oldBz = state.businessContracts;
    appReducer(state, { type: 'DELETE_BUSINESS', payload: { id: 'bz-1' } });
    expect(state.businessContracts).toBe(oldBz);
  });
});

describe('appReducer.ADD_RENEWAL_TASKS', () => {
  it('空 payload 为 no-op：返回同一 state 引用', () => {
    const state = seededState();
    const result = appReducer(state, { type: 'ADD_RENEWAL_TASKS', payload: [] });
    expect(result).toBe(state);
  });

  it('非空 payload 追加待办，返回新对象', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'ADD_RENEWAL_TASKS',
      payload: [makeTask({ id: 't-2', key: 'k2' })],
    });
    expect(result).not.toBe(state);
    expect(result.renewalTasks).toHaveLength(2);
  });

  it('不修改原 state 的待办数组', () => {
    const state = seededState();
    const oldTasks = state.renewalTasks;
    appReducer(state, {
      type: 'ADD_RENEWAL_TASKS',
      payload: [makeTask({ id: 't-2' })],
    });
    expect(state.renewalTasks).toBe(oldTasks);
  });
});

describe('appReducer.UPDATE_RENEWAL_TASK', () => {
  it('匹配 id 被替换为 payload', () => {
    const state = seededState();
    const updated = makeTask({ id: 't-1', key: 'fw-1::2026-12-31', status: 'completed' });
    const result = appReducer(state, { type: 'UPDATE_RENEWAL_TASK', payload: updated });
    expect(result).not.toBe(state);
    expect(result.renewalTasks[0]).toBe(updated);
  });

  it('不修改原 state 的待办数组', () => {
    const state = seededState();
    const oldTasks = state.renewalTasks;
    appReducer(state, {
      type: 'UPDATE_RENEWAL_TASK',
      payload: makeTask({ id: 't-1', status: 'completed' }),
    });
    expect(state.renewalTasks).toBe(oldTasks);
    expect(oldTasks[0].status).toBe('open');
  });
});

describe('appReducer.REMOVE_RENEWAL_TASKS_BY_FRAMEWORK', () => {
  it('按 frameworkId 过滤掉对应待办', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'REMOVE_RENEWAL_TASKS_BY_FRAMEWORK',
      payload: { frameworkId: 'fw-1' },
    });
    expect(result).not.toBe(state);
    expect(result.renewalTasks).toHaveLength(0);
  });

  it('不修改原 state 的待办数组', () => {
    const state = seededState();
    const oldTasks = state.renewalTasks;
    appReducer(state, {
      type: 'REMOVE_RENEWAL_TASKS_BY_FRAMEWORK',
      payload: { frameworkId: 'fw-1' },
    });
    expect(state.renewalTasks).toBe(oldTasks);
  });
});

describe('appReducer.UPDATE_SETTINGS', () => {
  it('合并 settings，返回新对象且新 settings 为新引用', () => {
    const state = seededState();
    const result = appReducer(state, {
      type: 'UPDATE_SETTINGS',
      payload: { defaultRemindDays: 45 },
    });
    expect(result).not.toBe(state);
    expect(result.settings).not.toBe(state.settings);
    expect(result.settings.defaultRemindDays).toBe(45);
    // 未覆盖字段保留
    expect(result.settings.signingEntity).toBe(state.settings.signingEntity);
  });

  it('不修改原 state 的 settings 与数组', () => {
    const state = seededState();
    const oldSettings = state.settings;
    appReducer(state, { type: 'UPDATE_SETTINGS', payload: { defaultRemindDays: 45 } });
    expect(state.settings).toBe(oldSettings);
    expect(state.settings.defaultRemindDays).toBe(60);
    expect(state.frameworkContracts).toHaveLength(2);
  });
});

describe('appReducer.CLEAR_ALL', () => {
  it('返回新对象且内容等于 payload', () => {
    const state = seededState();
    const payload = makeAppData();
    const result = appReducer(state, { type: 'CLEAR_ALL', payload });
    expect(result).not.toBe(state);
    expect(result).toEqual(payload);
  });

  it('不修改原 state', () => {
    const state = seededState();
    const snapshot = JSON.parse(JSON.stringify(state));
    appReducer(state, { type: 'CLEAR_ALL', payload: makeAppData() });
    expect(state).toEqual(snapshot);
  });
});

describe('appReducer 未知 action', () => {
  it('返回同一 state 引用（原样透传）', () => {
    const state = seededState();
    // @ts-expect-error 故意传入未定义的 action 类型
    const result = appReducer(state, { type: 'UNKNOWN_ACTION' });
    expect(result).toBe(state);
  });
});

/* ========================= v2 附件元数据 action ========================= */

describe('appReducer.ADD_ATTACHMENT', () => {
  it('附件数组长度 +1，末位为 payload，返回新对象', () => {
    const state = seededState();
    const att = makeAttachment({ id: 'att-1', ownerKind: 'framework', ownerId: 'fw-1' });
    const result = appReducer(state, { type: 'ADD_ATTACHMENT', payload: att });
    expect(result).not.toBe(state);
    expect(result.attachments).toHaveLength(1);
    expect(result.attachments[0]).toBe(att);
  });

  it('不修改原 state 的附件数组（引用与长度不变）', () => {
    const state = seededState();
    const oldAtt = state.attachments;
    appReducer(state, { type: 'ADD_ATTACHMENT', payload: makeAttachment({ id: 'att-1' }) });
    expect(state.attachments).toBe(oldAtt);
    expect(state.attachments).toHaveLength(0);
  });
});

describe('appReducer.UPDATE_ATTACHMENT', () => {
  it('匹配 id 被替换为 payload，其它项保持引用', () => {
    const attA = makeAttachment({ id: 'att-a', ownerId: 'fw-1' });
    const attB = makeAttachment({ id: 'att-b', ownerId: 'fw-2' });
    const state = makeAppData({ attachments: [attA, attB] });
    const updated = makeAttachment({ id: 'att-a', ownerId: 'fw-1', note: '已更新' });
    const result = appReducer(state, { type: 'UPDATE_ATTACHMENT', payload: updated });
    expect(result).not.toBe(state);
    expect(result.attachments).toHaveLength(2);
    expect(result.attachments[0]).toBe(updated);
    expect(result.attachments[1]).toBe(attB);
  });

  it('不修改原 state 的附件数组', () => {
    const attA = makeAttachment({ id: 'att-a' });
    const state = makeAppData({ attachments: [attA] });
    const oldAtt = state.attachments;
    appReducer(state, { type: 'UPDATE_ATTACHMENT', payload: makeAttachment({ id: 'att-a', note: 'x' }) });
    expect(state.attachments).toBe(oldAtt);
  });
});

describe('appReducer.REMOVE_ATTACHMENT', () => {
  it('按 id 删除对应附件', () => {
    const attA = makeAttachment({ id: 'att-a', ownerId: 'fw-1' });
    const attB = makeAttachment({ id: 'att-b', ownerId: 'fw-1' });
    const state = makeAppData({ attachments: [attA, attB] });
    const result = appReducer(state, { type: 'REMOVE_ATTACHMENT', payload: { id: 'att-a' } });
    expect(result).not.toBe(state);
    expect(result.attachments.map((a) => a.id)).toEqual(['att-b']);
  });

  it('不修改原 state 的附件数组', () => {
    const attA = makeAttachment({ id: 'att-a' });
    const state = makeAppData({ attachments: [attA] });
    const oldAtt = state.attachments;
    appReducer(state, { type: 'REMOVE_ATTACHMENT', payload: { id: 'att-a' } });
    expect(state.attachments).toBe(oldAtt);
    expect(state.attachments).toHaveLength(1);
  });
});

describe('appReducer.REMOVE_ATTACHMENTS_BY_OWNER', () => {
  const attFw1 = makeAttachment({ id: 'att-fw1', ownerKind: 'framework', ownerId: 'fw-1' });
  const attFw2 = makeAttachment({ id: 'att-fw2', ownerKind: 'framework', ownerId: 'fw-2' });
  const attBz1 = makeAttachment({ id: 'att-bz1', ownerKind: 'business', ownerId: 'bz-1' });

  it('按 ownerKind + ownerId 过滤掉对应附件', () => {
    const state = makeAppData({ attachments: [attFw1, attFw2, attBz1] });
    const result = appReducer(state, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'framework', ownerId: 'fw-1' },
    });
    expect(result.attachments.map((a) => a.id)).toEqual(['att-fw2', 'att-bz1']);
  });

  it('有命中时返回新顶层对象', () => {
    const state = makeAppData({ attachments: [attFw1, attFw2] });
    const result = appReducer(state, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'framework', ownerId: 'fw-1' },
    });
    expect(result).not.toBe(state);
  });

  it('无命中时为 no-op：返回同一 state 引用（避免无谓重渲染）', () => {
    const state = makeAppData({ attachments: [attFw1] });
    const result = appReducer(state, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'framework', ownerId: 'fw-ghost' },
    });
    expect(result).toBe(state);
  });

  it('不修改原 state 的附件数组', () => {
    const state = makeAppData({ attachments: [attFw1, attFw2] });
    const oldAtt = state.attachments;
    appReducer(state, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'framework', ownerId: 'fw-1' },
    });
    expect(state.attachments).toBe(oldAtt);
    expect(state.attachments).toHaveLength(2);
  });
});

describe('appReducer.APPEND_CONTRACT_LOG', () => {
  const baseLog = (id: string, action: LogEntry['action'], detail: string): LogEntry => ({
    id,
    timestamp: NOW,
    operator: '管理员',
    action,
    detail,
  });

  it('framework：追加一条日志并刷新 updatedAt，返回新对象', () => {
    const fw = makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' });
    const state = makeAppData({ frameworkContracts: [fw] });
    const log = baseLog('log-1', '上传附件', '上传附件：a.pdf（2.3 MB）');
    const result = appReducer(state, {
      type: 'APPEND_CONTRACT_LOG',
      payload: { kind: 'framework', id: 'fw-1', log, now: NOW },
    });
    expect(result).not.toBe(state);
    expect(result.frameworkContracts[0].logs).toHaveLength(1);
    expect(result.frameworkContracts[0].logs[0]).toBe(log);
    expect(result.frameworkContracts[0].updatedAt).toBe(NOW);
  });

  it('business：追加一条日志并刷新 updatedAt', () => {
    const bz = makeBusiness({ id: 'bz-1', contractNo: 'BZ-2026-0001' });
    const state = makeAppData({ businessContracts: [bz] });
    const log = baseLog('log-2', '删除附件', '删除附件：a.pdf');
    const result = appReducer(state, {
      type: 'APPEND_CONTRACT_LOG',
      payload: { kind: 'business', id: 'bz-1', log, now: NOW },
    });
    expect(result.businessContracts[0].logs).toHaveLength(1);
    expect(result.businessContracts[0].updatedAt).toBe(NOW);
  });

  it('只动目标合同，其它合同保持原引用', () => {
    const fw1 = makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' });
    const fw2 = makeFramework({ id: 'fw-2', contractNo: 'FW-2026-002' });
    const state = makeAppData({ frameworkContracts: [fw1, fw2] });
    const log = baseLog('log-1', '上传附件', 'x');
    const result = appReducer(state, {
      type: 'APPEND_CONTRACT_LOG',
      payload: { kind: 'framework', id: 'fw-1', log, now: NOW },
    });
    expect(result.frameworkContracts[1]).toBe(fw2);
    expect(result.frameworkContracts[0]).not.toBe(fw1);
  });

  it('不修改原 state 的合同数组', () => {
    const fw = makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' });
    const state = makeAppData({ frameworkContracts: [fw] });
    const oldFw = state.frameworkContracts;
    const log = baseLog('log-1', '上传附件', 'x');
    appReducer(state, {
      type: 'APPEND_CONTRACT_LOG',
      payload: { kind: 'framework', id: 'fw-1', log, now: NOW },
    });
    expect(state.frameworkContracts).toBe(oldFw);
    expect(state.frameworkContracts[0].logs).toHaveLength(0);
  });
});

describe('appReducer 级联删除回归（附件元数据同步移除）', () => {
  it('DELETE_FRAMEWORK 本身只删框架合同，不碰附件元数据', () => {
    const att1 = makeAttachment({ id: 'att-1', ownerKind: 'framework', ownerId: 'fw-1' });
    const att2 = makeAttachment({ id: 'att-2', ownerKind: 'framework', ownerId: 'fw-2' });
    const state = makeAppData({
      frameworkContracts: [
        makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' }),
        makeFramework({ id: 'fw-2', contractNo: 'FW-2026-002' }),
      ],
      attachments: [att1, att2],
    });
    const afterDelete = appReducer(state, { type: 'DELETE_FRAMEWORK', payload: { id: 'fw-1' } });
    // 框架被删，但附件元数据仍在（级联由 AppProvider 额外派发）
    expect(afterDelete.frameworkContracts.map((f) => f.id)).toEqual(['fw-2']);
    expect(afterDelete.attachments).toHaveLength(2);
  });

  it('级联接线：DELETE_FRAMEWORK 后由 AppProvider 派发 REMOVE_ATTACHMENTS_BY_OWNER 同步清附件', () => {
    const att1 = makeAttachment({ id: 'att-1', ownerKind: 'framework', ownerId: 'fw-1' });
    const att2 = makeAttachment({ id: 'att-2', ownerKind: 'framework', ownerId: 'fw-2' });
    const state = makeAppData({
      frameworkContracts: [
        makeFramework({ id: 'fw-1', contractNo: 'FW-2026-001' }),
        makeFramework({ id: 'fw-2', contractNo: 'FW-2026-002' }),
      ],
      attachments: [att1, att2],
    });
    // 第一步：删框架合同（reducer 仅删合同本身）
    const afterDelete = appReducer(state, { type: 'DELETE_FRAMEWORK', payload: { id: 'fw-1' } });
    expect(afterDelete.attachments).toHaveLength(2);
    // 第二步：AppProvider 级联派发移除该 owner 的附件元数据
    const afterCascade = appReducer(afterDelete, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'framework', ownerId: 'fw-1' },
    });
    expect(afterCascade.attachments.map((a) => a.id)).toEqual(['att-2']);
    expect(afterCascade.frameworkContracts.map((f) => f.id)).toEqual(['fw-2']);
  });

  it('级联删除业务合同同样移除其附件元数据', () => {
    const attBz = makeAttachment({ id: 'att-bz', ownerKind: 'business', ownerId: 'bz-1' });
    const state = makeAppData({
      businessContracts: [makeBusiness({ id: 'bz-1', contractNo: 'BZ-2026-0001' })],
      attachments: [attBz],
    });
    const afterDelete = appReducer(state, { type: 'DELETE_BUSINESS', payload: { id: 'bz-1' } });
    expect(afterDelete.businessContracts).toHaveLength(0);
    expect(afterDelete.attachments).toHaveLength(1);
    const afterCascade = appReducer(afterDelete, {
      type: 'REMOVE_ATTACHMENTS_BY_OWNER',
      payload: { ownerKind: 'business', ownerId: 'bz-1' },
    });
    expect(afterCascade.attachments).toHaveLength(0);
  });
});
