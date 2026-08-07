/**
 * src/domain/backup.ts 单元测试
 * 契约来源：DESIGN.md §4.8
 *
 * 重点验证：
 * 1. 备份导出/导入的序列化往返；
 * 2. parseAppData 的严格校验（非 JSON、缺字段、编号重复 → ok:false + errors）；
 * 3. migrateAppData / parseAppData 的「绝不抛异常」容错补齐；
 * 4. mergeImported 的 replace / merge 两种策略与不可变性。
 */
import { describe, expect, it } from 'vitest';
import {
  createEmptyAppData,
  mergeImported,
  migrateAppData,
  parseAppData,
  serializeAppData,
} from '@/domain/backup';
import { SCHEMA_VERSION } from '@/types/contract';
import { makeAppData, makeAttachment, makeBusiness, makeFramework, makeTask } from './factories';

/**
 * 构造一份「最小合法」导入文本（三个数组齐全、至少一条带 id+contractNo 的记录）。
 * 返回类型故意标成 Record<string, unknown>：下游多个用例会「喂残缺数据」给
 * parseAppData 测容错，若用首元素推断出的完整类型，残缺元素会触发 TS 报错，
 * 那样容错测试本身就没法写了。这里保持「喂垃圾数据」的测试意图。
 */
function validImportPayload(): Record<string, unknown> {
  return {
    frameworkContracts: [
      { id: 'fw-1', contractNo: 'FW-2026-001', insurerName: '平安财险' },
    ],
    businessContracts: [
      { id: 'bz-1', contractNo: 'BZ-2026-0001', clientName: '甲方集团' },
    ],
    renewalTasks: [
      { id: 't-1', key: 'fw-1::2026-12-31', frameworkId: 'fw-1', expiryDate: '2026-12-31' },
    ],
  };
}

describe('backup.createEmptyAppData', () => {
  it('返回结构完整的空数据（三空数组 + settings）', () => {
    const data = createEmptyAppData();
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.frameworkContracts).toEqual([]);
    expect(data.businessContracts).toEqual([]);
    expect(data.renewalTasks).toEqual([]);
    expect(data.settings).toBeDefined();
    expect(data.settings.signingEntity).toBeTruthy();
  });

  it('每次调用都是新对象，互不共享引用', () => {
    const a = createEmptyAppData();
    const b = createEmptyAppData();
    expect(a).not.toBe(b);
    expect(a.frameworkContracts).not.toBe(b.frameworkContracts);
  });
});

describe('backup.serializeAppData', () => {
  it('输出为合法 JSON 字符串', () => {
    const data = makeAppData({
      frameworkContracts: [makeFramework()],
      businessContracts: [makeBusiness()],
      renewalTasks: [makeTask()],
    });
    const text = serializeAppData(data);
    expect(() => JSON.parse(text)).not.toThrow();
  });

  it('序列化结果携带 schemaVersion 与 exportedAt 时间戳', () => {
    const text = serializeAppData(makeAppData());
    const parsed = JSON.parse(text);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.exportedAt).toEqual(expect.any(String));
  });

  it('不修改入参对象', () => {
    const data = makeAppData({ frameworkContracts: [makeFramework()] });
    const snapshot = JSON.parse(JSON.stringify(data));
    serializeAppData(data);
    expect(data).toEqual(snapshot);
  });

  it('serializeAppData ↔ parseAppData 可往返（结构不丢）', () => {
    const data = makeAppData({
      frameworkContracts: [makeFramework({ id: 'fw-x', contractNo: 'FW-2026-009' })],
      businessContracts: [makeBusiness({ id: 'bz-x', contractNo: 'BZ-2026-0099' })],
      renewalTasks: [makeTask({ id: 't-x', key: 'fw-x::2026-12-31' })],
    });
    const text = serializeAppData(data);
    const result = parseAppData(text);
    expect(result.ok).toBe(true);
    expect(result.data).not.toBeNull();
    expect(result.data!.frameworkContracts).toHaveLength(1);
    expect(result.data!.businessContracts).toHaveLength(1);
    expect(result.data!.renewalTasks).toHaveLength(1);
    expect(result.data!.frameworkContracts[0].contractNo).toBe('FW-2026-009');
  });
});

