/**
 * src/domain/status.ts 单元测试
 * 契约来源：DESIGN.md §4.2
 */
import { describe, expect, it } from 'vitest';
import {
  BUSINESS_TRANSITIONS,
  FRAMEWORK_TRANSITIONS,
  applyTransition,
  canTransition,
  deriveBusinessStatus,
  deriveFrameworkStatus,
  getWarningLevel,
  refreshBusinessStatuses,
  refreshFrameworkStatuses,
} from '@/domain/status';
import {
  D_FAR,
  D_PAST,
  D_YELLOW,
  NOW,
  TODAY,
  makeBusiness,
  makeFramework,
} from './factories';

describe('status.getWarningLevel 边界值', () => {
  it('daysLeft = 7 落在红色区（含边界）', () => {
    expect(getWarningLevel(7, 60)).toBe('red');
  });

  it('daysLeft = 8 进入橙色区', () => {
    expect(getWarningLevel(8, 60)).toBe('orange');
  });

  it('daysLeft = 30 仍是橙色（含边界）', () => {
    expect(getWarningLevel(30, 60)).toBe('orange');
  });

  it('daysLeft = 31 进入黄色区（remindDays=60）', () => {
    expect(getWarningLevel(31, 60)).toBe('yellow');
  });

  it('daysLeft = 60 仍是黄色（含边界）', () => {
    expect(getWarningLevel(60, 60)).toBe('yellow');
  });

  it('daysLeft = 61 超出提醒窗口，回到绿色', () => {
    expect(getWarningLevel(61, 60)).toBe('green');
  });

  it('daysLeft = 0（当天到期）判红', () => {
    expect(getWarningLevel(0, 60)).toBe('red');
  });

  it('daysLeft 为负数（已逾期）判红', () => {
    expect(getWarningLevel(-1, 60)).toBe('red');
    expect(getWarningLevel(-365, 60)).toBe('red');
  });

  it('daysLeft 为 NaN 时返回 green（不抛异常）', () => {
    expect(getWarningLevel(Number.NaN, 60)).toBe('green');
    expect(getWarningLevel(Number.POSITIVE_INFINITY, 60)).toBe('green');
  });

  it('remindDays = 30 时黄区为空，橙色直接跳绿色（不报错）', () => {
    expect(getWarningLevel(30, 30)).toBe('orange');
    expect(getWarningLevel(31, 30)).toBe('green');
    expect(getWarningLevel(45, 30)).toBe('green');
  });

  it('remindDays < 30 时黄区同样为空', () => {
    expect(getWarningLevel(31, 15)).toBe('green');
    expect(getWarningLevel(20, 15)).toBe('orange');
  });

  it('remindDays 非法（负数 / NaN）时回退到默认 60 天', () => {
    expect(getWarningLevel(45, -5)).toBe('yellow');
    expect(getWarningLevel(45, Number.NaN)).toBe('yellow');
  });

  it('省略 remindDays 时使用默认 60 天', () => {
    expect(getWarningLevel(45)).toBe('yellow');
    expect(getWarningLevel(61)).toBe('green');
  });

  it('remindDays = 0 时提醒窗口最窄', () => {
    expect(getWarningLevel(0, 0)).toBe('red');
    expect(getWarningLevel(31, 0)).toBe('green');
  });
});

