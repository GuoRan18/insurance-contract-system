/**
 * 数据管理页：系统设置、JSON 备份导出/导入、CSV 导出、演示数据载入、清空数据。
 * 导入解析走 domain 纯函数 `parseAppData`，落库统一交给 `useContracts().importData`。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SectionCard } from '@/components/ui';
import { extractAttachmentBodies, parseAppData } from '@/domain/backup';
import { businessesToCsv, frameworksToCsv, renewalTasksToCsv } from '@/domain/csv';
import { todayStr } from '@/domain/dateUtils';
import { useAppData, useContracts } from '@/state/AppProvider';
import { useToast } from '@/state/SnackbarProvider';
import type { AppData, ImportResult } from '@/types/contract';
import { DEFAULTS } from '@/types/contract';
import { downloadCsv, readFileAsText, timestampSuffix } from '@/utils/file';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';

/** 待确认的导入内容 */
interface PendingImport {
  data: AppData;
  stats: ImportResult['stats'];
}

/** 当前打开的确认弹窗 */
type ConfirmKind = 'none' | 'clear' | 'demo';

/** 数据管理页 */
export default function DataManagePage(): JSX.Element {
  const data = useAppData();
  const contracts = useContracts();
  const toast = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [signingEntity, setSigningEntity] = useState(data.settings.signingEntity);
  const [defaultRemindDays, setDefaultRemindDays] = useState(String(data.settings.defaultRemindDays));
  const [defaultOperator, setDefaultOperator] = useState(data.settings.defaultOperator);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>('none');
  /** 备份是否携带附件文件本体（P1 开关，默认关闭，仅同步元数据） */
  const [withFiles, setWithFiles] = useState<boolean>(false);
  /** 当前待导入备份的原始文本，开启「携带文件本体」时用于提取附件二进制 */
  const [importRawText, setImportRawText] = useState<string>('');

  // 外部（导入/清空/载入演示）改动设置时，同步回表单
  useEffect(() => {
    setSigningEntity(data.settings.signingEntity);
    setDefaultRemindDays(String(data.settings.defaultRemindDays));
    setDefaultOperator(data.settings.defaultOperator);
  }, [data.settings]);

  const today = todayStr();

  const remindDaysError = useMemo(() => {
    const parsed = Number(defaultRemindDays);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return '请输入整数天数';
    if (parsed < 1 || parsed > 365) return '提醒天数需在 1 ~ 365 之间';
    return '';
  }, [defaultRemindDays]);

  const settingsDirty =
    signingEntity !== data.settings.signingEntity ||
    Number(defaultRemindDays) !== data.settings.defaultRemindDays ||
    defaultOperator !== data.settings.defaultOperator;

  const handleSaveSettings = (): void => {
    if (signingEntity.trim() === '') {
      toast.error('签约主体不能为空');
      return;
    }
    if (defaultOperator.trim() === '') {
      toast.error('默认操作人不能为空');
      return;
    }
    if (remindDaysError !== '') {
      toast.error(remindDaysError);
      return;
    }
    const res = contracts.updateSettings({
      signingEntity: signingEntity.trim(),
      defaultRemindDays: Number(defaultRemindDays),
      defaultOperator: defaultOperator.trim(),
    });
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
  };

  const handleResetSettings = (): void => {
    setSigningEntity(DEFAULTS.signingEntity);
    setDefaultRemindDays(String(DEFAULTS.defaultRemindDays));
    setDefaultOperator(DEFAULTS.defaultOperator);
  };

  const handleExportJson = async (): Promise<void> => {
    const res = withFiles
      ? await contracts.exportJsonWithFiles()
      : contracts.exportJson();
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
  };

  const handleExportCsv = (kind: 'framework' | 'business' | 'task'): void => {
    if (kind === 'framework') {
      if (data.frameworkContracts.length === 0) {
        toast.warning('暂无框架合同可导出');
        return;
      }
      downloadCsv(`框架合同_${timestampSuffix()}.csv`, frameworksToCsv(data.frameworkContracts, today));
      toast.success(`已导出 ${data.frameworkContracts.length} 条框架合同`);
      return;
    }
    if (kind === 'business') {
      if (data.businessContracts.length === 0) {
        toast.warning('暂无业务合同可导出');
        return;
      }
      downloadCsv(`业务合同_${timestampSuffix()}.csv`, businessesToCsv(data.businessContracts, today));
      toast.success(`已导出 ${data.businessContracts.length} 条业务合同`);
      return;
    }
    if (data.renewalTasks.length === 0) {
      toast.warning('暂无续签待办可导出');
      return;
    }
    downloadCsv(`续签待办_${timestampSuffix()}.csv`, renewalTasksToCsv(data.renewalTasks, today));
    toast.success(`已导出 ${data.renewalTasks.length} 条续签待办`);
  };

  const handlePickFile = (): void => {
    setImportErrors([]);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    // 清空 value，保证同一文件可重复选择
    event.target.value = '';
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      setImportRawText(text);
      const result = parseAppData(text);
      if (!result.ok || result.data === null) {
        setImportErrors(result.errors);
        toast.error('备份文件校验未通过，请查看错误详情');
        return;
      }
      setImportErrors([]);
      setPendingImport({ data: result.data, stats: result.stats });
    } catch {
      setImportErrors(['文件读取失败，请确认文件未被占用后重试']);
      toast.error('文件读取失败');
    }
  };

  const runImport = async (mode: 'replace' | 'merge'): Promise<void> => {
    if (pendingImport === null) return;
    const res = contracts.importData(pendingImport.data, mode);
    if (!res.ok) {
      toast.error(res.error);
      setPendingImport(null);
      setImportRawText('');
      return;
    }
    toast.success(res.message);
    // 开启「携带文件本体」时，把备份中的附件二进制还原写回 IndexedDB
    if (withFiles && importRawText !== '') {
      const bodies = extractAttachmentBodies(importRawText);
      const restoreRes = await contracts.restoreAttachmentBodies(bodies);
      if (!restoreRes.ok) toast.error(restoreRes.error);
      else if (restoreRes.message !== '') toast.success(restoreRes.message);
    }
    setPendingImport(null);
    setImportRawText('');
  };

  const handleClearAll = (): void => {
    const res = contracts.clearAll();
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    setConfirmKind('none');
  };

  const handleLoadDemo = (): void => {
    const res = contracts.loadDemo();
    if (res.ok) toast.success(res.message);
    else toast.error(res.error);
    setConfirmKind('none');
  };

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 2 }}>
        数据管理
      </Typography>

      <SectionCard
        title="系统设置"
        action={
          <Stack direction="row" spacing={1}>
            <Button size="small" onClick={handleResetSettings}>
              恢复默认
            </Button>
            <Button
              size="small"
              variant="contained"
              disabled={!settingsDirty || remindDaysError !== ''}
              onClick={handleSaveSettings}
            >
              保存设置
            </Button>
          </Stack>
        }
      >
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
            gap: 2,
          }}
        >
          <TextField
            label="我司签约主体"
            size="small"
            value={signingEntity}
            onChange={(e) => setSigningEntity(e.target.value)}
            helperText="新建框架合同时的默认签约主体"
          />
          <TextField
            label="默认提前提醒天数"
            size="small"
            type="number"
            value={defaultRemindDays}
            onChange={(e) => setDefaultRemindDays(e.target.value)}
            error={remindDaysError !== ''}
            helperText={remindDaysError === '' ? '新建合同时的默认提醒天数（1 ~ 365）' : remindDaysError}
          />
          <TextField
            label="默认操作人"
            size="small"
            value={defaultOperator}
            onChange={(e) => setDefaultOperator(e.target.value)}
            helperText="操作日志中留痕的默认人员"
          />
        </Box>
      </SectionCard>

      <SectionCard title="数据备份与恢复">
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
          <Button variant="contained" onClick={() => void handleExportJson()}>
            导出 JSON 备份
          </Button>
          <Button variant="outlined" onClick={handlePickFile}>
            导入 JSON 备份
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void handleFileChange(e);
            }}
          />
        </Stack>
        <FormControlLabel
          control={<Switch checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />}
          label="导出/导入时携带附件文件本体"
          sx={{ mb: 0.5 }}
        />
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
          默认关闭，仅同步附件元数据（文件名、体积、备注等）。开启后，导出的备份会内联附件二进制（文件较大），导入时会把附件文件还原到本地存储。
        </Typography>
        <Typography variant="body2" color="text.secondary">
          导入时可选择「覆盖导入」（整体替换现有数据与设置）或「合并导入」（按合同编号去重，同编号以备份文件为准）。
        </Typography>
        {importErrors.length === 0 ? null : (
          <Alert severity="error" sx={{ mt: 2 }}>
            <Typography variant="subtitle2">备份文件校验失败：</Typography>
            {importErrors.map((msg) => (
              <Typography key={msg} variant="body2">
                · {msg}
              </Typography>
            ))}
          </Alert>
        )}
      </SectionCard>

      <SectionCard title="CSV 导出">
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button variant="outlined" onClick={() => handleExportCsv('framework')}>
            导出全部框架合同（{data.frameworkContracts.length}）
          </Button>
          <Button variant="outlined" onClick={() => handleExportCsv('business')}>
            导出全部业务合同（{data.businessContracts.length}）
          </Button>
          <Button variant="outlined" onClick={() => handleExportCsv('task')}>
            导出全部续签待办（{data.renewalTasks.length}）
          </Button>
        </Stack>
      </SectionCard>

      <SectionCard title="演示与重置">
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button variant="outlined" onClick={() => setConfirmKind('demo')}>
            载入演示数据
          </Button>
          <Button variant="outlined" color="error" onClick={() => setConfirmKind('clear')}>
            清空全部数据
          </Button>
        </Stack>
        <Divider sx={{ my: 2 }} />
        <Typography variant="body2" color="text.secondary">
          当前数据量：框架合同 {data.frameworkContracts.length} 份 / 业务合同{' '}
          {data.businessContracts.length} 份 / 续签待办 {data.renewalTasks.length} 条。
          数据保存在浏览器本地存储中，清空前请先导出 JSON 备份。
        </Typography>
      </SectionCard>

      <Dialog open={pendingImport !== null} onClose={() => setPendingImport(null)} maxWidth="xs" fullWidth>
        <DialogTitle>确认导入方式</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>
            备份文件解析成功，包含：
          </Typography>
          <Typography variant="body2">· 框架合同 {pendingImport?.stats.frameworks ?? 0} 份</Typography>
          <Typography variant="body2">· 业务合同 {pendingImport?.stats.businesses ?? 0} 份</Typography>
          <Typography variant="body2">
            · 续签待办 {pendingImport?.stats.renewalTasks ?? 0} 条
          </Typography>
          <Alert severity="warning" sx={{ mt: 2 }}>
            覆盖导入会清除当前全部数据与系统设置，操作不可撤销。
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingImport(null)}>取消</Button>
          <Button onClick={() => runImport('merge')}>合并导入</Button>
          <Button color="error" variant="contained" onClick={() => runImport('replace')}>
            覆盖导入
          </Button>
        </DialogActions>
      </Dialog>

      {confirmKind === 'clear' ? (
        <ConfirmDialog
          open
          title="清空全部数据"
          message="将删除全部框架合同、业务合同与续签待办，并重置系统设置。操作不可撤销，请确认已导出备份。"
          confirmText="确认清空"
          severity="error"
          onConfirm={handleClearAll}
          onClose={() => setConfirmKind('none')}
        />
      ) : null}

      {confirmKind === 'demo' ? (
        <ConfirmDialog
          open
          title="载入演示数据"
          message="载入演示数据会替换当前全部数据，仅建议在空库或已备份的情况下使用。"
          confirmText="确认载入"
          severity="warning"
          onConfirm={handleLoadDemo}
          onClose={() => setConfirmKind('none')}
        />
      ) : null}
    </Box>
  );
}
