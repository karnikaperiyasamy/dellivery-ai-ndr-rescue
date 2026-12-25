import { Suspense, lazy, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  IndianRupee,
  MapPin,
  MessageSquare,
  Package,
  RefreshCw,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { ChartVisibilityGate } from '../components/ChartVisibilityGate';
import { MetricCard } from '../components/MetricCard';
import { ChartSkeleton, DashboardSkeleton, InlineErrorBanner } from '../components/Skeletons';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatCurrencyInr, formatDateTime, humanizeEnum } from '../lib/api';

const DashboardCharts = lazy(() => import('../components/DashboardCharts'));

interface DashboardData {
  storeBackend: string;
  rangeLabel: string;
  dataSourceFilter: string;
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

export function DashboardPage() {
  const [dataSource, setDataSource] = useState<'ALL' | 'DEMO_SANDBOX' | 'LIVE_TMS'>('ALL');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const forceFresh = reloadTick > 0;
    if (forceFresh) setRefreshing(true);
    else setLoading(true);

    apiFetch<DashboardData>(`/api/dashboard?dataSource=${dataSource}`, {
      signal: controller.signal,
      skipCache: forceFresh,
    })
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [dataSource, reloadTick]);

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  if (error && !data) {
    return <InlineErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />;
  }

  if (!data) {
    return <InlineErrorBanner message="No data available." onRetry={() => setReloadTick((n) => n + 1)} />;
  }

  return (
    <div className="space-y-6">
      {/* Honest Data Source Separation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4 shadow-card">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-slate-900">Operations Overview</span>
            <StatusBadge
              value={data.storeBackend === 'NEON_POSTGRES_PRISMA' ? 'LIVE_TMS' : 'DEMO_SANDBOX'}
              label={data.storeBackend === 'NEON_POSTGRES_PRISMA' ? 'PostgreSQL Connected' : 'Local Preview Store'}
            />
          </div>
          <p className="text-xs text-slate-500">
            Range: {data.rangeLabel} · Live TMS: <strong className="text-slate-700">{data.liveTmsShipments}</strong> · Demo Sandbox:{' '}
            <strong className="text-amber-700">{data.demoSandboxShipments}</strong> · Rescue formula: (Re-attempts + Address Updates) ÷ Total NDRs ({data.rescueDenominator}).
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-lg border border-slate-200 p-1 bg-slate-50">
            {(['ALL', 'DEMO_SANDBOX', 'LIVE_TMS'] as const).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setDataSource(src)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  dataSource === src ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {src === 'ALL' ? 'All' : src === 'DEMO_SANDBOX' ? 'Demo' : 'Live TMS'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            disabled={refreshing}
            aria-label="Refresh dashboard metrics"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && <InlineErrorBanner message={error} onRetry={() => setReloadTick((n) => n + 1)} />}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total NDR Shipments"
          value={data.totalNdrShipments}
          subtitle={`${data.customersContacted} contacted · ${data.conversationsCompleted} completed`}
          icon={Package}
          tone="blue"
        />
        <MetricCard
          title="Successful Recoveries"
          value={data.successfulRecoveries}
          subtitle={`${data.reattemptsScheduled} re-attempts · ${data.addressCorrections} address fixes`}
          icon={CheckCircle2}
          tone="green"
        />
        <MetricCard
          title="Rescue Percentage"
          value={`${data.rescuePercentage}%`}
          subtitle={`Denominator: ${data.rescueDenominator} NDR shipments`}
          icon={TrendingUp}
          tone="green"
        />
        <MetricCard
          title="Est. RTO Cost Avoided"
          value={formatCurrencyInr(data.estimatedRtoCostAvoidedInr)}
          subtitle={`At ₹${data.estimatedRtoUnitCostInr} avg RTO cost per shipment`}
          icon={IndianRupee}
          tone="green"
        />
      </div>

      {/* Secondary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <MetricCard title="Re-attempts" value={data.reattemptsScheduled} icon={CalendarCheck} tone="green" />
        <MetricCard title="Address Fixes" value={data.addressCorrections} icon={MapPin} tone="green" />
        <MetricCard title="RTO Confirmed" value={data.rtoConfirmations} icon={RotateCcw} tone="default" />
        <MetricCard title="Pending Replies" value={data.pendingReplies} icon={MessageSquare} tone="amber" />
        <MetricCard title="Escalations" value={data.humanEscalations} icon={AlertTriangle} tone="red" />
        <MetricCard
          title="Avg Resolution"
          value={`${data.avgResolutionTimeMinutes}m`}
          subtitle={`${data.optedOutCount} STOP opt-outs`}
          icon={Clock}
          tone="blue"
        />
      </div>

      {/* Charts Row 1 — lazy loaded only when visible */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200/80 shadow-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Daily NDR & Recovery Trends (Last 7 Days)</h2>
            <p className="text-xs text-slate-500">Computed directly from persisted shipment records.</p>
          </div>
          <ChartVisibilityGate heightClass="h-64">
            <Suspense fallback={<ChartSkeleton heightClass="h-64" />}>
              <DashboardCharts section="trends" dailyTrends={data.dailyTrends} />
            </Suspense>
          </ChartVisibilityGate>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Recovery Outcomes</h2>
            <p className="text-xs text-slate-500">Breakdown by final/current outcome.</p>
          </div>
          <ChartVisibilityGate heightClass="h-64">
            <Suspense fallback={<ChartSkeleton heightClass="h-64" />}>
              <DashboardCharts section="outcomes" outcomeBreakdown={data.outcomeBreakdown} />
            </Suspense>
          </ChartVisibilityGate>
        </div>
      </div>

      {/* Charts Row 2 — lazy loaded only when scrolled into view */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-5">
          <h2 className="text-sm font-semibold text-slate-900">NDR Reason Distribution</h2>
          <p className="text-xs text-slate-500 mb-4">Total vs recovered shipments per failure reason.</p>
          <ChartVisibilityGate heightClass="h-60">
            <Suspense fallback={<ChartSkeleton heightClass="h-60" />}>
              <DashboardCharts section="reasons" reasonDistribution={data.reasonDistribution} />
            </Suspense>
          </ChartVisibilityGate>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-5">
          <h2 className="text-sm font-semibold text-slate-900">Language Performance</h2>
          <p className="text-xs text-slate-500 mb-4">Volume across English, Hindi, Hinglish, and Tamil.</p>
          <ChartVisibilityGate heightClass="h-60">
            <Suspense fallback={<ChartSkeleton heightClass="h-60" />}>
              <DashboardCharts section="languages" languageDistribution={data.languageDistribution} />
            </Suspense>
          </ChartVisibilityGate>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900">Recent Shipment Timeline Activity</h2>
          <Link to="/shipments" className="text-xs font-medium text-navy-700 hover:underline flex items-center gap-1">
            View all shipments <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <div className="divide-y divide-slate-100">
          {data.recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No timeline activity recorded yet.</p>
          ) : (
            data.recentActivity.map((evt) => (
              <div key={evt.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0">
                  <StatusBadge value={evt.status} label={humanizeEnum(evt.eventType)} />
                  <p className="text-sm text-slate-800 truncate">{evt.summary}</p>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500 shrink-0">
                  <span>{evt.actor}</span>
                  <span className="tabular-nums">{formatDateTime(evt.createdAt)}</span>
                  <Link to={`/shipments/${evt.shipmentId}`} className="text-navy-700 font-medium hover:underline">
                    Open
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