describe('status.deriveFrameworkStatus', () => {
  it('人工状态「续签中」原样返回，不被日期覆盖', () => {
    const c = makeFramework({ status: '续签中', expiryDate: D_PAST });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('续签中');
  });

  it('人工状态「已续签」原样返回，不被日期覆盖', () => {
    const c = makeFramework({ status: '已续签', expiryDate: D_PAST });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('已续签');
  });

  it('人工状态「已终止」原样返回，不被日期覆盖', () => {
    const c = makeFramework({ status: '已终止', expiryDate: D_PAST });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('已终止');
  });

  it('生效中 + 距到期 148 天（> remindDays 60）→ 生效中', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_FAR, remindDays: 60 });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('生效中');
  });

  it('生效中 + 距到期 50 天（<= remindDays 60）→ 即将到期', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_YELLOW, remindDays: 60 });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('即将到期');
  });

  it('生效中 + 已逾期 → 已到期', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_PAST });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('已到期');
  });

  it('当天到期（daysLeft = 0）→ 即将到期，而非已到期', () => {
    const c = makeFramework({ status: '生效中', expiryDate: TODAY });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('即将到期');
  });

  it('已到期的合同若日期回到未来则重新变为生效中（自动状态可双向推导）', () => {
    const c = makeFramework({ status: '已到期', expiryDate: D_FAR });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('生效中');
  });

  it('到期日非法时原样返回当前状态', () => {
    const c = makeFramework({ status: '生效中', expiryDate: '' });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('生效中');
  });

  it('remindDays 非法时回退默认 60 天参与判断', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_YELLOW, remindDays: Number.NaN });
    expect(deriveFrameworkStatus(c, TODAY)).toBe('即将到期');
  });
});

describe('status.deriveBusinessStatus', () => {
  it('「已终止」原样返回', () => {
    const c = makeBusiness({ status: '已终止', insuranceEnd: D_FAR });
    expect(deriveBusinessStatus(c, TODAY)).toBe('已终止');
  });

  it('按 insuranceEnd 推导：远期 → 生效中', () => {
    const c = makeBusiness({ status: '生效中', insuranceEnd: D_FAR, remindDays: 60 });
    expect(deriveBusinessStatus(c, TODAY)).toBe('生效中');
  });

  it('按 insuranceEnd 推导：提醒窗口内 → 即将到期', () => {
    const c = makeBusiness({ status: '生效中', insuranceEnd: D_YELLOW, remindDays: 60 });
    expect(deriveBusinessStatus(c, TODAY)).toBe('即将到期');
  });

  it('按 insuranceEnd 推导：已过期 → 已到期', () => {
    const c = makeBusiness({ status: '生效中', insuranceEnd: D_PAST });
    expect(deriveBusinessStatus(c, TODAY)).toBe('已到期');
  });

  it('insuranceEnd 非法时原样返回当前状态', () => {
    const c = makeBusiness({ status: '即将到期', insuranceEnd: '2026-02-30' });
    expect(deriveBusinessStatus(c, TODAY)).toBe('即将到期');
  });

  it('业务合同的推导只看 insuranceEnd，不受 expiryDate 类字段影响', () => {
    const c = makeBusiness({ status: '生效中', insuranceStart: D_PAST, insuranceEnd: D_FAR });
    expect(deriveBusinessStatus(c, TODAY)).toBe('生效中');
  });
});

describe('status 状态机邻接表', () => {
  it('框架合同「已终止」是终态', () => {
    expect(FRAMEWORK_TRANSITIONS['已终止']).toEqual([]);
  });

  it('业务合同「已终止」是终态', () => {
    expect(BUSINESS_TRANSITIONS['已终止']).toEqual([]);
  });

  it('业务合同状态机不含「续签中 / 已续签」', () => {
    const allTargets = Object.values(BUSINESS_TRANSITIONS).flat();
    expect(allTargets).not.toContain('续签中');
    expect(allTargets).not.toContain('已续签');
  });
});

