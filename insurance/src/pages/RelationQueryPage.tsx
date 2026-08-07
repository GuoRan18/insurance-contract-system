/**
 * 关联查询页：选定一份框架合同，查看其名下全部业务合同与金额汇总。
 * 关联口径为「业务合同的 frameworkContractNo === 框架合同的 contractNo」。
 */
import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { ContractDetailDialog } from '@/components/ContractDetailDialog';
import { DaysLeftText, EmptyState, FieldRow, SectionCard, StatCard, StatusChip } from '@/components/ui';
import { businessesToCsv } from '@/domain/csv';
import { daysUntil, todayStr } from '@/domain/dateUtils';
import { findBusinessesByFrameworkNo, summarizeBusinesses } from '@/domain/query';
import { useAppData } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { BusinessContract } from '@/types/contract';
import { downloadCsv, timestampSuffix } from '@/utils/file';
import { formatDateCN, formatMoney, formatMoneyPlain, formatPercent } from '@/utils/format';

/** 表格列数，供空状态跨列使用 */
const COLUMN_COUNT = 9;

/** 关联查询页 */
export default function RelationQueryPage(): JSX.Element {
  const data = useAppData();
  const toast = useToast();

  const [frameworkNo, setFrameworkNo] = useState('');
  const [detail, setDetail] = useState<BusinessContract | null>(null);

  const today = todayStr();

  const frameworkOptions = useMemo(
    () =>
      [...data.frameworkContracts].sort((a, b) => a.contractNo.localeCompare(b.contractNo, 'zh-CN')),
    [data.frameworkContracts],
  );

  const framework = useMemo(
    () => data.frameworkContracts.find((f) => f.contractNo === frameworkNo) ?? null,
    [data.frameworkContracts, frameworkNo],
  );

  const related = useMemo(
    () => findBusinessesByFrameworkNo(data.businessContracts, frameworkNo),
    [data.businessContracts, frameworkNo],
  );

  const summary = useMemo(() => summarizeBusinesses(related), [related]);

  const handleExport = (): void => {
    if (related.length === 0) {
      toast.warning('当前框架合同名下没有业务合同，无可导出内容');
      return;
    }
    downloadCsv(
      `关联业务合同_${frameworkNo}_${timestampSuffix()}.csv`,
      businessesToCsv(related, today),
    );
    toast.success(`已导出 ${related.length} 条关联业务合同`);
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          关联查询
        </Typography>
        <Button variant="outlined" onClick={handleExport} disabled={related.length === 0}>
          导出关联业务 CSV
        </Button>
      </Stack>

      <SectionCard title="选择框架合同">
        <TextField
          label="框架合同"
          size="small"
          select
          fullWidth
          value={frameworkNo}
          onChange={(e) => setFrameworkNo(e.target.value)}
          helperText="选择后展示该框架合同名下的全部业务合同与金额汇总"
        >
          <MenuItem value="">请选择</MenuItem>
          {frameworkOptions.map((f) => (
            <MenuItem key={f.id} value={f.contractNo}>
              {f.contractNo} · {f.insurerName}
            </MenuItem>
          ))}
        </TextField>
      </SectionCard>

      {framework === null ? (
        <Typography variant="body2" color="text.secondary">
          请先在上方选择一份框架合同。
        </Typography>
      ) : (
        <>
          <SectionCard title="框架合同概览">
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                columnGap: 3,
              }}
            >
              <FieldRow label="合同编号" value={framework.contractNo} />
              <FieldRow label="保险公司" value={framework.insurerName} />
              <FieldRow label="签约主体" value={framework.signingEntity} />
              <FieldRow label="合同类型" value={framework.contractType} />
              <FieldRow label="生效日期" value={formatDateCN(framework.effectiveDate)} />
              <FieldRow label="到期日" value={formatDateCN(framework.expiryDate)} />
              <FieldRow
                label="剩余天数"
                value={<DaysLeftText daysLeft={daysUntil(framework.expiryDate, today)} />}
              />
              <FieldRow label="状态" value={<StatusChip status={framework.status} />} />
              <FieldRow
                label="业务范围"
                value={framework.businessScope.length === 0 ? '—' : framework.businessScope.join('、')}
              />
              <FieldRow label="续签方式" value={framework.renewalMode} />
            </Box>
          </SectionCard>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' },
              gap: 2,
              mb: 2,
            }}
          >
            <StatCard title="关联业务合同数" value={summary.count} />
            <StatCard title="保额合计" value={formatMoney(summary.sumInsuredTotal)} />
            <StatCard title="保费合计" value={formatMoney(summary.premiumTotal)} />
            <StatCard title="佣金合计" value={formatMoney(summary.commissionTotal)} />
          </Box>

          <SectionCard title={`关联业务合同（${related.length} 条）`}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>合同编号</TableCell>
                    <TableCell>客户名称</TableCell>
                    <TableCell>项目名称</TableCell>
                    <TableCell>险种</TableCell>
                    <TableCell align="right">保额</TableCell>
                    <TableCell align="right">保费</TableCell>
                    <TableCell align="right">佣金</TableCell>
                    <TableCell>保险止期</TableCell>
                    <TableCell align="right">操作</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {related.length === 0 ? (
                    <EmptyState text="该框架合同名下暂无业务合同" colSpan={COLUMN_COUNT} />
                  ) : (
                    related.map((row) => (
                      <TableRow key={row.id} hover>
                        <TableCell>{row.contractNo}</TableCell>
                        <TableCell>{row.clientName}</TableCell>
                        <TableCell>{row.projectName}</TableCell>
                        <TableCell>{row.insuranceType}</TableCell>
                        <TableCell align="right">{formatMoneyPlain(row.sumInsured)}</TableCell>
                        <TableCell align="right">{formatMoneyPlain(row.premium)}</TableCell>
                        <TableCell align="right">
                          {formatMoneyPlain(row.commissionAmount)}
                          <Typography variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                            {formatPercent(row.commissionRate)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Stack spacing={0.25}>
                            <span>{formatDateCN(row.insuranceEnd)}</span>
                            <DaysLeftText daysLeft={daysUntil(row.insuranceEnd, today)} />
                          </Stack>
                        </TableCell>
                        <TableCell align="right">
                          <Button size="small" onClick={() => setDetail(row)}>
                            详情
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </SectionCard>
        </>
      )}

      {detail === null ? null : (
        <ContractDetailDialog open kind="business" contract={detail} onClose={() => setDetail(null)} />
      )}
    </Box>
  );
}
