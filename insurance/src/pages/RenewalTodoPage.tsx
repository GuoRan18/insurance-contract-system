/**
 * 续签待办页：按状态分组展示系统自动生成的续签待办，支持完成续签与关闭待办。
 * 待办由 AppProvider 在启动/跨天自检时按幂等键生成，本页只做展示与处理。
 */
import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { RenewalDialog } from '@/components/RenewalDialog';
import { DaysLeftText, EmptyState, SectionCard } from '@/components/ui';
import { renewalTasksToCsv } from '@/domain/csv';
import { daysUntil, todayStr } from '@/domain/dateUtils';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { FrameworkContract, RenewalTask, RenewalTaskStatus } from '@/types/contract';
import { downloadCsv, timestampSuffix } from '@/utils/file';
import { formatDateCN, formatDateTimeCN } from '@/utils/format';

/** 表格列数，供空状态跨列使用 */
const COLUMN_COUNT = 8;

/** 待办状态 → 中文名与配色 */
const TASK_STATUS_META: Record<
  RenewalTaskStatus,
  { label: string; color: 'warning' | 'success' | 'default' }
> = {
  open: { label: '待处理', color: 'warning' },
  completed: { label: '已完成', color: 'success' },
  closed: { label: '已关闭', color: 'default' },
};

/** 页签取值：'all' 表示不过滤 */
type TabValue = RenewalTaskStatus | 'all';

const TABS: { value: TabValue; label: string }[] = [
  { value: 'open', label: '待处理' },
  { value: 'completed', label: '已完成' },
  { value: 'closed', label: '已关闭' },
  { value: 'all', label: '全部' },
];

/** 当前打开的弹窗类型 */
type DialogKind = 'none' | 'renew' | 'close';

/** 续签待办页 */
export default function RenewalTodoPage(): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();

  const [tab, setTab] = useState<TabValue>('open');
  const [dialog, setDialog] = useState<DialogKind>('none');
  const [currentTask, setCurrentTask] = useState<RenewalTask | null>(null);
  const [currentFramework, setCurrentFramework] = useState<FrameworkContract | null>(null);

  const today = todayStr();

  const tasks = useMemo(() => {
    const list = tab === 'all' ? data.renewalTasks : data.renewalTasks.filter((t) => t.status === tab);
    // 到期日升序，同到期日按合同编号，保证展示稳定
    return [...list].sort((a, b) => {
      if (a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
      return a.frameworkContractNo.localeCompare(b.frameworkContractNo, 'zh-CN');
    });
  }, [data.renewalTasks, tab]);

  const openCount = useMemo(
    () => data.renewalTasks.filter((t) => t.status === 'open').length,
    [data.renewalTasks],
  );

  const closeDialog = (): void => {
    setDialog('none');
    setCurrentTask(null);
    setCurrentFramework(null);
  };

  const handleOpenRenew = (task: RenewalTask): void => {
    const framework = data.frameworkContracts.find((f) => f.id === task.frameworkId);
    if (!framework) {
      toast.error('该待办关联的框架合同已不存在，请直接关闭待办');
      return;
    }
    setCurrentTask(task);
    setCurrentFramework(framework);
    setDialog('renew');
  };

  const handleOpenClose = (task: RenewalTask): void => {
    setCurrentTask(task);
    setCurrentFramework(null);
    setDialog('close');
  };

  const handleCloseTask = (reason: string): void => {
    if (currentTask === null) return;
    const res = contracts.closeTask(currentTask.id, reason);
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    closeDialog();
  };

  const handleExport = (): void => {
    if (tasks.length === 0) {
      toast.warning('当前页签下没有待办，无可导出内容');
      return;
    }
    downloadCsv(`续签待办_${timestampSuffix()}.csv`, renewalTasksToCsv(tasks, today));
    toast.success(`已导出 ${tasks.length} 条续签待办`);
  };

  const handleRefresh = (): void => {
    contracts.refreshAll();
    toast.info('已重新扫描到期合同并补齐续签待办');
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            续签待办
          </Typography>
          <Chip size="small" color="warning" label={`待处理 ${openCount}`} />
        </Stack>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={handleExport}>
            导出 CSV
          </Button>
          <Button variant="contained" onClick={handleRefresh}>
            重新扫描
          </Button>
        </Stack>
      </Stack>

      <SectionCard title={`待办列表（${tasks.length} 条）`}>
        <Tabs
          value={tab}
          onChange={(_, next: TabValue) => setTab(next)}
          sx={{ mb: 1 }}
          textColor="primary"
          indicatorColor="primary"
        >
          {TABS.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} />
          ))}
        </Tabs>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>框架合同编号</TableCell>
                <TableCell>保险公司</TableCell>
                <TableCell>到期日</TableCell>
                <TableCell>剩余天数</TableCell>
                <TableCell>续签方式</TableCell>
                <TableCell>状态</TableCell>
                <TableCell>处理信息</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {tasks.length === 0 ? (
                <EmptyState text="当前页签下没有续签待办" colSpan={COLUMN_COUNT} />
              ) : (
                tasks.map((task) => {
                  const meta = TASK_STATUS_META[task.status];
                  return (
                    <TableRow key={task.id} hover>
                      <TableCell>{task.frameworkContractNo}</TableCell>
                      <TableCell>{task.insurerName}</TableCell>
                      <TableCell>{formatDateCN(task.expiryDate)}</TableCell>
                      <TableCell>
                        <DaysLeftText daysLeft={daysUntil(task.expiryDate, today)} />
                      </TableCell>
                      <TableCell>{task.renewalMode}</TableCell>
                      <TableCell>
                        <Chip size="small" label={meta.label} color={meta.color} variant="outlined" />
                      </TableCell>
                      <TableCell>
                        {task.status === 'open' ? (
                          <Typography variant="caption" color="text.secondary">
                            创建于 {formatDateTimeCN(task.createdAt)}
                          </Typography>
                        ) : (
                          <Stack spacing={0.25}>
                            <Typography variant="caption" color="text.secondary">
                              {formatDateTimeCN(task.closedAt ?? '')} · {task.operator}
                            </Typography>
                            {task.closeReason === '' ? null : (
                              <Typography variant="caption" color="text.secondary">
                                原因：{task.closeReason}
                              </Typography>
                            )}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {task.status === 'open' ? (
                          <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                            <Button size="small" variant="contained" onClick={() => handleOpenRenew(task)}>
                              完成续签
                            </Button>
                            <Button size="small" color="warning" onClick={() => handleOpenClose(task)}>
                              关闭
                            </Button>
                          </Stack>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            已处理
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </SectionCard>

      {dialog === 'renew' && currentFramework !== null && currentTask !== null ? (
        <RenewalDialog
          open
          framework={currentFramework}
          taskId={currentTask.id}
          onClose={closeDialog}
        />
      ) : null}

      {dialog === 'close' && currentTask !== null ? (
        <ConfirmDialog
          open
          title={`关闭续签待办 ${currentTask.frameworkContractNo}`}
          message="关闭后该待办不再提醒，框架合同状态不会被改变。"
          requireReason
          reasonLabel="关闭原因"
          confirmText="确认关闭"
          severity="warning"
          onConfirm={handleCloseTask}
          onClose={closeDialog}
        />
      ) : null}
    </Box>
  );
}
