/**
 * 合同附件分区（框架 / 业务通用）。
 *
 * 负责单合同附件的完整 UI 闭环：上传、列表、预览、下载、删除、缺失态提示。
 * 所有业务动作来自 `useAttachments` Hook；文件本体读写（IndexedDB / object URL / Blob）
 * 只在**本组件（UI 层）**发生，domain 与 types 层零浏览器 API（铁律）。
 *
 * 一致性约定（与 useAttachments 对齐）：
 * - 上传：先写 IndexedDB 本体成功，再派发元数据；按钮在 uploading / storageReady=false 时禁用。
 * - 删除：先删元数据，再异步删本体。
 * - 预览：图片走内联弹层（手动管理 object URL 生命周期）；PDF 走新标签（openBlobInNewTab 内部 60s 回收）；
 *   下载走 downloadBlob（内部 1s 回收）。Word 不支持在线预览，按钮禁用并引导下载。
 * - 缺失态：missing 由 useAttachments 实时探测，命中则置灰预览/下载并标注「文件缺失」。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ImageIcon from '@mui/icons-material/Image';
import DescriptionIcon from '@mui/icons-material/Description';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import type { AttachmentCategory, ContractAttachment, ContractKind } from '@/types/contract';
import { ATTACHMENT_ACCEPT } from '@/types/contract';
import { formatFileSize } from '@/domain/attachment';
import { formatDateTimeCN } from '@/utils/format';
import { downloadBlob, openBlobInNewTab } from '@/utils/file';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAttachments } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';

/** 分类 → 静态类型图标（仅展示，不参与点击） */
const CATEGORY_ICON: Record<AttachmentCategory, JSX.Element> = {
  pdf: <PictureAsPdfIcon fontSize="small" color="error" />,
  image: <ImageIcon fontSize="small" color="primary" />,
  word: <DescriptionIcon fontSize="small" color="info" />,
};

/** Word 不支持在线预览时的引导文案 */
const WORD_PREVIEW_HINT = 'Word 文档暂不支持在线预览，请下载后查看';

export interface AttachmentSectionProps {
  /** 归属合同种类 */
  ownerKind: ContractKind;
  /** 归属合同内部主键 id */
  ownerId: string;
}

