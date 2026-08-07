/**
 * src/domain/attachment.ts 单元测试
 * 契约来源：DESIGN-ATTACHMENT.md §2（领域层纯函数）、§2.2 判定顺序、§2.3 必过断言
 *
 * 重点验证：
 * 1. validateAttachmentFile 的判定顺序与「扩展名是唯一权威判据」（MIME 不参与拦截）；
 * 2. createAttachment 的字段派生与 A9.14「fileId === att_${id}」硬约定；
 * 3. attachmentsOf 的上传时间倒序（FR-ATT-004）与不可变性；
 * 4. mergeAttachments 按 fileId 去重、冲突保留导入方（FR-ATT-013）；
 * 5. 文案函数（formatFileSize / uploadLogDetail / deleteLogDetail）为唯一来源（A9.19）。
 *
 * 约束：本文件只测纯函数，零浏览器 API 依赖，node/jsdom 环境均可跑。
 */
import { describe, expect, it } from 'vitest';
import {
  attachmentCategoryOf,
  attachmentCountMap,
  attachmentsOf,
  countAttachments,
  createAttachment,
  deleteLogDetail,
  fileExtOf,
  formatFileSize,
  makeFileId,
  mergeAttachments,
  noteLogDetail,
  orphanAttachments,
  totalAttachmentSize,
  uploadLogDetail,
  validateAttachmentFile,
} from '@/domain/attachment';
import type { AttachmentFileInput, AttachmentOwnerRef } from '@/domain/attachment';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_EXTS,
  ATTACHMENT_LIMITS,
  DEFAULTS,
  SCHEMA_VERSION,
} from '@/types/contract';
import { makeAttachment, NOW } from './factories';

/* ========================= 共用夹具 ========================= */

const MB = 1024 * 1024;

/** 框架合同归属引用 */
const FW_OWNER: AttachmentOwnerRef = {
  kind: 'framework',
  id: 'fw-id-1',
  contractNo: 'FW-2026-001',
};

/** 业务合同归属引用 */
const BZ_OWNER: AttachmentOwnerRef = {
  kind: 'business',
  id: 'bz-id-1',
  contractNo: 'BZ-2026-0001',
};

/** 构造一个「浏览器文件」的纯数据桥接结构（domain 永不接收 File 对象，A9.15） */
function fileInput(overrides: Partial<AttachmentFileInput> = {}): AttachmentFileInput {
  return { name: '框架协议扫描件.pdf', size: 2 * MB, type: 'application/pdf', ...overrides };
}

/** 错误文案中的「支持类型」提示片段，与 ATTACHMENT_EXTS 同源 */
const SUPPORTED_HINT = `仅支持 PDF/图片/Word（${ATTACHMENT_EXTS.join('、')}）`;

/* ========================= v2 常量基线 ========================= */

describe('attachment v2 常量基线', () => {
  it('SCHEMA_VERSION 已升到 2（v1 → v2 新增 attachments）', () => {
    expect(SCHEMA_VERSION).toBe(2);
  });

  it('允许扩展名为 6 种：pdf/png/jpg/jpeg/doc/docx', () => {
    expect([...ATTACHMENT_EXTS]).toEqual(['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx']);
  });

  it('单文件上限为 10 MB', () => {
    expect(ATTACHMENT_LIMITS.maxSizeBytes).toBe(10 * MB);
  });

  it('accept 属性与扩展名白名单同源（A9.20）', () => {
    for (const ext of ATTACHMENT_EXTS) {
      expect(ATTACHMENT_ACCEPT).toContain(`.${ext}`);
    }
  });
});

/* ========================= fileExtOf ========================= */

