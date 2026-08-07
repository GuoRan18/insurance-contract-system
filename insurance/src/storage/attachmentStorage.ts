/**
 * 持久化层：附件文件本体（Blob）的 IndexedDB 读写。
 * **本文件是全项目唯一接触 IndexedDB 的地方**，与 appStorage.ts 平级且互不 import。
 * 全部 API 返回 Promise。写/删失败**抛出可捕获的 AttachmentStorageError**（调用方据此决定是否写元数据）；
 * 读失败返回 undefined 并 console.warn（读失败不该阻断 UI）。
 */

/** IndexedDB 数据库名 */
export const ATTACHMENT_DB_NAME = 'icms:attachments';
/** 对象仓库名，键为 fileId（out-of-line key），值为 Blob */
export const ATTACHMENT_STORE = 'files';
/** 数据库版本 */
export const ATTACHMENT_DB_VERSION = 1;

export type AttachmentStorageErrorCode = 'UNAVAILABLE' | 'QUOTA_EXCEEDED' | 'IO_ERROR';

/** 错误码 → 中文文案（唯一来源，UI 直接透传 error.message） */
const MSG_UNAVAILABLE = '当前浏览器不支持本地附件存储（IndexedDB 不可用），无法上传附件';
const MSG_QUOTA = '本地存储空间不足，请删除部分附件或导出备份后清理';
const MSG_IO = '附件本地存储读写失败，请重试';

/** 附件存储异常。message 为**可直接 toast 的中文文案**。 */
export class AttachmentStorageError extends Error {
  readonly code: AttachmentStorageErrorCode;

  constructor(code: AttachmentStorageErrorCode, message: string) {
    super(message);
    this.name = 'AttachmentStorageError';
    this.code = code;
  }
}

/** 模块内单例缓存的数据库连接 */
let dbPromise: Promise<IDBDatabase> | null = null;

/** 任意异常 → AttachmentStorageError（区分配额超限与一般 IO 失败） */
function toStorageError(err: unknown): AttachmentStorageError {
  if (err instanceof AttachmentStorageError) return err;
  const name = (err as DOMException | null)?.name ?? '';
  if (name === 'QuotaExceededError') return new AttachmentStorageError('QUOTA_EXCEEDED', MSG_QUOTA);
  return new AttachmentStorageError('IO_ERROR', MSG_IO);
}

/** IDBRequest → Promise */
function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(toStorageError(req.error));
  });
}

/**
 * 同步探测 IndexedDB 是否可用（不打开库，供 UI 决定是否禁用上传按钮）。
 */
export function isAttachmentStorageAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

/**
 * 打开/升级数据库，模块内单例缓存。失败时 reject `AttachmentStorageError`。
 */
export function openAttachmentDb(): Promise<IDBDatabase> {
  if (dbPromise !== null) return dbPromise;
  if (!isAttachmentStorageAvailable()) {
    return Promise.reject(new AttachmentStorageError('UNAVAILABLE', MSG_UNAVAILABLE));
  }

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(ATTACHMENT_DB_NAME, ATTACHMENT_DB_VERSION);
    } catch {
      dbPromise = null;
      reject(new AttachmentStorageError('UNAVAILABLE', MSG_UNAVAILABLE));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      // Blob 无法携带内联主键，故使用 out-of-line key（显式传 fileId）
      if (!db.objectStoreNames.contains(ATTACHMENT_STORE)) {
        db.createObjectStore(ATTACHMENT_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // 其它标签页触发版本升级时主动让出连接，避免阻塞
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(new AttachmentStorageError('UNAVAILABLE', MSG_UNAVAILABLE));
    };
    request.onblocked = () => {
      console.warn('[attachmentStorage] 数据库打开被其它标签页阻塞，请关闭多余标签页');
    };
  });

  return dbPromise;
}

/**
 * 在一个事务内执行操作。
 * **写事务必须等待 tx.oncomplete 再 resolve**，否则会出现「已 resolve 但事务随后 abort」的假成功。
 */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await openAttachmentDb();
  let tx: IDBTransaction;
  try {
    tx = db.transaction(ATTACHMENT_STORE, mode);
  } catch (error) {
    throw toStorageError(error);
  }
  const store = tx.objectStore(ATTACHMENT_STORE);

  const completed = mode === 'readwrite'
    ? new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(toStorageError(tx.error));
        tx.onabort = () => reject(toStorageError(tx.error));
      })
    : Promise.resolve();

  const result = await run(store);
  await completed;
  return result;
}

