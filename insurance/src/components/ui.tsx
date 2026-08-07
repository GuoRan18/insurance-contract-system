/**
 * 通用展示型原子组件合集（纯展示，零业务计算）。
 * 颜色 / 状态映射统一在此定义，组件层不硬编码颜色或阈值。
 */
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { getWarningLevel } from '@/domain/status';
import { formatDaysLeft } from '@/utils/format';
import { WARNING_META, type ContractStatus, type WarningLevel } from '@/types/contract';

/** 状态 → Chip 配色映射（DESIGN.md §9.4） */
const STATUS_COLORS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'primary' | 'default'> = {
  生效中: 'success',
  即将到期: 'warning',
  已到期: 'error',
  续签中: 'info',
  已续签: 'primary',
  已终止: 'default',
};

/** 合同状态徽标 */
export function StatusChip({ status }: { status: ContractStatus }): JSX.Element {
  return (
    <Chip size="small" label={status} color={STATUS_COLORS[status] ?? 'default'} variant="outlined" />
  );
}

/** 预警等级徽标，颜色取自 WARNING_META（统一口径，组件不写死颜色） */
export function WarningChip({ level }: { level: WarningLevel }): JSX.Element {
  const meta = WARNING_META[level];
  return (
    <Chip
      size="small"
      label={meta.label}
      sx={{ color: meta.color, bgcolor: meta.bg, borderColor: meta.color }}
      variant="outlined"
    />
  );
}

/** 剩余天数文案 + 按预警等级着色（颜色来自 domain 计算，非硬编码阈值） */
export function DaysLeftText({ daysLeft }: { daysLeft: number }): JSX.Element {
  const meta = WARNING_META[getWarningLevel(daysLeft)];
  return (
    <Box component="span" sx={{ color: meta.color, fontWeight: 600 }}>
      {formatDaysLeft(daysLeft)}
    </Box>
  );
}

/** 仪表盘统计卡 */
export function StatCard({
  title,
  value,
  hint,
}: {
  title: string;
  value: ReactNode;
  hint?: string;
}): JSX.Element {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">
          {title}
        </Typography>
        <Typography variant="h4" sx={{ mt: 1, fontWeight: 700 }}>
          {value}
        </Typography>
        {hint ? (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** 带标题与右侧操作区的卡片容器 */
export function SectionCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <Card variant="outlined" sx={{ mb: 2 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          pt: 2,
        }}
      >
        <Typography variant="h6">{title}</Typography>
        {action}
      </Box>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** 表格空结果占位（跨列），colSpan 由调用方按列数传入 */
export function EmptyState({ text, colSpan = 1 }: { text: string; colSpan?: number }): JSX.Element {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} align="center" sx={{ py: 4, color: 'text.secondary' }}>
        {text}
      </TableCell>
    </TableRow>
  );
}

/** 详情弹窗里的「标签：值」一行 */
export function FieldRow({
  label,
  value,
  full,
}: {
  label: string;
  value: ReactNode;
  full?: boolean;
}): JSX.Element {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: full ? '1fr' : '140px 1fr',
        gap: 1,
        py: 0.75,
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Box sx={{ minWidth: 0 }}>{value}</Box>
    </Box>
  );
}