describe('attachment.fileExtOf', () => {
  it('取最后一个点之后的小写扩展名', () => {
    expect(fileExtOf('a.b.PDF')).toBe('pdf');
    expect(fileExtOf('框架协议扫描件.pdf')).toBe('pdf');
    expect(fileExtOf('盖章页.JPG')).toBe('jpg');
  });

  it('无点 / 点在首位 / 点在末位 一律返回空串', () => {
    expect(fileExtOf('noext')).toBe('');
    expect(fileExtOf('扫描件')).toBe('');
    expect(fileExtOf('.pdf')).toBe('');
    expect(fileExtOf('  .pdf')).toBe('');
    expect(fileExtOf('文件名.')).toBe('');
  });

  it('两端空白先 trim 再取扩展名', () => {
    expect(fileExtOf('  补充协议.DOCX  ')).toBe('docx');
  });

  it('非字符串入参返回空串（不抛异常）', () => {
    expect(fileExtOf(undefined as unknown as string)).toBe('');
    expect(fileExtOf(null as unknown as string)).toBe('');
  });
});

/* ========================= attachmentCategoryOf ========================= */

describe('attachment.attachmentCategoryOf', () => {
  it('pdf → pdf；png/jpg/jpeg → image；doc/docx → word', () => {
    expect(attachmentCategoryOf('pdf')).toBe('pdf');
    expect(attachmentCategoryOf('png')).toBe('image');
    expect(attachmentCategoryOf('jpg')).toBe('image');
    expect(attachmentCategoryOf('jpeg')).toBe('image');
    expect(attachmentCategoryOf('doc')).toBe('word');
    expect(attachmentCategoryOf('docx')).toBe('word');
  });

  it('大小写与空白不敏感', () => {
    expect(attachmentCategoryOf(' JPEG ')).toBe('image');
    expect(attachmentCategoryOf('PDF')).toBe('pdf');
  });

  it('未知扩展名返回 null', () => {
    expect(attachmentCategoryOf('zip')).toBeNull();
    expect(attachmentCategoryOf('')).toBeNull();
    expect(attachmentCategoryOf('exe')).toBeNull();
  });
});

/* ========================= formatFileSize ========================= */

describe('attachment.formatFileSize', () => {
  it('小于 1KB 显示字节', () => {
    expect(formatFileSize(860)).toBe('860 B');
    expect(formatFileSize(1023)).toBe('1023 B');
  });

  it('1KB ~ 1MB 显示整数 KB（四舍五入）', () => {
    // 注意：实现为整数 KB，1024 字节 → '1 KB'（不是 '1.0 KB'）
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(880_640)).toBe('860 KB');
    expect(formatFileSize(1536)).toBe('2 KB');
  });

  it('1MB ~ 1GB 显示 1 位小数 MB 并去掉多余的 .0', () => {
    expect(formatFileSize(2_411_724)).toBe('2.3 MB');
    expect(formatFileSize(2 * MB)).toBe('2 MB');
    expect(formatFileSize(10 * MB)).toBe('10 MB');
    expect(formatFileSize(11 * MB)).toBe('11 MB');
  });

  it('大于等于 1GB 显示 2 位小数 GB', () => {
    expect(formatFileSize(1.25 * 1024 * MB)).toBe('1.25 GB');
  });

  it('非有限数 / 负数 / 0 一律返回 0 B（不抛异常）', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-1)).toBe('0 B');
    expect(formatFileSize(Number.NaN)).toBe('0 B');
    expect(formatFileSize(Number.POSITIVE_INFINITY)).toBe('0 B');
    expect(formatFileSize(undefined as unknown as number)).toBe('0 B');
  });
});

/* ========================= validateAttachmentFile ========================= */

describe('attachment.validateAttachmentFile 通过场景', () => {
  it('pdf 9MB 通过（返回 null）', () => {
    expect(validateAttachmentFile(fileInput({ name: '框架协议.pdf', size: 9 * MB }))).toBeNull();
  });

  it('docx 5MB 通过（MIME 为空串也不拦截）', () => {
    expect(
      validateAttachmentFile({ name: '补充协议.docx', size: 5 * MB, type: '' }),
    ).toBeNull();
  });

  it('png 通过', () => {
    expect(
      validateAttachmentFile({ name: '盖章页.png', size: 860 * 1024, type: 'image/png' }),
    ).toBeNull();
  });

  it('扩展名大小写不敏感（.JPG 通过）', () => {
    expect(
      validateAttachmentFile({ name: '盖章页.JPG', size: 860 * 1024, type: 'image/jpeg' }),
    ).toBeNull();
  });

  it('体积刚好等于 10MB 上限时通过（边界值取等）', () => {
    expect(validateAttachmentFile(fileInput({ name: '刚好卡线.pdf', size: 10 * MB }))).toBeNull();
  });

  it('MIME 与扩展名矛盾时以扩展名为准（.pdf + 乱码 MIME 仍通过）', () => {
    expect(
      validateAttachmentFile({ name: '扫描件.pdf', size: 1024, type: 'application/octet-stream' }),
    ).toBeNull();
  });
});

