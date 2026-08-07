/**
 * 合同详情弹窗（框架 / 业务通用）。
 * 展示字段 + 续签历史（框架）+ 操作日志时间线。布尔值统一显示「是/否」。
 */
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { FieldRow, StatusChip } from '@/components/ui';
import { AttachmentSection } from '@/components/AttachmentSection';
import { formatDateCN, formatDateTimeCN, formatMoney } from '@/utils/format';
import type { BusinessContract, ContractKind, FrameworkContract } from '@/types/contract';

export interface ContractDetailDialogProps {
  open: boolean;
  contract: FrameworkContract | BusinessContract;
  kind: ContractKind;
  onClose: () => void;
}

function renderBool(v: boolean): string {
  return v ? '是' : '否';
}

/** 合同详情弹窗 */
export function ContractDetailDialog({
  open,
  contract,
  kind,
  onClose,
}: ContractDetailDialogProps): JSX.Element {
  const isFramework = kind === 'framework';
  const fw = contract as FrameworkContract;
  const biz = contract as BusinessContract;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        {isFramework ? '框架合同详情' : '业务合同详情'} · {contract.contractNo}
      </DialogTitle>
      <DialogContent>
        <Box sx={{ mt: 0.5 }}>
          <StatusChip status={contract.status} />
          {isFramework ? (
            <Box sx={{ mt: 1 }}>
              <FieldRow label="保险公司名称" value={fw.insurerName} />
              <FieldRow label="签约主体" value={fw.signingEntity} />
              <FieldRow label="合同类型" value={fw.contractType} />
              <FieldRow label="签订日期" value={formatDateCN(fw.signDate)} />
              <FieldRow label="生效日期" value={formatDateCN(fw.effectiveDate)} />
              <FieldRow label="期限(月)" value={fw.termMonths} />
              <FieldRow label="到期日" value={formatDateCN(fw.expiryDate)} />
              <FieldRow label="手工覆盖到期日" value={renderBool(fw.expiryDateOverridden)} />
              <FieldRow label="续签方式" value={fw.renewalMode} />
              <FieldRow label="提前提醒天数" value={fw.remindDays} />
              <FieldRow label="业务范围" value={fw.businessScope.join('、') || '—'} />
              <FieldRow label="对接人" value={fw.contactPerson} />
              <FieldRow label="联系方式" value={fw.contactPhone} />
              <FieldRow label="备注" value={fw.remark} full />
              {fw.renewalHistory.length > 0 ? (
                <Box sx={{ mt: 2 }}>
                  <Typography variant="subtitle2" gutterBottom>
                    续签历史
                  </Typography>
                  {fw.renewalHistory.map((r, i) => (
                    <FieldRow
                      key={r.id}
                      label={`第 ${i + 1} 次`}
                      value={
                        `${formatDateCN(r.renewalDate)} 续签：` +
                        `${formatDateCN(r.previousExpiryDate)} → ${formatDateCN(r.newExpiryDate)}` +
                        ` · ${r.operator}${r.note === '' ? '' : `（${r.note}）`}`
                      }
                      full
                    />
                  ))}
                </Box>
              ) : null}
            </Box>
          ) : (
            <Box sx={{ mt: 1 }}>
              <FieldRow label="客户名称" value={biz.clientName} />
              <FieldRow label="项目名称" value={biz.projectName} />
              <FieldRow label="关联框架合同" value={biz.frameworkContractNo} />
              <FieldRow label="承保保险公司" value={biz.insurer} />
              <FieldRow label="险种" value={biz.insuranceType} />
              <FieldRow label="保额" value={formatMoney(biz.sumInsured)} />
              <FieldRow label="保费" value={formatMoney(biz.premium)} />
              <FieldRow label="佣金比例(%)" value={biz.commissionRate} />
              <FieldRow label="佣金金额" value={formatMoney(biz.commissionAmount)} />
              <FieldRow label="手工覆盖佣金" value={renderBool(biz.commissionOverridden)} />
              <FieldRow label="保单号" value={biz.policyNo} />
              <FieldRow label="保险起期" value={formatDateCN(biz.insuranceStart)} />
              <FieldRow label="保险止期" value={formatDateCN(biz.insuranceEnd)} />
              <FieldRow label="签订日期" value={formatDateCN(biz.signDate)} />
              <FieldRow label="履约状态" value={biz.performanceStatus} />
              <FieldRow label="回款状态" value={biz.paymentStatus} />
              <FieldRow label="提前提醒天数" value={biz.remindDays} />
              <FieldRow label="经办人" value={biz.handler} />
              <FieldRow label="备注" value={biz.remark} full />
            </Box>
          )}

          <AttachmentSection ownerKind={kind} ownerId={contract.id} />

          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" gutterBottom>
              操作日志
            </Typography>
            {contract.logs.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                暂无日志
              </Typography>
            ) : (
              contract.logs.map((log) => (
                <Box
                  key={log.id}
                  sx={{ py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}
                >
                  <Typography variant="body2">
                    <strong>{log.action}</strong> · {log.operator} · {formatDateTimeCN(log.timestamp)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {log.detail}
                  </Typography>
                </Box>
              ))
            )}
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>关闭</Button>
      </DialogActions>
    </Dialog>
  );
}