/** 合同附件分区组件 */
export function AttachmentSection({ ownerKind, ownerId }: AttachmentSectionProps): JSX.Element {
  const toast = useToast();
  const {
    list,
    count,
    uploading,
    storageReady,
    missingIds,
    uploadMany,
    remove,
    loadBlob,
  } = useAttachments(ownerKind, ownerId);

  /** 图片内联预览：{ objectURL, 文件名 }；关闭时由 closePreview 回收 URL */
  const [previewImg, setPreviewImg] = useState<{ url: string; fileName: string } | null>(null);
  /** 待删除附件（驱动二次确认弹窗） */
  const [deleteTarget, setDeleteTarget] = useState<ContractAttachment | null>(null);

  /** 当前图片预览的 object URL，卸载时兜底回收 */
  const previewUrlRef = useRef<string>('');

  const closePreview = useCallback((): void => {
    if (previewUrlRef.current !== '') {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreviewImg(null);
  }, []);

  // 卸载兜底：回收可能残留的图片预览 URL
  useEffect(() => closePreview, [closePreview]);

  /** 选择文件 → 批量上传（上传后重置 input，允许重复选同一文件） */
  const handleSelectFiles = useCallback(
    async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      // 立即重置，保证相同文件可再次触发 onChange
      e.target.value = '';
      if (files.length === 0) return;
      const res = await uploadMany(files);
      if (!res.ok) toast.error(res.error);
      else toast.success(res.message);
    },
    [uploadMany, toast],
  );

  /** 预览：image 内联弹层；pdf 新标签；word 兜底下载（理论不可达，按钮已禁用） */
  const handlePreview = useCallback(
    async (att: ContractAttachment): Promise<void> => {
      if (missingIds.has(att.id)) {
        toast.error('文件已缺失，无法预览');
        return;
      }
      const blob = await loadBlob(att.id);
      if (!blob) {
        toast.error('文件已缺失，无法预览');
        return;
      }
      if (att.category === 'image') {
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        setPreviewImg({ url, fileName: att.fileName });
      } else if (att.category === 'pdf') {
        const opened = openBlobInNewTab(blob);
        if (opened === '') toast.warning('预览被浏览器拦截，请允许弹出窗口后重试');
      } else {
        downloadBlob(att.fileName, blob);
      }
    },
    [loadBlob, missingIds, toast],
  );

  /** 下载：1s 后由 downloadBlob 内部回收 object URL */
  const handleDownload = useCallback(
    async (att: ContractAttachment): Promise<void> => {
      if (missingIds.has(att.id)) {
        toast.error('文件已缺失，无法下载');
        return;
      }
      const blob = await loadBlob(att.id);
      if (!blob) {
        toast.error('文件已缺失，无法下载');
        return;
      }
      downloadBlob(att.fileName, blob);
    },
    [loadBlob, missingIds, toast],
  );

  /** 确认删除：先删元数据（remove 内部已级联删本体），再提示 */
  const confirmDelete = useCallback(async (): Promise<void> => {
    if (!deleteTarget) return;
    const res = await remove(deleteTarget.id);
    setDeleteTarget(null);
    if (!res.ok) toast.error(res.error);
    else toast.success(res.message);
  }, [deleteTarget, remove, toast]);

  return (
    <Box sx={{ mt: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="subtitle2">
          合同附件{count > 0 ? `（${count}）` : ''}
        </Typography>
        <Tooltip
          title={storageReady ? '' : '当前浏览器不支持本地附件存储（IndexedDB 不可用），无法上传附件'}
        >
          <span>
            <Button
              component="label"
              variant="outlined"
              size="small"
              startIcon={<UploadFileIcon />}
              disabled={!storageReady || uploading}
            >
              {uploading ? '上传中…' : '上传附件'}
              <input
                hidden
                accept={ATTACHMENT_ACCEPT}
                type="file"
                multiple
                onChange={handleSelectFiles}
              />
            </Button>
          </span>
        </Tooltip>
      </Box>

      {count === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          暂无附件，点击「上传附件」添加 PDF / 图片 / Word 文件
        </Typography>
      ) : (
        <Stack spacing={1}>
          {list.map((att) => {
            const missing = missingIds.has(att.id);
            const previewDisabled = missing || att.category === 'word';
            return (
              <Card key={att.id} variant="outlined" sx={{ opacity: missing ? 0.6 : 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1.5 }}>
                  {CATEGORY_ICON[att.category]}
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Tooltip title={att.fileName}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                        {att.fileName}
                      </Typography>
                    </Tooltip>
                    <Typography variant="caption" color="text.secondary" noWrap display="block">
                      {formatFileSize(att.size)} · {formatDateTimeCN(att.uploadedAt)} · {att.uploadedBy}
                      {missing ? ' · 文件缺失' : ''}
                    </Typography>
                    {att.note ? (
                      <Typography variant="caption" color="text.secondary" noWrap display="block">
                        备注：{att.note}
                      </Typography>
                    ) : null}
                  </Box>

                  {missing ? (
                    <Chip size="small" label="文件缺失" color="warning" variant="outlined" />
                  ) : null}

                  <Tooltip
                    title={att.category === 'word' ? WORD_PREVIEW_HINT : '预览'}
                  >
                    <span>
                      <IconButton size="small" onClick={() => handlePreview(att)} disabled={previewDisabled}>
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="下载">
                    <span>
                      <IconButton size="small" onClick={() => handleDownload(att)} disabled={missing}>
                        <DownloadIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="删除">
                    <span>
                      <IconButton size="small" color="error" onClick={() => setDeleteTarget(att)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              </Card>
            );
          })}
        </Stack>
      )}

      {/* 图片内联预览弹层 */}
      <Dialog open={previewImg !== null} onClose={closePreview} maxWidth="md" fullWidth>
        <DialogTitle>{previewImg?.fileName ?? '预览'}</DialogTitle>
        <DialogContent>
          {previewImg ? (
            <Box
              component="img"
              src={previewImg.url}
              alt={previewImg.fileName}
              sx={{ width: '100%', height: 'auto', display: 'block', borderRadius: 1 }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 删除二次确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除附件"
        message={deleteTarget ? `确定删除附件「${deleteTarget.fileName}」吗？此操作不可恢复。` : ''}
        confirmText="删除"
        severity="error"
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </Box>
  );
}