describe('attachment.validateAttachmentFile 拒绝场景', () => {
  it('pdf 11MB 超限并给出中文原因', () => {
    const reason = validateAttachmentFile(fileInput({ name: '框架协议.pdf', size: 11 * MB }));
    expect(reason).toBe('文件大小 11 MB 超过 10 MB 上限，请压缩后再上传');
  });

  it('exe 类型不允许（扩展名是唯一权威判据）', () => {
    const reason = validateAttachmentFile({
      name: 'setup.exe',
      size: 1024,
      type: 'application/octet-stream',
    });
    expect(reason).toBe(`不支持的文件类型：.exe，${SUPPORTED_HINT}`);
  });

  it('zip 等未知扩展名（.xyz）被拒绝', () => {
    expect(validateAttachmentFile({ name: '资料包.zip', size: 1024, type: '' }))
      .toContain('不支持的文件类型：.zip');
    expect(validateAttachmentFile({ name: '未知文件.xyz', size: 1024, type: '' }))
      .toContain('不支持的文件类型：.xyz');
  });

  it('无扩展名被拒绝', () => {
    const reason = validateAttachmentFile({ name: '扫描件', size: 1024, type: '' });
    expect(reason).toBe(`无法识别文件扩展名，${SUPPORTED_HINT}`);
  });

  it('点在首位（如「  .pdf」）视为无法识别扩展名', () => {
    expect(validateAttachmentFile({ name: '  .pdf', size: 1024, type: '' }))
      .toContain('无法识别文件扩展名');
  });

  it('文件名为空被拒绝（判定顺序最优先）', () => {
    expect(validateAttachmentFile({ name: '   ', size: 1024, type: '' }))
      .toBe('文件名为空，无法上传');
  });

  it('空文件（size <= 0 或非有限数）被拒绝', () => {
    expect(validateAttachmentFile({ name: '空文件.pdf', size: 0, type: 'application/pdf' }))
      .toBe('文件内容为空，无法上传');
    expect(validateAttachmentFile({ name: '负数.pdf', size: -10, type: '' }))
      .toBe('文件内容为空，无法上传');
    expect(validateAttachmentFile({ name: '异常.pdf', size: Number.NaN, type: '' }))
      .toBe('文件内容为空，无法上传');
  });

  it('判定顺序：类型不合规优先于体积超限报出', () => {
    // 既是非法类型又超体积 → 先报类型
    const reason = validateAttachmentFile({ name: 'huge.exe', size: 99 * MB, type: '' });
    expect(reason).toContain('不支持的文件类型');
    expect(reason).not.toContain('超过');
  });
});

describe('attachment.validateAttachmentFile 阈值可注入', () => {
  it('自定义 maxSizeBytes 生效', () => {
    expect(validateAttachmentFile({ name: 'a.pdf', size: 2048, type: '' }, { maxSizeBytes: 1024 }))
      .toContain('超过');
    expect(validateAttachmentFile({ name: 'a.pdf', size: 512, type: '' }, { maxSizeBytes: 1024 }))
      .toBeNull();
  });

  it('自定义 allowedExts 生效', () => {
    expect(validateAttachmentFile({ name: 'a.pdf', size: 1024, type: '' }, { allowedExts: ['png'] }))
      .toContain('不支持的文件类型：.pdf');
    expect(validateAttachmentFile({ name: 'a.png', size: 1024, type: '' }, { allowedExts: ['png'] }))
      .toBeNull();
  });
});

/* ========================= makeFileId / createAttachment ========================= */

