/**
 * ID 生成工具。
 * `id` 是内部主键（UUID），与人可读的业务编号 `contractNo` 区分。
 */

/**
 * 生成一个全局唯一 ID。
 * 优先使用浏览器/Node 原生 `crypto.randomUUID`，不可用时降级为「时间戳 + 随机串」。
 */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // 降级：时间戳 + 随机串，足够单机场景使用
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
