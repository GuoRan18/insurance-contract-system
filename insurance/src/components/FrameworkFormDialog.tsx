/**
 * 框架合同新增 / 编辑弹窗。
 * 联动规则：未勾选「手工覆盖到期日」时，改生效日或期限会自动重算到期日；手改到期日或勾选覆盖即视为手工覆盖。
 * 数据操作走 useContracts()，不直接调 domain 写函数。
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Grid from '@mui/material/Grid';
import {
  emptyFrameworkForm,
  toFrameworkForm,
  validateFramework,
} from '@/domain/contractOps';
import { calcExpiryDate, todayStr } from '@/domain/dateUtils';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import {
  CONTRACT_TYPES,
  INSURANCE_TYPES,
  RENEWAL_MODES,
  type ContractType,
  type FieldError,
  type FrameworkContract,
  type FrameworkFormValues,
  type InsuranceType,
  type RenewalMode,
} from '@/types/contract';

export interface FrameworkFormDialogProps {
  open: boolean;
  /** 传入则为编辑模式，否则为新建 */
  framework?: FrameworkContract;
  onClose: () => void;
}

/** 框架合同新增 / 编辑弹窗 */
export function FrameworkFormDialog({
  open,
  framework,
  onClose,
}: FrameworkFormDialogProps): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();
  const today = todayStr();

  const existingNos = useMemo(
    () => data.frameworkContracts.filter((f) => f.id !== framework?.id).map((f) => f.contractNo),
    [data.frameworkContracts, framework?.id],
  );

  const [values, setValues] = useState<FrameworkFormValues>(() =>
    emptyFrameworkForm(data.settings, [], today),
  );
  const [errors, setErrors] = useState<FieldError[]>([]);

  useEffect(() => {
    if (!open) return;
    const init = framework
      ? toFrameworkForm(framework)
      : emptyFrameworkForm(data.settings, existingNos, today);
    setValues(init);
    setErrors([]);
  }, [open, framework, data.settings, existingNos, today]);

  const setField = <K extends keyof FrameworkFormValues>(key: K, value: FrameworkFormValues[K]): void => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  /** 生效日 / 期限变化，未覆盖时自动重算到期日 */
  const handleEffectiveOrTerm = (key: 'effectiveDate' | 'termMonths', value: string | number): void => {
    setValues((prev) => {
      const next = { ...prev, [key]: value } as FrameworkFormValues;
      if (!next.expiryDateOverridden) {
        const recomputed = calcExpiryDate(next.effectiveDate, next.termMonths);
        if (recomputed !== '') next.expiryDate = recomputed;
      }
      return next;
    });
  };

  /** 用户手改到期日 → 视为手工覆盖 */
  const handleExpiryDate = (value: string): void => {
    setValues((prev) => ({ ...prev, expiryDate: value, expiryDateOverridden: true }));
  };

  const toggleOverridden = (checked: boolean): void => {
    setValues((prev) => {
      const next = { ...prev, expiryDateOverridden: checked };
      if (!checked) {
        const recomputed = calcExpiryDate(next.effectiveDate, next.termMonths);
        if (recomputed !== '') next.expiryDate = recomputed;
      }
      return next;
    });
  };

  const errorOf = (field: string): string | undefined =>
    errors.find((e) => e.field === field)?.message;

  const handleSubmit = (): void => {
    const result = validateFramework(values, existingNos);
    setErrors(result.errors);
    if (!result.ok) return;
    const res = framework
      ? contracts.editFramework(framework.id, values)
      : contracts.addFramework(values);
    if (res.ok) {
      toast.success(res.message);
      onClose();
    } else {
      toast.error(res.error);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{framework ? '编辑框架合同' : '新建框架合同'}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid item xs={12} sm={6}>
            <TextField
              label="合同编号"
              value={values.contractNo}
              fullWidth
              size="small"
              onChange={(e) => setField('contractNo', e.target.value)}
              error={!!errorOf('contractNo')}
              helperText={errorOf('contractNo')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="保险公司名称"
              value={values.insurerName}
              fullWidth
              size="small"
              onChange={(e) => setField('insurerName', e.target.value)}
              error={!!errorOf('insurerName')}
              helperText={errorOf('insurerName')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="签约主体"
              value={values.signingEntity}
              fullWidth
              size="small"
              onChange={(e) => setField('signingEntity', e.target.value)}
              error={!!errorOf('signingEntity')}
              helperText={errorOf('signingEntity')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>合同类型</InputLabel>
              <Select
                label="合同类型"
                value={values.contractType}
                onChange={(e) => setField('contractType', e.target.value as ContractType)}
              >
                {CONTRACT_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {t}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="签订日期"
              type="date"
              value={values.signDate}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
              onChange={(e) => setField('signDate', e.target.value)}
              error={!!errorOf('signDate')}
              helperText={errorOf('signDate')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="生效日期"
              type="date"
              value={values.effectiveDate}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
              onChange={(e) => handleEffectiveOrTerm('effectiveDate', e.target.value)}
              error={!!errorOf('effectiveDate')}
              helperText={errorOf('effectiveDate')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="合同期限(月)"
              type="number"
              value={values.termMonths}
              fullWidth
              size="small"
              onChange={(e) => handleEffectiveOrTerm('termMonths', Number(e.target.value))}
              error={!!errorOf('termMonths')}
              helperText={errorOf('termMonths')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="到期日"
              type="date"
              value={values.expiryDate}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
              onChange={(e) => handleExpiryDate(e.target.value)}
              error={!!errorOf('expiryDate')}
              helperText={errorOf('expiryDate')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControlLabel
              control={
                <Checkbox checked={values.expiryDateOverridden} onChange={(e) => toggleOverridden(e.target.checked)} />
              }
              label="手工覆盖到期日"
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>续签方式</InputLabel>
              <Select
                label="续签方式"
                value={values.renewalMode}
                onChange={(e) => setField('renewalMode', e.target.value as RenewalMode)}
              >
                {RENEWAL_MODES.map((m) => (
                  <MenuItem key={m} value={m}>
                    {m}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="提前提醒天数"
              type="number"
              value={values.remindDays}
              fullWidth
              size="small"
              onChange={(e) => setField('remindDays', Number(e.target.value))}
              error={!!errorOf('remindDays')}
              helperText={errorOf('remindDays')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>业务范围</InputLabel>
              <Select
                multiple
                label="业务范围"
                value={values.businessScope}
                onChange={(e) => setField('businessScope', e.target.value as InsuranceType[])}
              >
                {INSURANCE_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {t}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="对接人"
              value={values.contactPerson}
              fullWidth
              size="small"
              onChange={(e) => setField('contactPerson', e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="联系方式"
              value={values.contactPhone}
              fullWidth
              size="small"
              onChange={(e) => setField('contactPhone', e.target.value)}
            />
          </Grid>
          <Grid item xs={12}>
            <TextField
              label="备注"
              value={values.remark}
              fullWidth
              size="small"
              multiline
              minRows={2}
              onChange={(e) => setField('remark', e.target.value)}
            />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button onClick={handleSubmit} variant="contained">
          保存
        </Button>
      </DialogActions>
    </Dialog>
  );
}