describe('backup.migrateAppData 容错补齐（绝不抛异常）', () => {
  it('null / undefined 等非对象输入不抛异常，返回结构完整数据', () => {
    expect(() => migrateAppData(null)).not.toThrow();
    expect(() => migrateAppData(undefined)).not.toThrow();
    expect(() => migrateAppData(42)).not.toThrow();
    expect(() => migrateAppData('garbage')).not.toThrow();
    const data = migrateAppData(null);
    expect(data.frameworkContracts).toEqual([]);
    expect(data.businessContracts).toEqual([]);
    expect(data.renewalTasks).toEqual([]);
    expect(data.settings).toBeDefined();
  });

  it('缺字段按默认值补齐（框架/业务/待办缺 → 空数组，settings 缺 → 默认）', () => {
    const data = migrateAppData({});
    expect(data.frameworkContracts).toEqual([]);
    expect(data.businessContracts).toEqual([]);
    expect(data.renewalTasks).toEqual([]);
    expect(data.settings.signingEntity).toBeTruthy();
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('单个框架合同缺字段按默认值补齐', () => {
    const data = migrateAppData({
      frameworkContracts: [{ id: 'fw-1', contractNo: 'FW-2026-001' }],
    });
    const fw = data.frameworkContracts[0];
    expect(fw.termMonths).toBeGreaterThan(0);
    expect(fw.status).toBe('生效中');
    expect(fw.expiryDateOverridden).toBe(false);
    expect(fw.renewalHistory).toEqual([]);
    expect(fw.logs).toEqual([]);
  });

  it('单个业务合同缺字段按默认值补齐', () => {
    const data = migrateAppData({
      businessContracts: [{ id: 'bz-1', contractNo: 'BZ-2026-0001' }],
    });
    const bz = data.businessContracts[0];
    expect(bz.commissionOverridden).toBe(false);
    expect(bz.sumInsured).toBe(0);
    expect(bz.premium).toBe(0);
    expect(bz.commissionAmount).toBe(0);
    expect(bz.status).toBe('生效中');
  });

  it('字符串型数字被安全转换为数字（termMonths / premium）', () => {
    const data = migrateAppData({
      frameworkContracts: [{ id: 'fw-1', contractNo: 'FW-2026-001', termMonths: '12' }],
      businessContracts: [{ id: 'bz-1', contractNo: 'BZ-2026-0001', premium: '10000' }],
    });
    expect(data.frameworkContracts[0].termMonths).toBe(12);
    expect(data.businessContracts[0].premium).toBe(10000);
  });

  it('缺 id 时按下标兜底生成 fw-/bz-/task- 前缀 id', () => {
    const data = migrateAppData({
      frameworkContracts: [{ contractNo: 'FW-2026-001' }],
      businessContracts: [{ contractNo: 'BZ-2026-0001' }],
      renewalTasks: [{ frameworkId: 'fw-0', expiryDate: '2026-12-31' }],
    });
    expect(data.frameworkContracts[0].id).toBe('fw-0');
    expect(data.businessContracts[0].id).toBe('bz-0');
    expect(data.renewalTasks[0].id).toBe('task-0');
  });

  it('续签待办缺 key 时用 (frameworkId,expiryDate) 重建幂等键', () => {
    const data = migrateAppData({
      renewalTasks: [{ frameworkId: 'fw-9', expiryDate: '2026-09-01' }],
    });
    expect(data.renewalTasks[0].key).toBe('fw-9::2026-09-01');
  });

  it('settings 缺字段用 DEFAULTS 兜底', () => {
    const data = migrateAppData({ settings: {} });
    expect(data.settings.signingEntity).toBeTruthy();
    expect(data.settings.defaultOperator).toBeTruthy();
    expect(data.settings.defaultRemindDays).toBeGreaterThan(0);
  });
});

describe('backup.parseAppData 严格校验', () => {
  it('非 JSON 文本 → ok:false 且 errors 含提示', () => {
    const result = parseAppData('{这不是合法JSON');
    expect(result.ok).toBe(false);
    expect(result.data).toBeNull();
    expect(result.errors.some((e) => e.includes('JSON'))).toBe(true);
  });

  it('根节点不是对象（如纯数组）→ ok:false', () => {
    const result = parseAppData('[{"a":1}]');
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('根节点'))).toBe(true);
  });

  it('根节点是数字/字符串 → ok:false', () => {
    expect(parseAppData('123').ok).toBe(false);
    expect(parseAppData('"hello"').ok).toBe(false);
  });

  it('缺少 frameworkContracts 字段 → ok:false 并报告', () => {
    const result = parseAppData(
      JSON.stringify({ businessContracts: [], renewalTasks: [] }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('frameworkContracts'))).toBe(true);
  });

  it('缺少 businessContracts 字段 → ok:false', () => {
    const result = parseAppData(
      JSON.stringify({ frameworkContracts: [], renewalTasks: [] }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('businessContracts'))).toBe(true);
  });

  it('缺少 renewalTasks 字段 → ok:false', () => {
    const result = parseAppData(
      JSON.stringify({ frameworkContracts: [], businessContracts: [] }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('renewalTasks'))).toBe(true);
  });

  it('框架合同缺少 id → ok:false 且定位到第几条', () => {
    const result = parseAppData(
      JSON.stringify({
        frameworkContracts: [{ contractNo: 'FW-2026-001' }],
        businessContracts: [],
        renewalTasks: [],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('第 1 条') && e.includes('id'))).toBe(true);
  });

  it('框架合同缺少合同编号 → ok:false', () => {
    const result = parseAppData(
      JSON.stringify({
        frameworkContracts: [{ id: 'fw-1' }],
        businessContracts: [],
        renewalTasks: [],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('合同编号'))).toBe(true);
  });

  it('框架合同编号重复 → ok:false 并提示重复编号', () => {
    const payload = validImportPayload();
    payload.frameworkContracts = [
      { id: 'fw-1', contractNo: 'FW-2026-001' },
      { id: 'fw-2', contractNo: 'FW-2026-001' },
    ];
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('重复') && e.includes('FW-2026-001'))).toBe(true);
  });

  it('业务合同缺少 id / 编号 → ok:false', () => {
    const payload = validImportPayload();
    payload.businessContracts = [{ contractNo: 'BZ-2026-0001' }];
    const r1 = parseAppData(JSON.stringify({ ...payload, businessContracts: [{ id: 'bz-1' }] }));
    const r2 = parseAppData(JSON.stringify(payload));
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
  });

  it('业务合同编号重复 → ok:false', () => {
    const payload = validImportPayload();
    payload.businessContracts = [
      { id: 'bz-1', contractNo: 'BZ-2026-0001' },
      { id: 'bz-2', contractNo: 'BZ-2026-0001' },
    ];
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('重复'))).toBe(true);
  });

  it('合法完整数据 → ok:true，errors 为空，stats 计数正确', () => {
    const payload = validImportPayload();
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.data).not.toBeNull();
    // v2：stats 增加 attachments 计数（v1 备份无该字段 → 0）
    expect(result.stats).toEqual({ frameworks: 1, businesses: 1, renewalTasks: 1, attachments: 0 });
  });

  it('合法数据经 migrateAppData 补齐后结构完整（status/expiryDateOverridden 有默认）', () => {
    const result = parseAppData(JSON.stringify(validImportPayload()));
    expect(result.ok).toBe(true);
    expect(result.data!.frameworkContracts[0].status).toBe('生效中');
    expect(result.data!.businessContracts[0].commissionOverridden).toBe(false);
    expect(result.data!.renewalTasks[0].status).toBe('open');
  });

  it('编号重复与缺字段同时出现时收集多条错误（上限 20）', () => {
    const payload = validImportPayload();
    payload.frameworkContracts = [
      { id: 'fw-1', contractNo: 'FW-2026-001' },
      { id: 'fw-2', contractNo: 'FW-2026-001' },
      { id: 'fw-3', contractNo: 'FW-2026-001' },
    ];
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
    expect(result.errors.length).toBeLessThanOrEqual(20);
  });
});

