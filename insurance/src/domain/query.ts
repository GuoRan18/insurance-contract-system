/**
 * 查询与统计领域模块（纯函数）。
 * 职责：列表筛选、预警清单构建与排序、看板指标、关联查询与汇总。
 * 约束：零 React / 零浏览器 API，不改入参。
 */
import { daysUntil, todayStr } from '@/domain/dateUtils';
import { getWarningLevel } from '@/domain/status';
import type {
  AppData,
  BusinessContract,
  BusinessFilter,
  DashboardStats,
  DateString,
  FrameworkContract,
  FrameworkFilter,
  RelationSummary,
  WarningItem,
} from '@/types/contract';
import { DEFAULTS, WARNING_META } from '@/types/contract';

/** 金额统一保留 2 位小数，消除浮点误差 */
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 关键字模糊匹配（不区分大小写，忽略首尾空格） */
function matchKeyword(keyword: string, fields: string[]): boolean {
  const kw = keyword.trim().toLowerCase();
  if (kw === '') return true;
  return fields.some((f) => (f ?? '').toLowerCase().includes(kw));
}

/**
 * 框架合同多条件筛选，返回新数组。
 */
export function filterFrameworks(
  list: FrameworkContract[],
  filter: FrameworkFilter,
): FrameworkContract[] {
  return list.filter((c) => {
    if (!matchKeyword(filter.keyword, [c.contractNo, c.insurerName, c.contactPerson])) return false;
    if (filter.status !== '' && c.status !== filter.status) return false;
    if (filter.insurerName !== '' && c.insurerName !== filter.insurerName) return false;
    if (filter.renewalMode !== '' && c.renewalMode !== filter.renewalMode) return false;
    if (filter.expiryFrom !== '' && (c.expiryDate === '' || c.expiryDate < filter.expiryFrom)) return false;
    if (filter.expiryTo !== '' && (c.expiryDate === '' || c.expiryDate > filter.expiryTo)) return false;
    return true;
  });
}

/**
 * 业务合同多条件筛选，返回新数组。`clientName` 使用包含匹配。
 */
export function filterBusinesses(
  list: BusinessContract[],
  filter: BusinessFilter,
): BusinessContract[] {
  const clientKeyword = filter.clientName.trim().toLowerCase();
  return list.filter((c) => {
    if (!matchKeyword(filter.keyword, [c.contractNo, c.clientName, c.projectName, c.policyNo])) {
      return false;
    }
    if (filter.status !== '' && c.status !== filter.status) return false;
    if (clientKeyword !== '' && !c.clientName.toLowerCase().includes(clientKeyword)) return false;
    if (filter.insuranceType !== '' && c.insuranceType !== filter.insuranceType) return false;
    if (filter.performanceStatus !== '' && c.performanceStatus !== filter.performanceStatus) return false;
    if (filter.paymentStatus !== '' && c.paymentStatus !== filter.paymentStatus) return false;
    if (filter.frameworkContractNo !== '' && c.frameworkContractNo !== filter.frameworkContractNo) {
      return false;
    }
    return true;
  });
}

/**
 * 预警项排序比较器：等级 → 剩余天数 → 目标日期 → 合同编号。
 */
export function compareWarning(a: WarningItem, b: WarningItem): number {
  const orderDiff = WARNING_META[a.level].order - WARNING_META[b.level].order;
  if (orderDiff !== 0) return orderDiff;
  const aDays = Number.isFinite(a.daysLeft) ? a.daysLeft : Number.MAX_SAFE_INTEGER;
  const bDays = Number.isFinite(b.daysLeft) ? b.daysLeft : Number.MAX_SAFE_INTEGER;
  if (aDays !== bDays) return aDays - bDays;
  if (a.targetDate !== b.targetDate) return a.targetDate < b.targetDate ? -1 : 1;
  if (a.contractNo !== b.contractNo) return a.contractNo < b.contractNo ? -1 : 1;
  return 0;
}

/**
 * 汇总两类合同的到期预警项并排序。
 * 排除已终止的框架/业务合同与已续签的框架合同；`includeGreen=false` 时过滤绿色项。
 */
