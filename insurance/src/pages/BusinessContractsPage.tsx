/**
 * 业务合同管理页：多条件筛选 + 分页列表 + 新建/编辑/详情/终止/删除 + CSV 导出。
 * 所有写操作统一走 `useContracts()`，页面不直接触碰存储与 domain 写函数。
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
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { BusinessFormDialog } from '@/components/BusinessFormDialog';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ContractDetailDialog } from '@/components/ContractDetailDialog';
import { DaysLeftText, EmptyState, SectionCard, StatusChip } from '@/components/ui';
import { businessesToCsv } from '@/domain/csv';
import { daysUntil, todayStr } from '@/domain/dateUtils';
import { filterBusinesses } from '@/domain/query';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type {
  BusinessContract,
  BusinessFilter,
  BusinessStatus,
  InsuranceType,
  PaymentStatus,
  PerformanceStatus,
} from '@/types/contract';
import {
  BUSINESS_STATUSES,
  DEFAULTS,
  EMPTY_BUSINESS_FILTER,
  INSURANCE_TYPES,
  PAYMENT_STATUSES,
  PERFORMANCE_STATUSES,
} from '@/types/contract';
import { downloadCsv, timestampSuffix } from '@/utils/file';
import { formatDateCN, formatMoneyPlain, formatPercent } from '@/utils/format';

/** 表格列数，供空状态跨列使用 */
const COLUMN_COUNT = 10;
/** 每页条数候选 */
const PAGE_SIZE_OPTIONS = [10, 20, 50];

/** 当前打开的弹窗类型 */
type DialogKind = 'none' | 'form' | 'detail' | 'terminate' | 'delete';