describe('status.canTransition', () => {
  it('合法流转：即将到期 → 续签中（框架）为 true', () => {
    expect(canTransition('即将到期', '续签中', 'framework')).toBe(true);
  });

  it('合法流转：续签中 → 已续签、已续签 → 生效中', () => {
    expect(canTransition('续签中', '已续签', 'framework')).toBe(true);
    expect(canTransition('已续签', '生效中', 'framework')).toBe(true);
  });

  it('非法流转：已终止 → 生效中 为 false', () => {
    expect(canTransition('已终止', '生效中', 'framework')).toBe(false);
  });

  it('非法流转：生效中 → 续签中 为 false（必须先进入即将到期/已到期）', () => {
    expect(canTransition('生效中', '续签中', 'framework')).toBe(false);
  });

  it('from === to 视为幂等无操作，返回 true', () => {
    expect(canTransition('生效中', '生效中', 'framework')).toBe(true);
    expect(canTransition('已终止', '已终止', 'framework')).toBe(true);
    expect(canTransition('已到期', '已到期', 'business')).toBe(true);
  });

  it('业务合同不允许流转到「续签中」', () => {
    expect(canTransition('即将到期', '续签中', 'business')).toBe(false);
  });

  it('业务合同合法流转：已到期 → 已终止', () => {
    expect(canTransition('已到期', '已终止', 'business')).toBe(true);
  });

  it('未知状态返回 false', () => {
    expect(canTransition('不存在的状态' as never, '生效中', 'framework')).toBe(false);
  });
});

describe('status.applyTransition', () => {
  it('非法流转返回 { ok:false, error } 且不修改原对象', () => {
    const c = makeFramework({ status: '已终止', logs: [] });
    const snapshot = JSON.stringify(c);
    const result = applyTransition(c, '生效中', { operator: '张三', kind: 'framework', now: NOW });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('不允许从「已终止」流转到「生效中」');
    }
    expect(JSON.stringify(c)).toBe(snapshot);
    expect(c.logs).toHaveLength(0);
  });

  it('合法流转返回新对象，status 更新且原对象不变', () => {
    const c = makeFramework({ status: '生效中' });
    const result = applyTransition(c, '已终止', { operator: '张三', kind: 'framework', now: NOW });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract).not.toBe(c);
      expect(result.contract.status).toBe('已终止');
      expect(result.contract.updatedAt).toBe(NOW);
    }
    expect(c.status).toBe('生效中');
  });

  it('合法流转追加一条含「前值 → 后值」的状态变更日志', () => {
    const c = makeFramework({ status: '生效中', logs: [] });
    const result = applyTransition(c, '已终止', { operator: '张三', kind: 'framework', now: NOW });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.logs).toHaveLength(1);
      const log = result.contract.logs[0];
      expect(log.action).toBe('状态变更');
      expect(log.operator).toBe('张三');
      expect(log.timestamp).toBe(NOW);
      expect(log.detail).toContain('生效中 → 已终止');
    }
  });

  it('传入 reason 时日志附带原因', () => {
    const c = makeFramework({ status: '生效中' });
    const result = applyTransition(c, '已终止', {
      operator: '张三',
      reason: '双方协商解除',
      kind: 'framework',
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.logs[0].detail).toBe('状态：生效中 → 已终止；原因：双方协商解除');
    }
  });

  it('reason 为纯空格时按无原因处理', () => {
    const c = makeFramework({ status: '生效中' });
    const result = applyTransition(c, '已终止', {
      operator: '张三',
      reason: '   ',
      kind: 'framework',
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.logs[0].detail).toBe('状态：生效中 → 已终止');
    }
  });

  it('operator 为空串时回退到默认操作人', () => {
    const c = makeFramework({ status: '生效中' });
    const result = applyTransition(c, '已终止', { operator: '', kind: 'framework', now: NOW });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.logs[0].operator).toBe('管理员');
    }
  });

  it('from === to 时保持原引用且不追加日志', () => {
    const c = makeFramework({ status: '生效中', logs: [] });
    const result = applyTransition(c, '生效中', { operator: '张三', kind: 'framework', now: NOW });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract).toBe(c);
      expect(result.contract.logs).toHaveLength(0);
    }
  });

  it('业务合同的非法流转同样被拦截', () => {
    const b = makeBusiness({ status: '即将到期' });
    const result = applyTransition(b, '续签中', { operator: '张三', kind: 'business', now: NOW });
    expect(result.ok).toBe(false);
  });
});