/**
 * 写入/覆盖文件本体。失败抛 `AttachmentStorageError`（调用方据此中止元数据写入）。
 */
export async function putFile(fileId: string, blob: Blob): Promise<void> {
  await withStore('readwrite', async (store) => {
    await requestToPromise(store.put(blob, fileId));
  });
}

/**
 * 读取文件本体。记录不存在或读取异常一律返回 `undefined`，**不抛异常**。
 */
export async function getFile(fileId: string): Promise<Blob | undefined> {
  try {
    const value = await withStore('readonly', (store) =>
      requestToPromise<unknown>(store.get(fileId)),
    );
    return value instanceof Blob ? value : undefined;
  } catch (error) {
    console.warn('[attachmentStorage] 读取附件本体失败：', error);
    return undefined;
  }
}

/**
 * 存在性探测（只查 key，不读 Blob，零内存开销）。异常返回 false。
 */
export async function hasFile(fileId: string): Promise<boolean> {
  try {
    const key = await withStore('readonly', (store) =>
      requestToPromise<IDBValidKey | undefined>(store.getKey(fileId)),
    );
    return key !== undefined;
  } catch (error) {
    console.warn('[attachmentStorage] 附件本体探测失败：', error);
    return false;
  }
}

/**
 * 批量存在性探测，返回**存在**的 fileId 集合。
 * 探测失败时返回传入的全集（都当作存在），避免瞬时 IO 抖动把附件全部误标为「文件缺失」。
 */
export async function hasFiles(fileIds: string[]): Promise<Set<string>> {
  if (!Array.isArray(fileIds) || fileIds.length === 0) return new Set<string>();
  try {
    return await withStore('readonly', async (store) => {
      // 同步创建全部请求，避免 await 间隙导致事务自动关闭
      const pending = fileIds.map((fileId) => ({
        fileId,
        request: requestToPromise<IDBValidKey | undefined>(store.getKey(fileId)),
      }));
      const present = new Set<string>();
      for (const item of pending) {
        const key = await item.request;
        if (key !== undefined) present.add(item.fileId);
      }
      return present;
    });
  } catch (error) {
    console.warn('[attachmentStorage] 批量探测附件本体失败，本次全部按存在处理：', error);
    return new Set<string>(fileIds);
  }
}

/**
 * 删除单个文件本体。失败抛 `AttachmentStorageError`（调用方 catch 后仅 console）。
 */
export async function deleteFile(fileId: string): Promise<void> {
  await withStore('readwrite', async (store) => {
    await requestToPromise(store.delete(fileId));
  });
}

/**
 * 单事务批量删除（级联删合同用）。空数组直接完成。
 */
export async function deleteFiles(fileIds: string[]): Promise<void> {
  if (!Array.isArray(fileIds) || fileIds.length === 0) return;
  await withStore('readwrite', async (store) => {
    const pending = fileIds.map((fileId) => requestToPromise(store.delete(fileId)));
    await Promise.all(pending);
  });
}

/**
 * 列出全部 key（孤儿清理用）。异常返回空数组。
 */
export async function listFileIds(): Promise<string[]> {
  try {
    const keys = await withStore('readonly', (store) =>
      requestToPromise<IDBValidKey[]>(store.getAllKeys()),
    );
    return keys.filter((k): k is string => typeof k === 'string');
  } catch (error) {
    console.warn('[attachmentStorage] 列出附件本体 key 失败：', error);
    return [];
  }
}

/**
 * 清空整个 store（「清空全部数据」时调用）。失败抛 `AttachmentStorageError`。
 */
export async function clearAll(): Promise<void> {
  await withStore('readwrite', async (store) => {
    await requestToPromise(store.clear());
  });
}

/**
 * 用量统计（条数与字节合计）。异常返回 `{ count: 0, bytes: 0 }`。
 */
export async function estimateAttachmentUsage(): Promise<{ count: number; bytes: number }> {
  try {
    return await withStore('readonly', (store) =>
      new Promise<{ count: number; bytes: number }>((resolve, reject) => {
        let count = 0;
        let bytes = 0;
        const request = store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor === null) {
            resolve({ count, bytes });
            return;
          }
          const value: unknown = cursor.value;
          if (value instanceof Blob) {
            count += 1;
            bytes += value.size;
          }
          cursor.continue();
        };
        request.onerror = () => reject(toStorageError(request.error));
      }),
    );
  } catch (error) {
    console.warn('[attachmentStorage] 统计附件用量失败：', error);
    return { count: 0, bytes: 0 };
  }
}
