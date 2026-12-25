import type { AppDataStore } from './store/types.js';
import type { DataSource } from './types.js';

export interface DashboardMetrics {
  rangeLabel: string;
  dataSourceFilter: DataSource | 'ALL';
  totalNdrShipments: number;
  liveTmsShipments: number;
  demoSandboxShipments: number;
  customersContacted: number;
  conversationsCompleted: number;
  successfulRecoveries: number;
  reattemptsScheduled: number;
  addressCorrections: number;
  rtoConfirmations: number;
  pendingReplies: number;
  humanEscalations: number;
  optedOutCount: number;
  rescuePercentage: number;
  rescueDenominator: number;
  avgResolutionTimeMinutes: number;
  estimatedRtoCostAvoidedInr: number;
  estimatedRtoUnitCostInr: number;
  dailyTrends: Array<{ date: string; total: number; recovered: number; rto: number; escalated: number }>;
  reasonDistribution: Array<{ reason: string; total: number; recovered: number; recoveryRate: number }>;
  languageDistribution: Array<{ language: string; total: number; recovered: number; responseRate: number }>;
  outcomeBreakdown: Array<{ outcome: string; count: number }>;
  recentActivity: Array<{ id: string; shipmentId: string; eventType: string; actor: string; status: string; summary: string; createdAt: string }>;
}