describe('backup.mergeImported 导入落库策略', () => {
  const current = makeAppData({
    frameworkContracts: [makeFramework({ id: 'c-fw', contractNo: 'FW-2026-001', insurerName: '旧' })],
    businessContracts: [makeBusiness({ id: 'c-bz', contractNo: 'BZ-2026-0001', clientName: '旧客户' })],
    renewalTasks: [makeTask({ id: 'c-t', key: 'k-c', frameworkId: 'c-fw', expiryDate: '2025-12-31' })],
    settings: { signingEntity: '旧主体', defaultRemindDays: 30, defaultOperator: '旧管理员' },
  });

  const imported = makeAppData({
    frameworkContracts: [
      makeFramework({ id: 'i-fw', contractNo: 'FW-2026-002', insurerName: '新' }),
      // 与 current 同编号 → replace 模式下整体替换、merge 模式下被导入覆盖
      makeFramework({ id: 'i-fw-dup', contractNo: 'FW-2026-001', insurerName: '新覆盖' }),
    ],
    businessContracts: [makeBusiness({ id: 'i-bz', contractNo: 'BZ-2026-0002', clientName: '新客户' })],
    renewalTasks: [makeTask({ id: 'i-t', key: 'k-i', frameworkId: 'i-fw', expiryDate: '2026-12-31' })],
    settings: { signingEntity: '新主体', defaultRemindDays: 90, defaultOperator: '新管理员' },
  });

  it('replace：框架/业务/待办/settings 全部用导入数据', () => {
    const merged = mergeImported(current, imported, 'replace');
    expect(merged.frameworkContracts).toHaveLength(2);
    expect(merged.businessContracts).toHaveLength(1);
    expect(merged.renewalTasks).toHaveLength(1);
    expect(merged.settings.signingEntity).toBe('新主体');
    expect(merged.settings.defaultRemindDays).toBe(90);
  });

  it('replace：不修改 current 原对象（不可变）', () => {
    const snapshot = JSON.parse(JSON.stringify(current));
    mergeImported(current, imported, 'replace');
    expect(current).toEqual(snapshot);
  });

  it('merge：框架合同按 contractNo 去重，导入覆盖 current', () => {
    const merged = mergeImported(current, imported, 'merge');
    // FW-2026-001 冲突 → 用导入的「新覆盖」；FW-2026-002 新增
    expect(merged.frameworkContracts).toHaveLength(2);
    const fw001 = merged.frameworkContracts.find((f) => f.contractNo === 'FW-2026-001');
    expect(fw001?.insurerName).toBe('新覆盖');
  });

  it('merge：业务合同按 contractNo 去重', () => {
    const merged = mergeImported(current, imported, 'merge');
    expect(merged.businessContracts).toHaveLength(2);
  });

  it('merge：续签待办按 key 去重', () => {
    const merged = mergeImported(current, imported, 'merge');
    expect(merged.renewalTasks).toHaveLength(2);
    expect(merged.renewalTasks.map((t) => t.key)).toEqual(
      expect.arrayContaining(['k-c', 'k-i']),
    );
  });

  it('merge：settings 保留 current，不被导入覆盖', () => {
    const merged = mergeImported(current, imported, 'merge');
    expect(merged.settings.signingEntity).toBe('旧主体');
    expect(merged.settings.defaultRemindDays).toBe(30);
  });

  it('merge：current 与 imported 无交集时合并为并集', () => {
    const onlyImported = makeAppData({
      frameworkContracts: [makeFramework({ id: 'x', contractNo: 'FW-2026-900' })],
    });
    const empty = makeAppData();
    const merged = mergeImported(empty, onlyImported, 'merge');
    expect(merged.frameworkContracts).toHaveLength(1);
    expect(merged.frameworkContracts[0].contractNo).toBe('FW-2026-900');
  });

  it('两种模式都返回全新的顶层对象（引用不等于 current）', () => {
    expect(mergeImported(current, imported, 'replace')).not.toBe(current);
    expect(mergeImported(current, imported, 'merge')).not.toBe(current);
  });
});

