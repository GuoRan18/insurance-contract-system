/**
 * 通用二次确认弹窗，破坏性操作统一走这里。
 * requireReason=true 时强制填写原因（终止合同、关闭待办）。
 */
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { useState } from 'react';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: string;
  requireReason?: boolean;
  reasonLabel?: string;
  confirmText?: string;
  cancelText?: string;
  severity?: 'primary' | 'error' | 'warning';
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/** 二次确认弹窗。确认回调携带 reason（未要求时为空串）。 */
export function ConfirmDialog({
  open,
  title,
  message,
  requireReason = false,
  reasonLabel = '原因',
  confirmText = '确认',
  cancelText = '取消',
  severity = 'primary',
  onConfirm,
  onClose,
}: ConfirmDialogProps): JSX.Element {
  const [reason, setReason] = useState('');

  const handleClose = (): void => {
    setReason('');
    onClose();
  };

  const handleConfirm = (): void => {
    onConfirm(reason);
    setReason('');
  };

  const canConfirm = !requireReason || reason.trim() !== '';

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {message ? <Box sx={{ mb: 2 }}>{message}</Box> : null}
        {requireReason ? (
          <TextField
            label={reasonLabel}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            fullWidth
            size="small"
            autoFocus
            multiline
            minRows={2}
          />
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>{cancelText}</Button>
        <Button onClick={handleConfirm} color={severity} variant="contained" disabled={!canConfirm}>
          {confirmText}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