/** 业务合同管理页 */
export default function BusinessContractsPage(): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();

  const [filter, setFilter] = useState<BusinessFilter>(EMPTY_BUSINESS_FILTER);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(DEFAULTS.pageSize);
  const [dialog, setDialog] = useState<DialogKind>('none');
  const [current, setCurrent] = useState<BusinessContract | null>(null);

  const today = todayStr();
  const frameworkNos = useMemo(
    () => data.frameworkContracts.map((f) => f.contractNo).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [data.frameworkContracts],
  );
  const filtered = useMemo(
    () => filterBusinesses(data.businessContracts, filter),
    [data.businessContracts, filter],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const paged = filtered.slice(safePage * rowsPerPage, safePage * rowsPerPage + rowsPerPage);

  /** 修改筛选条件时回到第一页 */
  const patchFilter = (patch: Partial<BusinessFilter>): void => {
    setFilter((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };

  const resetFilter = (): void => {
    setFilter(EMPTY_BUSINESS_FILTER);
    setPage(0);
  };

  const closeDialog = (): void => {
    setDialog('none');
    setCurrent(null);
  };

  const openDialog = (kind: DialogKind, target: BusinessContract | null): void => {
    setCurrent(target);
    setDialog(kind);
  };

  const handleExport = (): void => {
    if (filtered.length === 0) {
      toast.warning('当前筛选结果为空，无可导出内容');
      return;
    }
    downloadCsv(`业务合同_${timestampSuffix()}.csv`, businessesToCsv(filtered, today));
    toast.success(`已导出 ${filtered.length} 条业务合同`);
  };

  const handleTerminate = (reason: string): void => {
    if (current === null) return;
    const res = contracts.terminateBusiness(current.id, reason);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    closeDialog();
  };

  const handleDelete = (): void => {
    if (current === null) return;
    const res = contracts.removeBusiness(current.id);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    closeDialog();
  };

  const canCreate = data.frameworkContracts.length > 0;

  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          业务合同
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={handleExport}>
            导出 CSV
          </Button>
          <Button
            variant="contained"
            disabled={!canCreate}
            onClick={() => openDialog('form', null)}
          >
            新建业务合同
          </Button>
        </Stack>
      </Stack>

      {canCreate ? null : (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          尚无框架合同，业务合同必须挂靠一个框架合同，请先前往「框架合同」页新建。
        </Typography>
      )}

      <SectionCard
        title="筛选条件"
        action={
          <Button size="small" onClick={resetFilter}>
            重置
          </Button>
        }
      >
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' },
            gap: 2,
          }}
        >
          <TextField
            label="关键字（编号/客户/项目/保单号）"
            size="small"
            value={filter.keyword}
            onChange={(e) => patchFilter({ keyword: e.target.value })}
          />
          <TextField
            label="客户名称"
            size="small"
            value={filter.clientName}
            onChange={(e) => patchFilter({ clientName: e.target.value })}
          />
          <TextField
            label="状态"
            size="small"
            select
            value={filter.status}
            onChange={(e) => patchFilter({ status: e.target.value as BusinessStatus | '' })}
          >
            <MenuItem value="">全部</MenuItem>
            {BUSINESS_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="险种"
            size="small"
            select
            value={filter.insuranceType}
            onChange={(e) => patchFilter({ insuranceType: e.target.value as InsuranceType | '' })}
          >
            <MenuItem value="">全部</MenuItem>
            {INSURANCE_TYPES.map((t) => (
              <MenuItem key={t} value={t}>
                {t}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="履约状态"
            size="small"
            select
            value={filter.performanceStatus}
            onChange={(e) =>
              patchFilter({ performanceStatus: e.target.value as PerformanceStatus | '' })
            }
          >
            <MenuItem value="">全部</MenuItem>
            {PERFORMANCE_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="回款状态"
            size="small"
            select
            value={filter.paymentStatus}
            onChange={(e) => patchFilter({ paymentStatus: e.target.value as PaymentStatus | '' })}
          >
            <MenuItem value="">全部</MenuItem>
            {PAYMENT_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="关联框架合同"
            size="small"
            select
            value={filter.frameworkContractNo}
            onChange={(e) => patchFilter({ frameworkContractNo: e.target.value })}
          >
            <MenuItem value="">全部</MenuItem>
            {frameworkNos.map((no) => (
              <MenuItem key={no} value={no}>
                {no}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      </SectionCard>

      <SectionCard title={`合同列表（${filtered.length} 条）`}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>合同编号</TableCell>
                <TableCell>客户名称</TableCell>
                <TableCell>项目名称</TableCell>
                <TableCell>关联框架</TableCell>
                <TableCell>险种</TableCell>
                <TableCell align="right">保费</TableCell>
                <TableCell align="right">佣金</TableCell>
                <TableCell>保险止期</TableCell>
                <TableCell>状态</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {paged.length === 0 ? (
                <EmptyState text="没有符合条件的业务合同" colSpan={COLUMN_COUNT} />
              ) : (
                paged.map((row) => (
                  <TableRow key={row.id} hover>
                    <TableCell>{row.contractNo}</TableCell>
                    <TableCell>{row.clientName}</TableCell>
                    <TableCell>{row.projectName}</TableCell>
                    <TableCell>{row.frameworkContractNo}</TableCell>
                    <TableCell>{row.insuranceType}</TableCell>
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
                    <TableCell>
                      <StatusChip status={row.status} />
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                        <Button size="small" onClick={() => openDialog('detail', row)}>
                          详情
                        </Button>
                        <Button size="small" onClick={() => openDialog('form', row)}>
                          编辑
                        </Button>
                        <Button
                          size="small"
                          color="warning"
                          onClick={() => openDialog('terminate', row)}
                        >
                          终止
                        </Button>
                        <Button size="small" color="error" onClick={() => openDialog('delete', row)}>
                          删除
                        </Button>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={filtered.length}
          page={safePage}
          onPageChange={(_, next) => setPage(next)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => {
            setRowsPerPage(Number(e.target.value));
            setPage(0);
          }}
          rowsPerPageOptions={PAGE_SIZE_OPTIONS}
          labelRowsPerPage="每页条数"
        />
      </SectionCard>

      {dialog === 'form' ? (
        <BusinessFormDialog
          open
          business={current ?? undefined}
          frameworkContractNo={filter.frameworkContractNo === '' ? undefined : filter.frameworkContractNo}
          onClose={closeDialog}
        />
      ) : null}

      {dialog === 'detail' && current !== null ? (
        <ContractDetailDialog open kind="business" contract={current} onClose={closeDialog} />
      ) : null}

      {dialog === 'terminate' && current !== null ? (
        <ConfirmDialog
          open
          title={`终止业务合同 ${current.contractNo}`}
          message="终止后该合同不再参与到期预警统计，且不可撤销。"
          requireReason
          reasonLabel="终止原因"
          confirmText="确认终止"
          severity="warning"
          onConfirm={handleTerminate}
          onClose={closeDialog}
        />
      ) : null}

      {dialog === 'delete' && current !== null ? (
        <ConfirmDialog
          open
          title={`删除业务合同 ${current.contractNo}`}
          message="删除后不可恢复，请确认已备份数据。"
          confirmText="确认删除"
          severity="error"
          onConfirm={handleDelete}
          onClose={closeDialog}
        />
      ) : null}
    </Box>
  );
}
