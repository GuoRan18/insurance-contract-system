/**
 * 续签弹窗。支持两种入口：
 * - 传入 taskId：走「完成续签待办」流程（completeTask）
 * - 仅传 framework：走「直接续签」流程（renewFrameworkById）
 * 新到期日由新生效日 + 新期限自动推算（calcExpiryDate），不手填。
 */
import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { calcExpiryDate, todayStr } from '@/domain/dateUtils';
import { useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { FrameworkContract } from '@/types/contract';

export interface RenewalDialogProps {
  open: boolean;
  framework: FrameworkContract;
  /** 传入时走「完成待办」流程，否则走「直接续签」流程 */
  taskId?: string;
  onClose: () => void;
}

/** 续签弹窗 */
export function RenewalDialog({
  open,
  framework,
  taskId,
  onClose,
}: RenewalDialogProps): JSX.Element {
  const contracts = useContracts();
  const toast = useToast();

  const [newEffectiveDate, setNewEffectiveDate] = useState('');
  const [newTermMonths, setNewTermMonths] = useState(12);
  const [operator, setOperator] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    const base = dayjs(framework.expiryDate, 'YYYY-MM-DD', true);
    const effective = base.isValid() ? base.add(1, 'day').format('YYYY-MM-DD') : todayStr();
    setNewEffectiveDate(effective);
    setNewTermMonths(12);
    setOperator('');
    setNote('');
  }, [open, framework]);

  const newExpiryDate = calcExpiryDate(newEffectiveDate, newTermMonths);

  const handleSubmit = (): void => {
    const opts = { newEffectiveDate, newTermMonths, newExpiryDate, operator, note };
    const res = taskId
      ? contracts.completeTask(taskId, opts)
      : contracts.renewFrameworkById(framework.id, opts);
    if (res.ok) {
      toast.success(res.message);
      onClose();
    } else {
      toast.error(res.error);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>续签：{framework.contractNo}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 2, mt: 0.5 }}>
          <TextField
            label="新生效日期"
            type="date"
            value={newEffectiveDate}
            fullWidth
            size="small"
            InputLabelProps={{ shrink: true }}
            onChange={(e) => setNewEffectiveDate(e.target.value)}
          />
          <TextField
            label="新期限(月)"
            type="number"
            value={newTermMonths}
            fullWidth
            size="small"
            onChange={(e) => setNewTermMonths(Number(e.target.value))}
          />
          <TextField
            label="新到期日(自动推算)"
            value={newExpiryDate}
            fullWidth
            size="small"
            InputProps={{ readOnly: true }}
          />
          <TextField
            label="经办人"
            value={operator}
            fullWidth
            size="small"
            onChange={(e) => setOperator(e.target.value)}
          />
          <TextField
            label="备注"
            value={note}
            fullWidth
            size="small"
            multiline
            minRows={2}
            onChange={(e) => setNote(e.target.value)}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button onClick={handleSubmit} variant="contained">
          确认续签
        </Button>
      </DialogActions>
    </Dialog>
  );
}
