/**
 * 仪表盘页：6 项核心指标 + 到期预警清单 + 快捷入口。
 * 数据全部来自 domain 纯函数（calcDashboardStats / buildWarningList），页面不做业务计算。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { ContractDetailDialog } from '@/components/ContractDetailDialog';
import { DaysLeftText, EmptyState, SectionCard, StatCard, StatusChip, WarningChip } from '@/components/ui';
import { todayStr } from '@/domain/dateUtils';
import { buildWarningList, calcDashboardStats } from '@/domain/query';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { BusinessContract, ContractKind, FrameworkContract } from '@/types/contract';
import { formatDateCN, formatMoney } from '@/utils/format';

/** 预警清单的列数，供空状态跨列使用 */
const WARNING_COLUMN_COUNT = 7;

/** 被查看详情的目标 */
interface DetailTarget {
  kind: ContractKind;
  contract: FrameworkContract | BusinessContract;
}

/** 仪表盘页 */
export default function DashboardPage(): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();
  const navigate = useNavigate();

  const [includeGreen, setIncludeGreen] = useState(false);
  const [detail, setDetail] = useState<DetailTarget | null>(null);

  const today = todayStr();

  const stats = useMemo(() => calcDashboardStats(data, today), [data, today]);
  const warnings = useMemo(
    () => buildWarningList(data.frameworkContracts, data.businessContracts, today, includeGreen),
    [data.frameworkContracts, data.businessContracts, today, includeGreen],
  );

  const handleRefresh = (): void => {
    contracts.refreshAll();
    toast.info('已按当前日期重新计算合同状态与续签待办');
  };

  const openDetail = (kind: ContractKind, contractId: string): void => {
    if (kind === 'framework') {
      const target = data.frameworkContracts.find((f) => f.id === contractId);
      if (!target) {
        toast.error('未找到对应的框架合同');
        return;
      }
      setDetail({ kind, contract: target });
      return;
    }
    const target = data.businessContracts.find((b) => b.id === contractId);
    if (!target) {
      toast.error('未找到对应的业务合同');
      return;
    }
    setDetail({ kind, contract: target });
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          仪表盘
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={handleRefresh}>
            刷新状态
          </Button>
          <Button variant="contained" onClick={() => navigate('/frameworks')}>
            管理框架合同
          </Button>
        </Stack>
      </Stack>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' },
          gap: 2,
          mb: 3,
        }}
      >
        <StatCard title="框架合同总数" value={stats.frameworkTotal} hint="含全部状态" />
        <StatCard
          title="30 天内到期框架合同"
          value={stats.frameworkExpiring30}
          hint="不含已终止 / 已续签"
        />
        <StatCard title="业务合同总数" value={stats.businessTotal} hint="含全部状态" />
        <StatCard
          title="在保保费合计"
          value={formatMoney(stats.activePremiumTotal)}
          hint="生效中 + 即将到期"
        />
        <StatCard
          title="在保佣金合计"
          value={formatMoney(stats.commissionTotal)}
          hint="生效中 + 即将到期"
        />
        <StatCard
          title="待处理续签待办"
          value={stats.openRenewalTaskCount}
          hint="点击左侧「续签待办」处理"
        />
      </Box>

      <SectionCard
        title="到期预警清单"
        action={
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={includeGreen}
                onChange={(e) => setIncludeGreen(e.target.checked)}
              />
            }
            label="包含正常项"
          />
        }
      >
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>预警</TableCell>
                <TableCell>类型</TableCell>
                <TableCell>合同编号</TableCell>
                <TableCell>名称</TableCell>
                <TableCell>到期日</TableCell>
                <TableCell>剩余天数</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {warnings.length === 0 ? (
                <EmptyState text="暂无到期预警" colSpan={WARNING_COLUMN_COUNT} />
              ) : (
                warnings.map((item) => (
                  <TableRow key={item.id} hover>
                    <TableCell>
                      <WarningChip level={item.level} />
                    </TableCell>
                    <TableCell>{item.kind === 'framework' ? '框架合同' : '业务合同'}</TableCell>
                    <TableCell>{item.contractNo}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <span>{item.title}</span>
                        <StatusChip status={item.status} />
                      </Stack>
                    </TableCell>
                    <TableCell>{formatDateCN(item.targetDate)}</TableCell>
                    <TableCell>
                      <DaysLeftText daysLeft={item.daysLeft} />
                    </TableCell>
                    <TableCell align="right">
                      <Button size="small" onClick={() => openDetail(item.kind, item.contractId)}>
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

      {detail === null ? null : (
        <ContractDetailDialog
          open
          kind={detail.kind}
          contract={detail.contract}
          onClose={() => setDetail(null)}
        />
      )}
    </Box>
  );
}
