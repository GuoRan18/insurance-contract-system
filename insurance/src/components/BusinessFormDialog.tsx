/**
 * 业务合同新增 / 编辑弹窗。
 * 联动规则：未勾选「手工覆盖佣金」时，改保费或佣金比例会自动重算佣金金额；手改佣金或勾选覆盖即视为手工覆盖。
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
import { calcCommission, emptyBusinessForm, toBusinessForm, validateBusiness } from '@/domain/contractOps';
import { todayStr } from '@/domain/dateUtils';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import {
  INSURANCE_TYPES,
  PAYMENT_STATUSES,
  PERFORMANCE_STATUSES,
  type BusinessContract,
  type BusinessFormValues,
  type FieldError,
  type InsuranceType,
  type PaymentStatus,
  type PerformanceStatus,
} from '@/types/contract';

export interface BusinessFormDialogProps {
  open: boolean;
  /** 传入则为编辑模式，否则为新建 */
  business?: BusinessContract;
  /** 新建时预填的关联框架合同编号 */
  frameworkContractNo?: string;
  onClose: () => void;
}

/** 业务合同新增 / 编辑弹窗 */
export function BusinessFormDialog({
  open,
  business,
  frameworkContractNo = '',
  onClose,
}: BusinessFormDialogProps): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();
  const today = todayStr();

  const existingNos = useMemo(
    () => data.businessContracts.filter((b) => b.id !== business?.id).map((b) => b.contractNo),
    [data.businessContracts, business?.id],
  );

  const [values, setValues] = useState<BusinessFormValues>(() =>
    emptyBusinessForm(data.settings, [], today, frameworkContractNo),
  );
  const [errors, setErrors] = useState<FieldError[]>([]);

  useEffect(() => {
    if (!open) return;
    const init = business
      ? toBusinessForm(business)
      : emptyBusinessForm(data.settings, existingNos, today, frameworkContractNo);
    setValues(init);
    setErrors([]);
  }, [open, business, data.settings, existingNos, today, frameworkContractNo]);

  const setField = <K extends keyof BusinessFormValues>(key: K, value: BusinessFormValues[K]): void => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  /** 保费 / 佣金比例变化，未覆盖时自动重算佣金金额 */
  const handlePremiumOrRate = (key: 'premium' | 'commissionRate', value: number): void => {
    setValues((prev) => {
      const next = { ...prev, [key]: value } as BusinessFormValues;
      if (!next.commissionOverridden) {
        next.commissionAmount = calcCommission(next.premium, next.commissionRate);
      }
      return next;
    });
  };

  /** 用户手改佣金金额 → 视为手工覆盖 */
  const handleCommission = (value: number): void => {
    setValues((prev) => ({ ...prev, commissionAmount: value, commissionOverridden: true }));
  };

  const toggleCommissionOverridden = (checked: boolean): void => {
    setValues((prev) => {
      const next = { ...prev, commissionOverridden: checked };
      if (!checked) next.commissionAmount = calcCommission(next.premium, next.commissionRate);
      return next;
    });
  };

  const errorOf = (field: string): string | undefined =>
    errors.find((e) => e.field === field)?.message;

  const handleSubmit = (): void => {
    const result = validateBusiness(values, existingNos, data.frameworkContracts.map((f) => f.contractNo));
    setErrors(result.errors);
    if (!result.ok) return;
    const res = business ? contracts.editBusiness(business.id, values) : contracts.addBusiness(values);
    if (res.ok) {
      toast.success(res.message);
      onClose();
    } else {
      toast.error(res.error);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{business ? '编辑业务合同' : '新建业务合同'}</DialogTitle>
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
              label="客户名称"
              value={values.clientName}
              fullWidth
              size="small"
              onChange={(e) => setField('clientName', e.target.value)}
              error={!!errorOf('clientName')}
              helperText={errorOf('clientName')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="项目名称"
              value={values.projectName}
              fullWidth
              size="small"
              onChange={(e) => setField('projectName', e.target.value)}
              error={!!errorOf('projectName')}
              helperText={errorOf('projectName')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>关联框架合同</InputLabel>
              <Select
                label="关联框架合同"
                value={values.frameworkContractNo}
                onChange={(e) => setField('frameworkContractNo', e.target.value)}
                error={!!errorOf('frameworkContractNo')}
              >
                {data.frameworkContracts.map((f) => (
                  <MenuItem key={f.id} value={f.contractNo}>
                    {f.contractNo} · {f.insurerName}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="承保保险公司"
              value={values.insurer}
              fullWidth
              size="small"
              onChange={(e) => setField('insurer', e.target.value)}
              error={!!errorOf('insurer')}
              helperText={errorOf('insurer')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>险种</InputLabel>
              <Select
                label="险种"
                value={values.insuranceType}
                onChange={(e) => setField('insuranceType', e.target.value as InsuranceType)}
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
              label="保额"
              type="number"
              value={values.sumInsured}
              fullWidth
              size="small"
              onChange={(e) => setField('sumInsured', Number(e.target.value))}
              error={!!errorOf('sumInsured')}
              helperText={errorOf('sumInsured')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="保费"
              type="number"
              value={values.premium}
              fullWidth
              size="small"
              onChange={(e) => handlePremiumOrRate('premium', Number(e.target.value))}
              error={!!errorOf('premium')}
              helperText={errorOf('premium')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="佣金比例(%)"
              type="number"
              value={values.commissionRate}
              fullWidth
              size="small"
              onChange={(e) => handlePremiumOrRate('commissionRate', Number(e.target.value))}
              error={!!errorOf('commissionRate')}
              helperText={errorOf('commissionRate')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="佣金金额"
              type="number"
              value={values.commissionAmount}
              fullWidth
              size="small"
              onChange={(e) => handleCommission(Number(e.target.value))}
              error={!!errorOf('commissionAmount')}
              helperText={errorOf('commissionAmount')}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={values.commissionOverridden}
                  onChange={(e) => toggleCommissionOverridden(e.target.checked)}
                />
              }
              label="手工覆盖佣金"
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="保单号"
              value={values.policyNo}
              fullWidth
              size="small"
              onChange={(e) => setField('policyNo', e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="保险起期"
              type="date"
              value={values.insuranceStart}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
              onChange={(e) => setField('insuranceStart', e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField
              label="保险止期"
              type="date"
              value={values.insuranceEnd}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
              onChange={(e) => setField('insuranceEnd', e.target.value)}
              error={!!errorOf('insuranceEnd')}
              helperText={errorOf('insuranceEnd')}
            />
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
            <FormControl fullWidth size="small">
              <InputLabel>履约状态</InputLabel>
              <Select
                label="履约状态"
                value={values.performanceStatus}
                onChange={(e) => setField('performanceStatus', e.target.value as PerformanceStatus)}
              >
                {PERFORMANCE_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6}>
            <FormControl fullWidth size="small">
              <InputLabel>回款状态</InputLabel>
              <Select
                label="回款状态"
                value={values.paymentStatus}
                onChange={(e) => setField('paymentStatus', e.target.value as PaymentStatus)}
              >
                {PAYMENT_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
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
            <TextField
              label="经办人"
              value={values.handler}
              fullWidth
              size="small"
              onChange={(e) => setField('handler', e.target.value)}
              error={!!errorOf('handler')}
              helperText={errorOf('handler')}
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