describe('attachment.makeFileId', () => {
  it('恒为 att_ 前缀 + 元数据 id（A9.14 唯一生成入口）', () => {
    expect(makeFileId('abc')).toBe('att_abc');
    expect(makeFileId('')).toBe('att_');
  });
});

describe('attachment.createAttachment', () => {
  it('字段按契约正确派生（框架合同）', () => {
    const a = createAttachment(
      { name: '框架协议扫描件.pdf', size: 2_411_724, type: 'application/pdf' },
      FW_OWNER,
      '管理员',
      NOW,
    );
    expect(a.ownerKind).toBe('framework');
    expect(a.ownerId).toBe('fw-id-1');
    expect(a.ownerContractNo).toBe('FW-2026-001');
    expect(a.fileName).toBe('框架协议扫描件.pdf');
    expect(a.fileExt).toBe('pdf');
    expect(a.category).toBe('pdf');
    expect(a.mimeType).toBe('application/pdf');
    expect(a.size).toBe(2_411_724);
    expect(a.uploadedBy).toBe('管理员');
    expect(a.note).toBe('');
  });

  it('fileId 恒等于 att_${id}（不是 ownerId）', () => {
    const a = createAttachment(fileInput(), FW_OWNER, '管理员', NOW);
    expect(a.fileId).toBe(`att_${a.id}`);
    expect(a.fileId).toBe(makeFileId(a.id));
  });

  it('uploadedAt 采用注入的 now，不读系统时间', () => {
    const a = createAttachment(fileInput(), FW_OWNER, '管理员', NOW);
    expect(a.uploadedAt).toBe(NOW);
  });

  it('业务合同归属同样支持（两类共用一套工厂）', () => {
    const a = createAttachment(
      { name: '保单扫描件.jpg', size: 500 * 1024, type: 'image/jpeg' },
      BZ_OWNER,
      '李四',
      NOW,
    );
    expect(a.ownerKind).toBe('business');
    expect(a.ownerId).toBe('bz-id-1');
    expect(a.ownerContractNo).toBe('BZ-2026-0001');
    expect(a.category).toBe('image');
    expect(a.fileExt).toBe('jpg');
  });

  it('Word 文件派生 category = word', () => {
    const a = createAttachment({ name: '补充协议.docx', size: 1024, type: '' }, FW_OWNER, '管理员', NOW);
    expect(a.fileExt).toBe('docx');
    expect(a.category).toBe('word');
    expect(a.mimeType).toBe('');
  });

  it('uploadedBy 为空串时回退到默认操作人', () => {
    const a = createAttachment(fileInput(), FW_OWNER, '   ', NOW);
    expect(a.uploadedBy).toBe(DEFAULTS.defaultOperator);
  });

  it('note 截断到备注长度上限', () => {
    const long = '备'.repeat(80);
    const a = createAttachment(fileInput(), FW_OWNER, '管理员', NOW, long);
    expect(a.note).toHaveLength(ATTACHMENT_LIMITS.maxNoteLength);
  });

  it('未知扩展名兜底为 pdf 且不抛异常（防御性，正常流程调用前已校验）', () => {
    expect(() => createAttachment({ name: '怪文件.xyz', size: 10, type: '' }, FW_OWNER, '管理员', NOW))
      .not.toThrow();
    const a = createAttachment({ name: '怪文件.xyz', size: 10, type: '' }, FW_OWNER, '管理员', NOW);
    expect(a.fileExt).toBe('pdf');
    expect(a.category).toBe('pdf');
  });

  it('每次调用生成不同的 id 与 fileId', () => {
    const a = createAttachment(fileInput(), FW_OWNER, '管理员', NOW);
    const b = createAttachment(fileInput(), FW_OWNER, '管理员', NOW);
    expect(a.id).not.toBe(b.id);
    expect(a.fileId).not.toBe(b.fileId);
  });

  it('不写入 missing 字段（运行期以实时探测为准）', () => {
    const a = createAttachment(fileInput(), FW_OWNER, '管理员', NOW);
    expect(a.missing).toBeUndefined();
  });
});