export async function computeDashboardMetrics(
  store: AppDataStore,
  dataSourceFilter: DataSource | 'ALL' = 'ALL'
): Promise<DashboardMetrics> {
  const [shipmentPage, allBrands, allConversations, recentActivity] = await Promise.all([
    store.listShipments({ page: 1, pageSize: 100 }),
    store.listBrands(),
    store.listConversations(),
    store.listTimelineEvents(undefined, 12),
  ]);
  const allShipments = shipmentPage.items;
  const filtered = dataSourceFilter === 'ALL' ? allShipments : allShipments.filter((s) => s.dataSource === dataSourceFilter);
  const brandCostMap = new Map(allBrands.map((b) => [b.id, b.configuration.rtoCostEstimateInr]));
  const avgRtoCost = allBrands.length > 0
    ? Math.round(allBrands.reduce((acc, b) => acc + b.configuration.rtoCostEstimateInr, 0) / allBrands.length)
    : 175;

  const filteredConvIds = new Set(filtered.map((s) => s.id));
  const convs = allConversations.filter((c) => filteredConvIds.has(c.shipmentId));

  const reattemptsScheduled = filtered.filter((s) => s.recoveryOutcome === 'REATTEMPT_SCHEDULED').length;
  const addressCorrections = filtered.filter((s) => s.recoveryOutcome === 'ADDRESS_UPDATED').length;
  const rtoConfirmations = filtered.filter((s) => s.recoveryOutcome === 'RTO_CONFIRMED').length;
  const successfulRecoveries = reattemptsScheduled + addressCorrections;
  const humanEscalations = filtered.filter((s) => s.recoveryOutcome === 'ESCALATED' || s.status === 'ESCALATED').length;
  const optedOutCount = filtered.filter((s) => s.optedOut).length;
  const pendingReplies = convs.filter((c) => c.status === 'AWAITING_CUSTOMER' || c.status === 'AWAITING_CONFIRMATION' || c.status === 'OPEN').length;
  const conversationsCompleted = convs.filter((c) => c.status === 'RESOLVED' || c.status === 'CLOSED' || c.status === 'OPTED_OUT').length;
  const customersContacted = new Set(convs.map((c) => c.shipmentId)).size;

  const rescueDenominator = filtered.length;
  const rescuePercentage = rescueDenominator > 0 ? Number(((successfulRecoveries / rescueDenominator) * 100).toFixed(1)) : 0;

  let totalResMins = 0;
  let resolvedCount = 0;
  for (const s of filtered) {
    if (s.resolvedAt) {
      const diff = (new Date(s.resolvedAt).getTime() - new Date(s.createdAt).getTime()) / 60_000;
      if (diff >= 0) {
        totalResMins += diff;
        resolvedCount += 1;
      }
    }
  }
  const avgResolutionTimeMinutes = resolvedCount > 0 ? Math.round(totalResMins / resolvedCount) : 0;

  const estimatedRtoCostAvoidedInr = filtered
    .filter((s) => s.recoveryOutcome === 'REATTEMPT_SCHEDULED' || s.recoveryOutcome === 'ADDRESS_UPDATED')
    .reduce((acc, s) => acc + (brandCostMap.get(s.brandId) ?? avgRtoCost), 0);

  // Daily trends (last 7 days derived strictly from shipment timestamps)
  const dayMap = new Map<string, { date: string; total: number; recovered: number; rto: number; escalated: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    dayMap.set(d, { date: d.slice(5), total: 0, recovered: 0, rto: 0, escalated: 0 });
  }
  for (const s of filtered) {
    const day = s.createdAt.slice(0, 10);
    const entry = dayMap.get(day);
    if (!entry) continue;
    entry.total += 1;
    if (s.recoveryOutcome === 'REATTEMPT_SCHEDULED' || s.recoveryOutcome === 'ADDRESS_UPDATED') entry.recovered += 1;
    else if (s.recoveryOutcome === 'RTO_CONFIRMED') entry.rto += 1;
    else if (s.recoveryOutcome === 'ESCALATED' || s.status === 'ESCALATED') entry.escalated += 1;
  }

  // NDR reason distribution
  const reasonMap = new Map<string, { reason: string; total: number; recovered: number }>();
  for (const s of filtered) {
    const cur = reasonMap.get(s.ndrReason) ?? { reason: s.ndrReason, total: 0, recovered: 0 };
    cur.total += 1;
    if (s.recoveryOutcome === 'REATTEMPT_SCHEDULED' || s.recoveryOutcome === 'ADDRESS_UPDATED') cur.recovered += 1;
    reasonMap.set(s.ndrReason, cur);
  }

  // Language distribution
  const langMap = new Map<string, { language: string; total: number; recovered: number; responded: number }>();
  for (const s of filtered) {
    const cur = langMap.get(s.language) ?? { language: s.language, total: 0, recovered: 0, responded: 0 };
    cur.total += 1;
    if (s.recoveryOutcome === 'REATTEMPT_SCHEDULED' || s.recoveryOutcome === 'ADDRESS_UPDATED') cur.recovered += 1;
    if (s.recoveryOutcome !== 'PENDING' && s.recoveryOutcome !== 'NO_RESPONSE') cur.responded += 1;
    langMap.set(s.language, cur);
  }

  const outcomeCounts = new Map<string, number>();
  for (const s of filtered) {
    outcomeCounts.set(s.recoveryOutcome, (outcomeCounts.get(s.recoveryOutcome) ?? 0) + 1);
  }

  return {
    rangeLabel: 'All recorded shipments (last 7 days trend)',
    dataSourceFilter,
    totalNdrShipments: filtered.length,
    liveTmsShipments: allShipments.filter((s) => s.dataSource === 'LIVE_TMS').length,
    demoSandboxShipments: allShipments.filter((s) => s.dataSource === 'DEMO_SANDBOX').length,
    customersContacted,
    conversationsCompleted,
    successfulRecoveries,
    reattemptsScheduled,
    addressCorrections,
    rtoConfirmations,
    pendingReplies,
    humanEscalations,
    optedOutCount,
    rescuePercentage,
    rescueDenominator,
    avgResolutionTimeMinutes,
    estimatedRtoCostAvoidedInr,
    estimatedRtoUnitCostInr: avgRtoCost,
    dailyTrends: [...dayMap.values()],
    reasonDistribution: [...reasonMap.values()].map((r) => ({
      ...r,
      recoveryRate: r.total > 0 ? Number(((r.recovered / r.total) * 100).toFixed(1)) : 0,
    })),
    languageDistribution: [...langMap.values()].map((l) => ({
      language: l.language,
      total: l.total,
      recovered: l.recovered,
      responseRate: l.total > 0 ? Number(((l.responded / l.total) * 100).toFixed(1)) : 0,
    })),
    outcomeBreakdown: [...outcomeCounts.entries()].map(([outcome, count]) => ({ outcome, count })),
    recentActivity: recentActivity.map((e) => ({
      id: e.id,
      shipmentId: e.shipmentId,
      eventType: e.eventType,
      actor: e.actor,
      status: e.status,
      summary: e.summary,
      createdAt: e.createdAt,
    })),
  };
}
