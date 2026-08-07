/**
 * src/domain/renewal.ts 单元测试
 * 契约来源：DESIGN.md §4.4
 * 重点：待办生成的幂等性（关闭后不得反复重生成）与续签落库的完整性。
 */
import { describe, expect, it } from 'vitest';
import {
  closeRenewalTask,
  completeRenewalTask,
  generateRenewalTasks,
  renewFramework,
  renewalTaskKey,
  shouldGenerateRenewalTask,
  startRenewal,
} from '@/domain/renewal';
import { D_FAR, D_PAST, D_YELLOW, NOW, TODAY, makeFramework, makeTask } from './factories';

describe('renewal.renewalTaskKey', () => {
  it('幂等键为 `${frameworkId}::${expiryDate}`', () => {
    expect(renewalTaskKey('fw-1', '2026-12-31')).toBe('fw-1::2026-12-31');
  });

  it('到期日不同则 key 不同（换周期后可再次生成待办）', () => {
    expect(renewalTaskKey('fw-1', '2026-12-31')).not.toBe(renewalTaskKey('fw-1', '2027-12-31'));
  });
});

describe('renewal.shouldGenerateRenewalTask', () => {
  it('自动续签 + 生效中 + 处于提醒窗口内 → true', () => {
    const c = makeFramework({ renewalMode: '自动续签', status: '生效中', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(true);
  });

  it('需重新谈判同样会生成待办', () => {
    const c = makeFramework({ renewalMode: '需重新谈判', status: '生效中', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(true);
  });

  it('到期终止不生成待办', () => {
    const c = makeFramework({ renewalMode: '到期终止', status: '生效中', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(false);
  });

  it('状态为「已终止」不生成待办', () => {
    const c = makeFramework({ status: '已终止', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(false);
  });

  it('状态为「续签中」不生成待办', () => {
    const c = makeFramework({ status: '续签中', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(false);
  });

  it('状态为「已续签」不生成待办', () => {
    const c = makeFramework({ status: '已续签', expiryDate: D_YELLOW });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(false);
  });

  it('尚未进入提醒窗口（剩 148 天 > remindDays 60）→ false', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_FAR, remindDays: 60 });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(false);
  });

  it('到期日已过（daysLeft 为负）但仍在有效状态 → 仍要生成', () => {
    const c = makeFramework({ status: '已到期', expiryDate: D_PAST });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(true);
  });

  it('当天到期（daysLeft = 0）→ 生成', () => {
    const c = makeFramework({ status: '即将到期', expiryDate: TODAY });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(true);
  });

  it('到期日非法 → false', () => {
    expect(shouldGenerateRenewalTask(makeFramework({ expiryDate: '' }), TODAY)).toBe(false);
    expect(shouldGenerateRenewalTask(makeFramework({ expiryDate: '2026-02-30' }), TODAY)).toBe(false);
  });

  it('remindDays 非法时回退默认 60 天参与判断', () => {
    const c = makeFramework({ status: '生效中', expiryDate: D_YELLOW, remindDays: Number.NaN });
    expect(shouldGenerateRenewalTask(c, TODAY)).toBe(true);
  });
});

describe('renewal.generateRenewalTasks 幂等性（核心）', () => {
  const eligibleA = makeFramework({
    id: 'fw-a',
    contractNo: 'FW-2026-001',
    insurerName: '平安财险',
    status: '生效中',
    expiryDate: D_YELLOW,
  });
  const eligibleB = makeFramework({
    id: 'fw-b',
    contractNo: 'FW-2026-002',
    insurerName: '人保财险',
    status: '即将到期',
    expiryDate: '2026-08-20',
  });
  const notEligible = makeFramework({
    id: 'fw-c',
    contractNo: 'FW-2026-003',
    status: '生效中',
    expiryDate: D_FAR,
  });

  it('首次生成得到 N 条待办', () => {
    const created = generateRenewalTasks([eligibleA, eligibleB, notEligible], [], TODAY, NOW);
    expect(created).toHaveLength(2);
    expect(created.map((t) => t.frameworkId).sort()).toEqual(['fw-a', 'fw-b']);
  });

  it('【必过】把结果并入 existingTasks 后再调一次必须返回空数组', () => {
    const frameworks = [eligibleA, eligibleB, notEligible];
    const first = generateRenewalTasks(frameworks, [], TODAY, NOW);
    const second = generateRenewalTasks(frameworks, first, TODAY, NOW);

    expect(first).toHaveLength(2);
    expect(second).toEqual([]);
  });

  it('连续三次调用也保持幂等', () => {
    const frameworks = [eligibleA, eligibleB];
    const acc = generateRenewalTasks(frameworks, [], TODAY, NOW);
    const round2 = generateRenewalTasks(frameworks, acc, TODAY, NOW);
    const round3 = generateRenewalTasks(frameworks, [...acc, ...round2], TODAY, NOW);

    expect(round2).toEqual([]);
    expect(round3).toEqual([]);
  });

  it('待办已被 closed 时同 key 不重新生成', () => {
    const closed = makeTask({
      id: 't-closed',
      frameworkId: 'fw-a',
      expiryDate: D_YELLOW,
      status: 'closed',
      closeReason: '客户明确不再续保',
    });
    const created = generateRenewalTasks([eligibleA], [closed], TODAY, NOW);
    expect(created).toEqual([]);
  });

  it('待办已被 completed 时同 key 不重新生成', () => {
    const completed = makeTask({
      id: 't-done',
      frameworkId: 'fw-a',
      expiryDate: D_YELLOW,
      status: 'completed',
    });
    const created = generateRenewalTasks([eligibleA], [completed], TODAY, NOW);
    expect(created).toEqual([]);
  });

  it('到期日变化（进入新周期）后会生成新的待办', () => {
    const oldTask = makeTask({ frameworkId: 'fw-a', expiryDate: '2025-12-31', status: 'completed' });
    const created = generateRenewalTasks([eligibleA], [oldTask], TODAY, NOW);
    expect(created).toHaveLength(1);
    expect(created[0].expiryDate).toBe(D_YELLOW);
  });

  it('「到期终止」的框架合同不生成待办', () => {
    const terminate = makeFramework({
      id: 'fw-t',
      renewalMode: '到期终止',
      status: '生效中',
      expiryDate: D_YELLOW,
    });
    expect(generateRenewalTasks([terminate], [], TODAY, NOW)).toEqual([]);
  });

  it('「已终止 / 续签中 / 已续签」的框架合同一律不生成待办', () => {
    const blocked = [
      makeFramework({ id: 'x1', status: '已终止', expiryDate: D_YELLOW }),
      makeFramework({ id: 'x2', status: '续签中', expiryDate: D_YELLOW }),
      makeFramework({ id: 'x3', status: '已续签', expiryDate: D_YELLOW }),
    ];
    expect(generateRenewalTasks(blocked, [], TODAY, NOW)).toEqual([]);
  });

  it('同一批次内出现重复 id + 到期日时只生成一条', () => {
    const dup = makeFramework({ id: 'fw-a', status: '生效中', expiryDate: D_YELLOW });
    const created = generateRenewalTasks([eligibleA, dup], [], TODAY, NOW);
    expect(created).toHaveLength(1);
  });

  it('新建待办的字段快照与初始状态正确', () => {
    const [task] = generateRenewalTasks([eligibleA], [], TODAY, NOW);
    expect(task.key).toBe(`fw-a::${D_YELLOW}`);
    expect(task.frameworkId).toBe('fw-a');
    expect(task.frameworkContractNo).toBe('FW-2026-001');
    expect(task.insurerName).toBe('平安财险');
    expect(task.expiryDate).toBe(D_YELLOW);
    expect(task.renewalMode).toBe('自动续签');
    expect(task.status).toBe('open');
    expect(task.createdAt).toBe(NOW);
    expect(task.closedAt).toBeNull();
    expect(task.closeReason).toBe('');
    expect(task.operator).toBe('');
    expect(task.id).toBeTruthy();
  });

  it('空输入返回空数组，不抛异常', () => {
    expect(generateRenewalTasks([], [], TODAY, NOW)).toEqual([]);
  });
});

describe('renewal.renewFramework', () => {
  const base = makeFramework({
    status: '续签中',
    effectiveDate: '2026-01-01',
    termMonths: 12,
    expiryDate: '2026-12-31',
    renewalHistory: [],
    logs: [],
  });

  it('续签成功后到期日更新为新周期', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.effectiveDate).toBe('2027-01-01');
      expect(result.contract.termMonths).toBe(12);
      expect(result.contract.expiryDate).toBe('2027-12-31');
      expect(result.contract.expiryDateOverridden).toBe(false);
      expect(result.contract.updatedAt).toBe(NOW);
    }
  });

  it('renewalHistory 长度 +1 且 previousExpiryDate 记录旧到期日', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      note: '按原条件续签',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.renewalHistory).toHaveLength(1);
      const record = result.contract.renewalHistory[0];
      expect(record.previousExpiryDate).toBe('2026-12-31');
      expect(record.newExpiryDate).toBe('2027-12-31');
      expect(record.renewalDate).toBe(TODAY);
      expect(record.operator).toBe('张三');
      expect(record.note).toBe('按原条件续签');
    }
  });

  it('logs 增加 2 条：一条「续签」、一条「状态变更」', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.logs).toHaveLength(2);
      expect(result.contract.logs[0].action).toBe('续签');
      expect(result.contract.logs[0].detail).toBe(
        '续签完成：到期日 2026-12-31 → 2027-12-31；新生效日 2027-01-01',
      );
      expect(result.contract.logs[1].action).toBe('状态变更');
      expect(result.contract.logs[1].detail).toBe('状态：续签中 → 生效中（新周期）');
    }
  });

  it('新周期足够长时状态回到「生效中」', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.contract.status).toBe('生效中');
  });

  it('传入 newExpiryDate 时按该值落库并把 expiryDateOverridden 置 true', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      newExpiryDate: '2028-06-30',
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.expiryDate).toBe('2028-06-30');
      expect(result.contract.expiryDateOverridden).toBe(true);
    }
  });

  it('newExpiryDate 传空串时视为未覆盖，走自动推算', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      newExpiryDate: '',
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contract.expiryDate).toBe('2027-12-31');
      expect(result.contract.expiryDateOverridden).toBe(false);
    }
  });

  it('newTermMonths < 1 时返回 { ok:false }', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 0,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('新合同期限必须是不小于 1 的整数月');
  });

  it('newTermMonths 为小数时返回 { ok:false }', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12.5,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });
    expect(result.ok).toBe(false);
  });

  it('新生效日期非法时返回 { ok:false }', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-02-30',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('请填写合法的新生效日期');
  });

  it('新到期日非法时返回 { ok:false }', () => {
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      newExpiryDate: '2028-02-30',
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('请填写合法的新到期日');
  });

  it('失败时不修改原合同', () => {
    const snapshot = JSON.stringify(base);
    renewFramework(base, {
      newEffectiveDate: '',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });
    expect(JSON.stringify(base)).toBe(snapshot);
  });

  it('成功时同样不修改原合同（返回全新对象）', () => {
    const snapshot = JSON.stringify(base);
    const result = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });

    expect(JSON.stringify(base)).toBe(snapshot);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.contract).not.toBe(base);
  });

  it('多次续签时 renewalHistory 累加', () => {
    const first = renewFramework(base, {
      newEffectiveDate: '2027-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = renewFramework(first.contract, {
      newEffectiveDate: '2028-01-01',
      newTermMonths: 12,
      operator: '张三',
      today: '2027-12-01',
      now: NOW,
    });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.contract.renewalHistory).toHaveLength(2);
      expect(second.contract.renewalHistory[1].previousExpiryDate).toBe('2027-12-31');
    }
  });
});

