import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertCircle, DollarSign, Percent, PlugZap, TrendingUp } from 'lucide-react';
import { ChartVisibilityGate } from '../components/ChartVisibilityGate';
import { MetricCard } from '../components/MetricCard';
import { ChartSkeleton, InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { apiFetch, formatCurrencyInr, humanizeEnum } from '../lib/api';

const AnalyticsCharts = lazy(() => import('../components/AnalyticsCharts'));

interface AnalyticsData {
  totalNdrShipments: number;
  successfulRecoveries: number;
  rescuePercentage: number;
  responseRate: number;
  avgResolutionTimeMinutes: number;
  estimatedRtoCostAvoidedInr: number;
  tmsOperationsTotal: number;
  tmsOperationsFailed: number;
  tmsFailureRate: number;
  costPerRescuedShipmentInr: number;
  costPerRescuedNote: string;
  reasonDistribution: Array<{ reason: string; total: number; recovered: number; recoveryRate: number }>;
  languageDistribution: Array<{ language: string; total: number; recovered: number; responseRate: number }>;
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((skipCache = false) => {
    setError(null);
    apiFetch<AnalyticsData>('/api/analytics', { skipCache })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load analytics'));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  if (error && !data) return <InlineErrorBanner message={error} onRetry={() => load(true)} />;
  if (!data) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      {error && <InlineErrorBanner message={error} onRetry={() => load(true)} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Response Rate" value={`${data.responseRate}%`} subtitle="Completed + escalated ÷ contacted" icon={Percent} tone="blue" />
        <MetricCard title="Rescue Rate" value={`${data.rescuePercentage}%`} subtitle={`${data.successfulRecoveries}/${data.totalNdrShipments} NDRs`} icon={TrendingUp} tone="green" />
        <MetricCard title="Est. Savings" value={formatCurrencyInr(data.estimatedRtoCostAvoidedInr)} subtitle="RTO cost avoided" icon={DollarSign} tone="green" />
        <MetricCard
          title="TMS Failure Rate"
          value={`${data.tmsFailureRate}%`}
          subtitle={`${data.tmsOperationsFailed}/${data.tmsOperationsTotal} operations failed`}
          icon={data.tmsFailureRate > 5 ? AlertCircle : PlugZap}
          tone={data.tmsFailureRate > 5 ? 'red' : 'green'}
        />
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900">
        <strong>Cost Per Rescued Shipment (Bonus Metric):</strong> ₹{data.costPerRescuedShipmentInr} — {data.costPerRescuedNote}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Recovery Rate by NDR Reason (%)</h2>
          <ChartVisibilityGate heightClass="h-64">
            <Suspense fallback={<ChartSkeleton heightClass="h-64" />}>
              <AnalyticsCharts section="reasons" reasonDistribution={data.reasonDistribution} />
            </Suspense>
          </ChartVisibilityGate>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Response Rate by Language (%)</h2>
          <ChartVisibilityGate heightClass="h-64">
            <Suspense fallback={<ChartSkeleton heightClass="h-64" />}>
              <AnalyticsCharts section="languages" languageDistribution={data.languageDistribution} />
            </Suspense>
          </ChartVisibilityGate>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Detailed Breakdown by NDR Reason</h2>
        </div>
        <div className="table-wrapper">
          <table className="ops-table text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="px-5 py-3">NDR Reason</th>
                <th className="px-5 py-3">Total Shipments</th>
                <th className="px-5 py-3">Recovered</th>
                <th className="px-5 py-3">Recovery Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.reasonDistribution.map((r) => (
                <tr key={r.reason}>
                  <td className="px-5 py-3 font-medium">{humanizeEnum(r.reason)}</td>
                  <td className="px-5 py-3 tabular-nums">{r.total}</td>
                  <td className="px-5 py-3 tabular-nums text-emerald-700 font-medium">{r.recovered}</td>
                  <td className="px-5 py-3 tabular-nums font-semibold">{r.recoveryRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
