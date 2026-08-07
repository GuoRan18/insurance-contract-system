/**
 * src/storage/attachmentStorage.ts 单元测试
 * 契约来源：DESIGN-ATTACHMENT.md §3（持久化层唯一接触 IndexedDB）
 *
 * 环境约束：本仓库 vitest 默认 environment = jsdom，**jsdom 不实现 IndexedDB**。
 * 因此本文件只验证「降级路径」：
 *   1. 常量与 `AttachmentStorageError` 类型 / `code`；
 *   2. `isAttachmentStorageAvailable()` 在无 indexedDB 时返回 false；
 *   3. `putFile`（及经 open 的其它写操作）在无 indexedDB 时 reject
 *      `AttachmentStorageError`（code = UNAVAILABLE），**不引 fake-indexeddb**。
 *
 * 若日后接入真实 IndexedDB（如 fake-indexeddb），可在此文件下方追加
 * putFile → getFile → deleteFile 的往返用例；当前保持零外部依赖。
 */
import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_DB_NAME,
  ATTACHMENT_DB_VERSION,
  ATTACHMENT_STORE,
  AttachmentStorageError,
  isAttachmentStorageAvailable,
  putFile,
} from '@/storage/attachmentStorage';

/** 安全读取全局 indexedDB（未声明时为 undefined，typeof 不会抛） */
function hasIndexedDB(): boolean {
  return (
    typeof (globalThis as Record<string, unknown>).indexedDB !== 'undefined' &&
    (globalThis as Record<string, unknown>).indexedDB !== null
  );
}

describe('attachmentStorage 常量导出', () => {
  it('数据库名 / 仓库名 / 版本号 符合契约', () => {
    expect(ATTACHMENT_DB_NAME).toBe('icms:attachments');
    expect(ATTACHMENT_STORE).toBe('files');
    expect(ATTACHMENT_DB_VERSION).toBe(1);
  });
});

describe('attachmentStorage.AttachmentStorageError', () => {
  it('是 Error 子类且携带 code', () => {
    const err = new AttachmentStorageError('UNAVAILABLE', '当前浏览器不支持本地附件存储');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(AttachmentStorageError);
    expect(err.name).toBe('AttachmentStorageError');
    expect(err.code).toBe('UNAVAILABLE');
    expect(err.message).toBe('当前浏览器不支持本地附件存储');
  });

  it('code 透传不同的错误类型', () => {
    const quota = new AttachmentStorageError('QUOTA_EXCEEDED', '空间不足');
    const io = new AttachmentStorageError('IO_ERROR', '读写失败');
    expect(quota.code).toBe('QUOTA_EXCEEDED');
    expect(io.code).toBe('IO_ERROR');
  });
});

describe('attachmentStorage 降级路径（jsdom 默认无 IndexedDB）', () => {
  it('运行环境确认无 IndexedDB（本文件只测降级）', () => {
    expect(hasIndexedDB()).toBe(false);
  });

  it('isAttachmentStorageAvailable() 在无 indexedDB 时返回 false', () => {
    expect(isAttachmentStorageAvailable()).toBe(false);
  });

  it('putFile 在无 indexedDB 时 reject AttachmentStorageError(code=UNAVAILABLE)', async () => {
    await expect(putFile('att_x', new Blob(['x']))).rejects.toBeInstanceOf(AttachmentStorageError);
    try {
      await putFile('att_x', new Blob(['x']));
      throw new Error('应当 reject，但未 reject');
    } catch (e) {
      expect(e).toBeInstanceOf(AttachmentStorageError);
      expect((e as AttachmentStorageError).code).toBe('UNAVAILABLE');
      expect(typeof (e as AttachmentStorageError).message).toBe('string');
      expect((e as AttachmentStorageError).message.length).toBeGreaterThan(0);
    }
  });

  it('连续调用 putFile 每次都按降级路径 reject（dbPromise 不残留）', async () => {
    await expect(putFile('att_a', new Blob(['a']))).rejects.toBeInstanceOf(AttachmentStorageError);
    await expect(putFile('att_b', new Blob(['b']))).rejects.toBeInstanceOf(AttachmentStorageError);
  });
});