describe('status.refreshFrameworkStatuses', () => {
  it('状态未变化时保持原对象引用，changed 为 0，且整个数组也是原引用', () => {
    const a = makeFramework({ id: 'a', status: '生效中', expiryDate: D_FAR });
    const b = makeFramework({ id: 'b', status: '已终止', expiryDate: D_PAST });
    const list = [a, b];

    const result = refreshFrameworkStatuses(list, TODAY, '系统', NOW);

    expect(result.changed).toBe(0);
    expect(result.list).toBe(list);
    expect(result.list[0]).toBe(a);
    expect(result.list[1]).toBe(b);
  });

  it('只有状态变化的条目才生成新对象，未变化的保持引用相等', () => {
    const stable = makeFramework({ id: 'stable', status: '生效中', expiryDate: D_FAR });
    const changing = makeFramework({ id: 'changing', status: '生效中', expiryDate: D_YELLOW });
    const list = [stable, changing];

    const result = refreshFrameworkStatuses(list, TODAY, '系统', NOW);

    expect(result.changed).toBe(1);
    expect(result.list[0]).toBe(stable);
    expect(result.list[1]).not.toBe(changing);
    expect(result.list[1].status).toBe('即将到期');
  });

  it('变化的条目追加「到期自动流转」日志且不改原对象', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_PAST, logs: [] });
    const result = refreshFrameworkStatuses([c], TODAY, '系统', NOW);

    expect(result.list[0].logs).toHaveLength(1);
    expect(result.list[0].logs[0].detail).toBe('到期自动流转：生效中 → 已到期');
    expect(result.list[0].logs[0].operator).toBe('系统');
    expect(result.list[0].updatedAt).toBe(NOW);
    expect(c.logs).toHaveLength(0);
    expect(c.status).toBe('生效中');
  });

  it('changed 计数在多条变化时准确', () => {
    const list = [
      makeFramework({ id: '1', status: '生效中', expiryDate: D_PAST }),
      makeFramework({ id: '2', status: '生效中', expiryDate: D_YELLOW }),
      makeFramework({ id: '3', status: '生效中', expiryDate: D_FAR }),
      makeFramework({ id: '4', status: '已终止', expiryDate: D_PAST }),
    ];
    const result = refreshFrameworkStatuses(list, TODAY, '系统', NOW);
    expect(result.changed).toBe(2);
  });

  it('空数组返回原引用且 changed 为 0', () => {
    const list: ReturnType<typeof makeFramework>[] = [];
    const result = refreshFrameworkStatuses(list, TODAY, '系统', NOW);
    expect(result.changed).toBe(0);
    expect(result.list).toBe(list);
  });
});

describe('status.refreshBusinessStatuses', () => {
  it('状态未变化时保持原引用', () => {
    const b = makeBusiness({ status: '生效中', insuranceEnd: D_FAR });
    const list = [b];
    const result = refreshBusinessStatuses(list, TODAY, '系统', NOW);

    expect(result.changed).toBe(0);
    expect(result.list).toBe(list);
    expect(result.list[0]).toBe(b);
  });

  it('状态变化时生成新对象并追加日志', () => {
    const b = makeBusiness({ status: '生效中', insuranceEnd: D_PAST, logs: [] });
    const result = refreshBusinessStatuses([b], TODAY, '系统', NOW);

    expect(result.changed).toBe(1);
    expect(result.list[0]).not.toBe(b);
    expect(result.list[0].status).toBe('已到期');
    expect(result.list[0].logs).toHaveLength(1);
  });

  it('「已终止」的业务合同不会被日期刷新覆盖', () => {
    const b = makeBusiness({ status: '已终止', insuranceEnd: D_FAR });
    const result = refreshBusinessStatuses([b], TODAY, '系统', NOW);
    expect(result.changed).toBe(0);
    expect(result.list[0].status).toBe('已终止');
  });
});