/* ========================= attachmentsOf / 统计 ========================= */

describe('attachment.attachmentsOf', () => {
  const older = makeAttachment({
    id: 'a-old',
    ownerId: 'fw-id-1',
    uploadedAt: '2026-08-01T00:00:00.000Z',
  });
  const newer = makeAttachment({
    id: 'a-new',
    ownerId: 'fw-id-1',
    uploadedAt: '2026-08-05T00:00:00.000Z',
  });
  const otherOwner = makeAttachment({ id: 'a-other', ownerId: 'fw-id-2' });
  const otherKind = makeAttachment({ id: 'a-bz', ownerKind: 'business', ownerId: 'fw-id-1' });

  it('按 ownerKind + ownerId 过滤', () => {
    const list = attachmentsOf([older, newer, otherOwner, otherKind], 'framework', 'fw-id-1');
    expect(list.map((a) => a.id)).toEqual(['a-new', 'a-old']);
  });

  it('按 uploadedAt 倒序（最新在前，FR-ATT-004）', () => {
    const list = attachmentsOf([older, newer], 'framework', 'fw-id-1');
    expect(list[0]).toBe(newer);
    expect(list[1]).toBe(older);
  });

  it('uploadedAt 相同时按 id 升序保证稳定', () => {
    const x = makeAttachment({ id: 'a-2', uploadedAt: NOW });
    const y = makeAttachment({ id: 'a-1', uploadedAt: NOW });
    expect(attachmentsOf([x, y], 'framework', 'fw-id-1').map((a) => a.id)).toEqual(['a-1', 'a-2']);
  });

  it('ownerId 为空串返回空数组', () => {
    expect(attachmentsOf([older, newer], 'framework', '')).toEqual([]);
  });

  it('返回新数组且不修改入参顺序（不可变）', () => {
    const input = [older, newer];
    const result = attachmentsOf(input, 'framework', 'fw-id-1');
    expect(result).not.toBe(input);
    expect(input.map((a) => a.id)).toEqual(['a-old', 'a-new']);
  });

  it('业务合同侧同样生效', () => {
    expect(attachmentsOf([otherKind], 'business', 'fw-id-1').map((a) => a.id)).toEqual(['a-bz']);
  });
});

describe('attachment.countAttachments', () => {
  it('返回某合同的附件条数', () => {
    const list = [
      makeAttachment({ id: 'a1', ownerId: 'fw-id-1' }),
      makeAttachment({ id: 'a2', ownerId: 'fw-id-1' }),
      makeAttachment({ id: 'a3', ownerId: 'fw-id-2' }),
    ];
    expect(countAttachments(list, 'framework', 'fw-id-1')).toBe(2);
    expect(countAttachments(list, 'framework', 'fw-id-2')).toBe(1);
  });

  it('无附件时为 0（空态标题「合同附件 (0)」）', () => {
    expect(countAttachments([], 'framework', 'fw-id-1')).toBe(0);
    expect(countAttachments([makeAttachment()], 'business', 'fw-id-1')).toBe(0);
  });
});

describe('attachment.attachmentCountMap', () => {
  it('按 `${ownerKind}:${ownerId}` 批量计数', () => {
    const map = attachmentCountMap([
      makeAttachment({ id: 'a1', ownerKind: 'framework', ownerId: 'fw-1' }),
      makeAttachment({ id: 'a2', ownerKind: 'framework', ownerId: 'fw-1' }),
      makeAttachment({ id: 'a3', ownerKind: 'business', ownerId: 'bz-1' }),
    ]);
    expect(map).toEqual({ 'framework:fw-1': 2, 'business:bz-1': 1 });
  });

  it('空数组返回空对象', () => {
    expect(attachmentCountMap([])).toEqual({});
  });
});

describe('attachment.totalAttachmentSize', () => {
  it('累加全部附件体积（字节）', () => {
    const total = totalAttachmentSize([
      makeAttachment({ id: 'a1', size: 1000 }),
      makeAttachment({ id: 'a2', size: 2500 }),
    ]);
    expect(total).toBe(3500);
  });

  it('空数组返回 0', () => {
    expect(totalAttachmentSize([])).toBe(0);
  });
});

