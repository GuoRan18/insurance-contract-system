/**
 * 框架合同管理页：多条件筛选 + 分页列表 + 新建/编辑/详情/续签/终止/删除 + CSV 导出。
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
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ContractDetailDialog } from '@/components/ContractDetailDialog';
import { FrameworkFormDialog } from '@/components/FrameworkFormDialog';
import { RenewalDialog } from '@/components/RenewalDialog';
import { DaysLeftText, EmptyState, SectionCard, StatusChip } from '@/components/ui';
import { frameworksToCsv } from '@/domain/csv';
import { daysUntil, todayStr } from '@/domain/dateUtils';
import { filterFrameworks, uniqueInsurers } from '@/domain/query';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { FrameworkContract, FrameworkFilter, FrameworkStatus, RenewalMode } from '@/types/contract';
import {
  DEFAULTS,
  EMPTY_FRAMEWORK_FILTER,
  FRAMEWORK_STATUSES,
  RENEWAL_MODES,
} from '@/types/contract';
import { downloadCsv, timestampSuffix } from '@/utils/file';
import { formatDateCN } from '@/utils/format';

/** 表格列数，供空状态跨列使用 */
const COLUMN_COUNT = 9;
/** 每页条数候选 */
const PAGE_SIZE_OPTIONS = [10, 20, 50];

/** 当前打开的弹窗类型 */
type DialogKind = 'none' | 'form' | 'detail' | 'renew' | 'terminate' | 'delete';