describe('renewal.startRenewal', () => {
  it('从「即将到期」启动续签成功，状态变为「续签中」', () => {
    const c = makeFramework({ status: '即将到期' });
    const result = startRenewal(c, '张三', NOW);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.contract.status).toBe('续签中');
  });

  it('从「已到期」启动续签成功', () => {
    const c = makeFramework({ status: '已到期' });
    const result = startRenewal(c, '张三', NOW);
    expect(result.ok).toBe(true);
  });

  it('从「生效中」直接启动续签为非法流转', () => {
    const c = makeFramework({ status: '生效中' });
    const result = startRenewal(c, '张三', NOW);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('不允许');
  });

  it('从「已终止」启动续签为非法流转', () => {
    const result = startRenewal(makeFramework({ status: '已终止' }), '张三', NOW);
    expect(result.ok).toBe(false);
  });
});

describe('renewal.completeRenewalTask', () => {
  it('open 待办标记完成后写入状态、时间与处理人', () => {
    const task = makeTask({ status: 'open' });
    const done = completeRenewalTask(task, '张三', NOW);

    expect(done).not.toBe(task);
    expect(done.status).toBe('completed');
    expect(done.closedAt).toBe(NOW);
    expect(done.operator).toBe('张三');
  });

  it('已 completed 的待办原样返回（引用相等）', () => {
    const task = makeTask({ status: 'completed', operator: '李四' });
    expect(completeRenewalTask(task, '张三', NOW)).toBe(task);
  });

  it('已 closed 的待办原样返回（引用相等）', () => {
    const task = makeTask({ status: 'closed', closeReason: '不再续保' });
    expect(completeRenewalTask(task, '张三', NOW)).toBe(task);
  });

  it('不修改原待办对象', () => {
    const task = makeTask({ status: 'open' });
    completeRenewalTask(task, '张三', NOW);
    expect(task.status).toBe('open');
    expect(task.closedAt).toBeNull();
  });
});

