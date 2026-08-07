/**
 * 浏览器文件下载/读取工具。
 * 注意：本文件属于「工具层」而非领域层，允许接触 DOM API。
 */

/**
 * 触发浏览器下载一个文本文件。
 * @param filename 下载文件名（含扩展名）
 * @param content 文本内容
 * @param mime MIME 类型
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
): void {
  downloadBlob(filename, new Blob([content], { type: mime }));
}

/**
 * 触发浏览器下载一个 Blob（原始二进制无损，文件名沿用上传原名）。
 * 对象 URL 1 秒后释放，避免部分浏览器下载未开始就失效。
 */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 在新标签打开 Blob（PDF 预览），交浏览器内置阅读器渲染。
 * 对象 URL 60 秒后自动释放（新标签需要时间加载，不能立即 revoke）。
 * @returns 创建的对象 URL（调用方可存入 pendingUrls 以便卸载时兜底 revoke）；被弹窗拦截时返回空串
 */
export function openBlobInNewTab(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener');
  if (win === null) {
    // 被浏览器弹窗拦截，立即回收
    URL.revokeObjectURL(url);
    return '';
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return url;
}

/**
 * Blob → Base64（**不含** `data:` 前缀）。备份携带文件本体用。
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        resolve('');
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('附件本体读取失败，请重试'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Base64 → Blob（导入还原用）。数据损坏时抛出中文错误，由调用方逐条捕获。
 */
export function base64ToBlob(base64: string, mimeType: string): Blob {
  let binary: string;
  try {
    binary = window.atob(base64);
  } catch {
    throw new Error('附件本体数据损坏，无法还原');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType === '' ? 'application/octet-stream' : mimeType });
}

/**
 * 下载 CSV 文件。**在此处补 UTF-8 BOM**，保证 Excel 打开中文不乱码。
 * `toCsv` 保持纯净不含 BOM，方便单测。
 */
export function downloadCsv(filename: string, csv: string): void {
  downloadTextFile(filename, `\ufeff${csv}`, 'text/csv;charset=utf-8');
}

/**
 * 下载 JSON 文件。
 */
export function downloadJson(filename: string, json: string): void {
  downloadTextFile(filename, json, 'application/json;charset=utf-8');
}

/**
 * 读取用户选择的文件为文本（UTF-8）。
 * @returns Promise，失败时 reject 一个中文错误
 */
export function readFileAsText(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      resolve(typeof result === 'string' ? result : '');
    };
    reader.onerror = () => reject(new Error('文件读取失败，请重试'));
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * 生成文件名时间戳后缀，格式 `YYYYMMDD_HHmm`。
 */
export function timestampSuffix(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `_${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}
