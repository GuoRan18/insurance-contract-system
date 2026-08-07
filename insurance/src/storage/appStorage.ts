/**
 * 持久化层：localStorage 读写。
 * **本文件是全项目唯一接触 `window.localStorage` 的地方。**
 * 读写一律容错，绝不因存储异常让应用崩溃。
 */
import { createEmptyAppData, migrateAppData } from '@/domain/backup';
import type { AppData } from '@/types/contract';

/** 唯一存储键 */
export const STORAGE_KEY = 'icms:appData';

/**
 * 检测 localStorage 是否可用（隐私模式/禁用 Cookie 时可能不可用）。
 */
export function isStorageAvailable(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const probe = `${STORAGE_KEY}:probe`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取全量数据。
 * key 不存在 / JSON 解析失败 / 结构异常时一律返回 `createEmptyAppData()`，不抛异常。
 */
export function loadAppData(): AppData {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return createEmptyAppData();
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null || raw.trim() === '') return createEmptyAppData();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return createEmptyAppData();
    }
    return migrateAppData(parsed);
  } catch (error) {
    console.error('[appStorage] 读取本地数据失败，已回退为空数据：', error);
    return createEmptyAppData();
  }
}

/**
 * 写入全量数据。容量超限等异常只记录日志，不抛出。
 */
export function saveAppData(data: AppData): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    console.error('[appStorage] 写入本地数据失败（可能超出存储配额）：', error);
  }
}

/**
 * 清除本地存储的数据。
 */
export function clearAppData(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error('[appStorage] 清除本地数据失败：', error);
  }
}