describe('renewal.closeRenewalTask', () => {
  it('reason 为空串时返回 { ok:false, error:"请填写关闭原因" }', () => {
    const result = closeRenewalTask(makeTask(), '', '张三', NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('请填写关闭原因');
  });

  it('reason 为纯空格时同样被拒绝', () => {
    const result = closeRenewalTask(makeTask(), '    ', '张三', NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('请填写关闭原因');
  });

  it('填写原因后成功关闭，原因被 trim', () => {
    const task = makeTask({ status: 'open' });
    const result = closeRenewalTask(task, '  客户明确不再续保  ', '张三', NOW);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.task.status).toBe('closed');
      expect(result.task.closeReason).toBe('客户明确不再续保');
      expect(result.task.closedAt).toBe(NOW);
      expect(result.task.operator).toBe('张三');
      expect(result.task).not.toBe(task);
    }
  });

  it('不修改原待办对象', () => {
    const task = makeTask({ status: 'open' });
    closeRenewalTask(task, '原因', '张三', NOW);
    expect(task.status).toBe('open');
    expect(task.closeReason).toBe('');
  });
});

describe('renewal 端到端：待办生成 → 关闭 → 不再重复生成', () => {
  it('关闭待办后重新扫描不会产生新的同 key 待办', () => {
    const framework = makeFramework({ id: 'fw-e2e', status: '即将到期', expiryDate: D_YELLOW });

    const created = generateRenewalTasks([framework], [], TODAY, NOW);
    expect(created).toHaveLength(1);

    const closeResult = closeRenewalTask(created[0], '客户不再续保', '张三', NOW);
    expect(closeResult.ok).toBe(true);
    if (!closeResult.ok) return;

    const again = generateRenewalTasks([framework], [closeResult.task], TODAY, NOW);
    expect(again).toEqual([]);
  });

  it('完成续签进入新周期后，旧 key 不冲突且新周期到期前才会再生成待办', () => {
    const framework = makeFramework({
      id: 'fw-cycle',
      status: '续签中',
      effectiveDate: '2026-01-01',
      termMonths: 12,
      expiryDate: D_YELLOW,
    });
    const oldTask = makeTask({
      frameworkId: 'fw-cycle',
      expiryDate: D_YELLOW,
      status: 'completed',
    });

    const renewed = renewFramework(framework, {
      newEffectiveDate: '2026-09-25',
      newTermMonths: 12,
      operator: '张三',
      today: TODAY,
      now: NOW,
    });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;

    // 新到期日 2027-09-24，距 2026-08-05 远超 60 天，暂不生成待办
    expect(renewed.contract.expiryDate).toBe('2027-09-24');
    expect(generateRenewalTasks([renewed.contract], [oldTask], TODAY, NOW)).toEqual([]);

    // 时间推进到新周期的提醒窗口内，才会生成一条 key 不同的新待办
    const later = generateRenewalTasks([renewed.contract], [oldTask], '2027-08-01', NOW);
    expect(later).toHaveLength(1);
    expect(later[0].key).toBe('fw-cycle::2027-09-24');
  });
});