describe('backup.migrateAppData 附件字段兼容（v1 → v2）', () => {
  it('无 attachments 字段的旧 v1 数据补齐为 [] 且不报错', () => {
    const data = migrateAppData({
      frameworkContracts: [{ id: 'fw-1', contractNo: 'FW-2026-001' }],
      businessContracts: [],
      renewalTasks: [],
    });
    expect(Array.isArray(data.attachments)).toBe(true);
    expect(data.attachments).toEqual([]);
  });

  it('缺字段的旧 v1 数据（连三个数组都缺）也能迁移出空 attachments', () => {
    const data = migrateAppData({});
    expect(data.attachments).toEqual([]);
  });

  it('旧字段名 fileSize 兼容映射到 size', () => {
    const data = migrateAppData({
      attachments: [
        { id: 'att-1', fileName: 'a.pdf', fileSize: 2048, ownerKind: 'framework', ownerId: 'fw-1' },
      ],
    });
    expect(data.attachments).toHaveLength(1);
    expect(data.attachments[0].size).toBe(2048);
  });

  it('旧字段名 remark 兼容映射到 note', () => {
    const data = migrateAppData({
      attachments: [
        {
          id: 'att-2',
          fileName: 'b.pdf',
          size: 10,
          remark: '旧备注',
          ownerKind: 'framework',
          ownerId: 'fw-1',
        },
      ],
    });
    expect(data.attachments[0].note).toBe('旧备注');
    // 新字段优先于旧字段
    expect(
      migrateAppData({
        attachments: [
          {
            id: 'att-2b',
            fileName: 'b.pdf',
            size: 10,
            note: '新备注',
            remark: '旧备注',
            ownerId: 'fw-1',
          },
        ],
      }).attachments[0].note,
    ).toBe('新备注');
  });

  it('缺 fileId 时按 id 补齐为 att_${id}（A9.14）', () => {
    const data = migrateAppData({
      attachments: [
        { id: 'att-3', fileName: 'c.pdf', size: 10, ownerKind: 'framework', ownerId: 'fw-1' },
      ],
    });
    expect(data.attachments[0].fileId).toBe('att_att-3');
  });

  it('ownerKind 缺省兜底为 framework', () => {
    const data = migrateAppData({
      attachments: [{ id: 'att-4', fileName: 'd.pdf', size: 10, ownerId: 'fw-1' }],
    });
    expect(data.attachments[0].ownerKind).toBe('framework');
  });

  it('category 按扩展名派生', () => {
    const data = migrateAppData({
      attachments: [
        { id: 'att-img', fileName: 'pic.png', size: 10, ownerId: 'fw-1' },
        { id: 'att-doc', fileName: 'doc.docx', size: 10, ownerId: 'fw-1' },
      ],
    });
    const byId = Object.fromEntries(data.attachments.map((a) => [a.id, a]));
    expect(byId['att-img'].category).toBe('image');
    expect(byId['att-doc'].category).toBe('word');
  });

  it('脏条目（缺 ownerId / fileName / fileId）被静默丢弃，不阻断整份导入', () => {
    const data = migrateAppData({
      attachments: [
        { id: 'att-ok', fileName: 'e.pdf', size: 10, ownerId: 'fw-1' },
        { ownerId: 'fw-1' }, // 缺 fileName / fileId
        { fileName: 'f.pdf' }, // 缺 ownerId / fileId
      ],
    });
    expect(data.attachments.map((a) => a.id)).toEqual(['att-ok']);
  });

  it('附件条目即使部分残缺，整份 migrateAppData 也不抛异常', () => {
    expect(() =>
      migrateAppData({
        attachments: [{ id: 'x', fileName: 'g.pdf', size: 'NaN', ownerId: 'fw-1' }],
      }),
    ).not.toThrow();
  });
});