/** 框架合同管理页 */
export default function FrameworkContractsPage(): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();

  const [filter, setFilter] = useState<FrameworkFilter>(EMPTY_FRAMEWORK_FILTER);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(DEFAULTS.pageSize);
  const [dialog, setDialog] = useState<DialogKind>('none');
  const [current, setCurrent] = useState<FrameworkContract | null>(null);

  const today = todayStr();
  const insurers = useMemo(() => uniqueInsurers(data.frameworkContracts), [data.frameworkContracts]);
  const filtered = useMemo(
    () => filterFrameworks(data.frameworkContracts, filter),
    [data.frameworkContracts, filter],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const paged = filtered.slice(safePage * rowsPerPage, safePage * rowsPerPage + rowsPerPage);

  /** 修改筛选条件时回到第一页 */
  const patchFilter = (patch: Partial<FrameworkFilter>): void => {
    setFilter((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };

  const resetFilter = (): void => {
    setFilter(EMPTY_FRAMEWORK_FILTER);
    setPage(0);
  };

  const closeDialog = (): void => {
    setDialog('none');
    setCurrent(null);
  };

  const openDialog = (kind: DialogKind, target: FrameworkContract | null): void => {
    setCurrent(target);
    setDialog(kind);
  };

  const handleExport = (): void => {
    if (filtered.length === 0) {
      toast.warning('当前筛选结果为空，无可导出内容');
      return;
    }
    downloadCsv(`框架合同_${timestampSuffix()}.csv`, frameworksToCsv(filtered, today));
    toast.success(`已导出 ${filtered.length} 条框架合同`);
  };

  const handleTerminate = (reason: string): void => {
    if (current === null) return;
    const res = contracts.terminateFramework(current.id, reason);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    closeDialog();
  };

  const handleDelete = (): void => {
    if (current === null) return;
    const res = contracts.removeFramework(current.id);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    closeDialog();
  };

  const handleStartRenewal = (target: FrameworkContract): void => {
    const res = contracts.startFrameworkRenewal(target.id);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          框架合同
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={handleExport}>
            导出 CSV
          </Button>
          <Button variant="contained" onClick={() => openDialog('form', null)}>
            新建框架合同
          </Button>
        </Stack>
      </Stack>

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
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' },
            gap: 2,
          }}
        >
          <TextField
            label="关键字（编号/保险公司/对接人）"
            size="small"
            value={filter.keyword}
            onChange={(e) => patchFilter({ keyword: e.target.value })}
          />
          <TextField
            label="状态"
            size="small"
            select
            value={filter.status}
            onChange={(e) => patchFilter({ status: e.target.value as FrameworkStatus | '' })}
          >
            <MenuItem value="">全部</MenuItem>
            {FRAMEWORK_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="保险公司"
            size="small"
            select
            value={filter.insurerName}
            onChange={(e) => patchFilter({ insurerName: e.target.value })}
          >
            <MenuItem value="">全部</MenuItem>
            {insurers.map((name) => (
              <MenuItem key={name} value={name}>
                {name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="续签方式"
            size="small"
            select
            value={filter.renewalMode}
            onChange={(e) => patchFilter({ renewalMode: e.target.value as RenewalMode | '' })}
          >
            <MenuItem value="">全部</MenuItem>
            {RENEWAL_MODES.map((m) => (
              <MenuItem key={m} value={m}>
                {m}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="到期日起"
            size="small"
            type="date"
            InputLabelProps={{ shrink: true }}
            value={filter.expiryFrom}
            onChange={(e) => patchFilter({ expiryFrom: e.target.value })}
          />
          <TextField
            label="到期日止"
            size="small"
            type="date"
            InputLabelProps={{ shrink: true }}
            value={filter.expiryTo}
            onChange={(e) => patchFilter({ expiryTo: e.target.value })}
          />
        </Box>
      </SectionCard>

      <SectionCard title={`合同列表（${filtered.length} 条）`}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>合同编号</TableCell>
                <TableCell>保险公司</TableCell>
                <TableCell>合同类型</TableCell>
                <TableCell>生效日期</TableCell>
                <TableCell>到期日</TableCell>
                <TableCell>剩余天数</TableCell>
                <TableCell>状态</TableCell>
                <TableCell>续签方式</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {paged.length === 0 ? (
                <EmptyState text="没有符合条件的框架合同" colSpan={COLUMN_COUNT} />
              ) : (
                paged.map((row) => (
                  <TableRow key={row.id} hover>
                    <TableCell>{row.contractNo}</TableCell>
                    <TableCell>{row.insurerName}</TableCell>
                    <TableCell>{row.contractType}</TableCell>
                    <TableCell>{formatDateCN(row.effectiveDate)}</TableCell>
                    <TableCell>{formatDateCN(row.expiryDate)}</TableCell>
                    <TableCell>
                      <DaysLeftText daysLeft={daysUntil(row.expiryDate, today)} />
                    </TableCell>
                    <TableCell>
                      <StatusChip status={row.status} />
                    </TableCell>
                    <TableCell>{row.renewalMode}</TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                        <Button size="small" onClick={() => openDialog('detail', row)}>
                          详情
                        </Button>
                        <Button size="small" onClick={() => openDialog('form', row)}>
                          编辑
                        </Button>
                        <Button size="small" onClick={() => handleStartRenewal(row)}>
                          转续签中
                        </Button>
                        <Button size="small" onClick={() => openDialog('renew', row)}>
                          续签
                        </Button>
                        <Button size="small" color="warning" onClick={() => openDialog('terminate', row)}>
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
        <FrameworkFormDialog open framework={current ?? undefined} onClose={closeDialog} />
      ) : null}

      {dialog === 'detail' && current !== null ? (
        <ContractDetailDialog open kind="framework" contract={current} onClose={closeDialog} />
      ) : null}

      {dialog === 'renew' && current !== null ? (
        <RenewalDialog open framework={current} onClose={closeDialog} />
      ) : null}

      {dialog === 'terminate' && current !== null ? (
        <ConfirmDialog
          open
          title={`终止框架合同 ${current.contractNo}`}
          message="终止后该合同不再参与到期预警与续签待办生成，且不可撤销。"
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
          title={`删除框架合同 ${current.contractNo}`}
          message="删除后该合同及其名下续签待办将被移除。若名下仍有业务合同，系统会拒绝删除。"
          confirmText="确认删除"
          severity="error"
          onConfirm={handleDelete}
          onClose={closeDialog}
        />
      ) : null}
    </Box>
  );
}