describe('attachment.orphanAttachments', () => {
  it('找出归属合同已不存在的孤儿元数据', () => {
    const list = [
      makeAttachment({ id: 'a1', ownerKind: 'framework', ownerId: 'fw-1' }),
      makeAttachment({ id: 'a2', ownerKind: 'framework', ownerId: 'fw-gone' }),
      makeAttachment({ id: 'a3', ownerKind: 'business', ownerId: 'bz-gone' }),
      makeAttachment({ id: 'a4', ownerKind: 'business', ownerId: 'bz-1' }),
    ];
    const orphans = orphanAttachments(list, ['fw-1'], ['bz-1']);
    expect(orphans.map((a) => a.id)).toEqual(['a2', 'a3']);
  });

  it('全部有归属时返回空数组', () => {
    const list = [makeAttachment({ id: 'a1', ownerKind: 'framework', ownerId: 'fw-1' })];
    expect(orphanAttachments(list, ['fw-1'], [])).toEqual([]);
  });
});

/* ========================= 日志文案 ========================= */

describe('attachment 日志文案（A9.19 唯一来源）', () => {
  it('uploadLogDetail 含文件名与格式化体积', () => {
    const a = makeAttachment({ fileName: '框架协议扫描件.pdf', size: 2_411_724 });
    expect(uploadLogDetail(a)).toBe('上传附件：框架协议扫描件.pdf（2.3 MB）');
  });

  it('deleteLogDetail 含文件名', () => {
    const a = makeAttachment({ fileName: '框架协议扫描件.pdf' });
    expect(deleteLogDetail(a)).toBe('删除附件：框架协议扫描件.pdf');
  });

  it('noteLogDetail 展示备注前后变化，空值显示 (空)', () => {
    expect(noteLogDetail('', '已盖章版')).toBe('附件备注: (空) → 已盖章版');
    expect(noteLogDetail('旧备注', '')).toBe('附件备注: 旧备注 → (空)');
  });

  it('noteLogDetail 无变化时返回空串', () => {
    expect(noteLogDetail('同样的备注', '同样的备注')).toBe('');
    expect(noteLogDetail('', '')).toBe('');
  });
});

/* ========================= mergeAttachments ========================= */

describe('attachment.mergeAttachments', () => {
  it('按 fileId 去重，冲突保留 incoming（导入方覆盖本地）', () => {
    const base = [makeAttachment({ id: 'x', note: '旧' })];
    const incoming = [makeAttachment({ id: 'x', note: '新' })];
    const merged = mergeAttachments(base, incoming);
    expect(merged).toHaveLength(1);
    expect(merged[0].note).toBe('新');
    expect(merged[0].fileId).toBe('att_x');
  });

  it('无冲突时合并为并集', () => {
    const merged = mergeAttachments(
      [makeAttachment({ id: 'a' })],
      [makeAttachment({ id: 'b' })],
    );
    expect(merged.map((a) => a.id).sort()).toEqual(['a', 'b']);
  });

  it('fileId 为空串的脏条目被丢弃', () => {
    const merged = mergeAttachments(
      [makeAttachment({ id: 'ok' })],
      [makeAttachment({ id: 'dirty', fileId: '' })],
    );
    expect(merged.map((a) => a.id)).toEqual(['ok']);
  });

  it('返回新数组，不修改任一入参', () => {
    const base = [makeAttachment({ id: 'a' })];
    const incoming = [makeAttachment({ id: 'b' })];
    const merged = mergeAttachments(base, incoming);
    expect(merged).not.toBe(base);
    expect(merged).not.toBe(incoming);
    expect(base).toHaveLength(1);
    expect(incoming).toHaveLength(1);
  });

  it('空数组与非数组入参不抛异常', () => {
    expect(mergeAttachments([], [])).toEqual([]);
    expect(() => mergeAttachments(undefined as never, undefined as never)).not.toThrow();
    expect(mergeAttachments(undefined as never, undefined as never)).toEqual([]);
  });
});