describe('backup.parseAppData 附件统计与容错', () => {
  it('导入含合法 attachments 时 stats.attachments 计数正确', () => {
    const payload = {
      frameworkContracts: [{ id: 'fw-1', contractNo: 'FW-2026-001' }],
      businessContracts: [],
      renewalTasks: [],
      attachments: [
        { id: 'att-1', fileName: 'a.pdf', size: 10, ownerId: 'fw-1' },
        { id: 'att-2', fileName: 'b.pdf', size: 10, ownerId: 'fw-1' },
      ],
    };
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    expect(result.stats.attachments).toBe(2);
    // 合法条目全部保留（脏条目不阻断）
    expect(result.data!.attachments).toHaveLength(2);
  });

  it('附件不列入必需字段，v1 备份（无 attachments）导入不报错', () => {
    const payload = {
      frameworkContracts: [{ id: 'fw-1', contractNo: 'FW-2026-001' }],
      businessContracts: [],
      renewalTasks: [],
    };
    const result = parseAppData(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.stats.attachments).toBe(0);
    expect(result.data!.attachments).toEqual([]);
  });
});

describe('backup.mergeImported 附件合并（按 fileId 去重）', () => {
  const current = makeAppData({
    attachments: [
      makeAttachment({ id: 'a-local', ownerId: 'fw-1', note: '本地' }),
      makeAttachment({ id: 'a-shared', ownerId: 'fw-2', note: '本地共享' }),
    ],
  });
  const imported = makeAppData({
    attachments: [
      makeAttachment({ id: 'a-remote', ownerId: 'fw-3', note: '导入' }),
      // 与 current 同 id → 同 fileId → merge 时导入覆盖本地
      makeAttachment({ id: 'a-shared', ownerId: 'fw-2', note: '导入覆盖' }),
    ],
  });

  it('merge：按 fileId 去重，冲突保留导入方', () => {
    const merged = mergeImported(current, imported, 'merge');
    const byFileId = new Map(merged.attachments.map((a) => [a.fileId, a]));
    expect(merged.attachments).toHaveLength(3);
    expect(byFileId.get('att_a-shared')?.note).toBe('导入覆盖');
    expect(byFileId.get('att_a-local')?.note).toBe('本地');
    expect(byFileId.get('att_a-remote')?.note).toBe('导入');
  });

  it('merge：不修改 current.attachments 原数组（不可变）', () => {
    const snapshot = JSON.parse(JSON.stringify(current));
    mergeImported(current, imported, 'merge');
    expect(current).toEqual(snapshot);
  });

  it('replace：附件整体用导入数据，不保留本地', () => {
    const merged = mergeImported(current, imported, 'replace');
    expect(merged.attachments).toHaveLength(2);
    expect(merged.attachments.map((a) => a.id).sort()).toEqual(['a-remote', 'a-shared']);
  });

  it('merge：current 与 imported 无交集时合并为并集', () => {
    const empty = makeAppData();
    const merged = mergeImported(empty, imported, 'merge');
    expect(merged.attachments).toHaveLength(2);
  });
});