export function buildWarningList(
  frameworks: FrameworkContract[],
  businesses: BusinessContract[],
  today: DateString = todayStr(),
  includeGreen = false,
): WarningItem[] {
  const items: WarningItem[] = [];

  for (const f of frameworks) {
    if (f.status === '已终止' || f.status === '已续签') continue;
    const left = daysUntil(f.expiryDate, today);
    const level = getWarningLevel(left, f.remindDays);
    if (!includeGreen && level === 'green') continue;
    items.push({
      id: `framework:${f.id}`,
      kind: 'framework',
      contractId: f.id,
      contractNo: f.contractNo,
      title: f.insurerName,
      targetDate: f.expiryDate,
      daysLeft: left,
      level,
      status: f.status,
    });
  }

  for (const b of businesses) {
    if (b.status === '已终止') continue;
    const left = daysUntil(b.insuranceEnd, today);
    const level = getWarningLevel(left, b.remindDays);
    if (!includeGreen && level === 'green') continue;
    items.push({
      id: `business:${b.id}`,
      kind: 'business',
      contractId: b.id,
      contractNo: b.contractNo,
      title: `${b.clientName}·${b.projectName}`,
      targetDate: b.insuranceEnd,
      daysLeft: left,
      level,
      status: b.status,
    });
  }

  return items.sort(compareWarning);
}

/**
 * 仪表盘 6 项核心指标。
 */
export function calcDashboardStats(data: AppData, today: DateString = todayStr()): DashboardStats {
  const frameworkExpiring30 = data.frameworkContracts.filter((f) => {
    if (f.status === '已终止' || f.status === '已续签') return false;
    const left = daysUntil(f.expiryDate, today);
    return Number.isFinite(left) && left >= 0 && left <= DEFAULTS.orangeDays;
  }).length;

  const active = data.businessContracts.filter(
    (b) => b.status === '生效中' || b.status === '即将到期',
  );
  const activePremiumTotal = active.reduce(
    (sum, b) => sum + (Number.isFinite(b.premium) ? b.premium : 0),
    0,
  );
  const commissionTotal = active.reduce(
    (sum, b) => sum + (Number.isFinite(b.commissionAmount) ? b.commissionAmount : 0),
    0,
  );

  return {
    frameworkTotal: data.frameworkContracts.length,
    frameworkExpiring30,
    businessTotal: data.businessContracts.length,
    activePremiumTotal: round2(activePremiumTotal),
    commissionTotal: round2(commissionTotal),
    openRenewalTaskCount: data.renewalTasks.filter((t) => t.status === 'open').length,
  };
}

/**
 * 按框架合同编号精确查询其名下业务合同。编号为空串返回空数组。
 */
export function findBusinessesByFrameworkNo(
  businesses: BusinessContract[],
  frameworkContractNo: string,
): BusinessContract[] {
  if (frameworkContractNo === '') return [];
  return businesses.filter((b) => b.frameworkContractNo === frameworkContractNo);
}

/**
 * 业务合同汇总：数量 / 保费合计 / 佣金合计 / 保额合计。
 */
export function summarizeBusinesses(list: BusinessContract[]): RelationSummary {
  let premiumTotal = 0;
  let commissionTotal = 0;
  let sumInsuredTotal = 0;
  for (const b of list) {
    if (Number.isFinite(b.premium)) premiumTotal += b.premium;
    if (Number.isFinite(b.commissionAmount)) commissionTotal += b.commissionAmount;
    if (Number.isFinite(b.sumInsured)) sumInsuredTotal += b.sumInsured;
  }
  return {
    count: list.length,
    premiumTotal: round2(premiumTotal),
    commissionTotal: round2(commissionTotal),
    sumInsuredTotal: round2(sumInsuredTotal),
  };
}

/**
 * 去重排序的保险公司列表（筛选下拉用）。
 */
export function uniqueInsurers(frameworks: FrameworkContract[]): string[] {
  const set = new Set<string>();
  for (const f of frameworks) {
    const name = (f.insurerName ?? '').trim();
    if (name !== '') set.add(name);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

/**
 * 去重排序的客户列表（筛选下拉用）。
 */
export function uniqueClients(businesses: BusinessContract[]): string[] {
  const set = new Set<string>();
  for (const b of businesses) {
    const name = (b.clientName ?? '').trim();
    if (name !== '') set.add(name);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}
