import { useCallback, useEffect, useState } from 'react';
import { Bell, Bot, Clock, ShieldCheck, Zap } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime } from '../lib/api';

interface AgentMonitorData {
  provider: { active: string; groqConfigured: boolean; model: string };
  summary: {
    totalDecisions: number;
    fallbackDecisions: number;
    fallbackRate: number;
    avgLatencyMs: number;
    guardrailBlocks: number;
    scheduledReminders: number;
    cancelledOptOutReminders: number;
  };
  recentDecisions: Array<{
    id: string;
    provider: string;
    usedFallback: boolean;
    detectedLanguage: string;
    detectedIntent: string;
    confidence: number;
    proposedAction: string | null;
    validationPassed: boolean;
    reasoningSummary: string;
    latencyMs: number;
    createdAt: string;
  }>;
  reminders: Array<{ id: string; shipmentId: string; attemptNumber: number; scheduledFor: string; status: string; cancelReason: string | null }>;
}

export function AgentMonitorPage() {
  const [data, setData] = useState<AgentMonitorData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((skipCache = false) => {
    setError(null);
    apiFetch<AgentMonitorData>('/api/agent-monitor', { skipCache })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load AI agent telemetry'));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  if (error && !data) return <InlineErrorBanner message={error} onRetry={() => load(true)} />;
  if (!data) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Active Provider"
          value={data.provider.groqConfigured ? 'Groq Live' : 'Deterministic'}
          subtitle={`Model: ${data.provider.model}`}
          icon={Bot}
          tone={data.provider.groqConfigured ? 'green' : 'amber'}
        />
        <MetricCard
          title="Total Decisions"
          value={data.summary.totalDecisions}
          subtitle={`Fallback rate: ${data.summary.fallbackRate}%`}
          icon={Zap}
          tone="blue"
        />
        <MetricCard
          title="Avg Latency"
          value={`${data.summary.avgLatencyMs} ms`}
          subtitle={`${data.summary.guardrailBlocks} guardrail interventions`}
          icon={Clock}
          tone="green"
        />
        <MetricCard
          title="Reminder Jobs"
          value={data.summary.scheduledReminders}
          subtitle={`${data.summary.cancelledOptOutReminders} cancelled due to STOP`}
          icon={Bell}
          tone="amber"
        />
      </div>

      {/* Recent Structured Decisions */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900">Recent Structured Agent Decisions</h2>
          </div>
        </div>
        <div className="table-wrapper">
          <table className="ops-table text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Lang</th>
                <th className="px-4 py-3">Intent</th>
                <th className="px-4 py-3">Proposed Action</th>
                <th className="px-4 py-3">Guardrail</th>
                <th className="px-4 py-3">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recentDecisions.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">{formatDateTime(d.createdAt)}</td>
                  <td className="px-4 py-3 whitespace-nowrap font-medium">{d.provider}</td>
                  <td className="px-4 py-3 whitespace-nowrap"><LanguageBadge code={d.detectedLanguage} /></td>
                  <td className="px-4 py-3 font-medium text-slate-800">{d.detectedIntent}</td>
                  <td className="px-4 py-3">{d.proposedAction || 'NONE'}</td>
                  <td className="px-4 py-3"><StatusBadge value={d.validationPassed ? 'SUCCESS' : 'ATTENTION'} label={d.validationPassed ? 'Pass' : 'Blocked'} /></td>
                  <td className="px-4 py-3 tabular-nums">{d.latencyMs}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Persisted Reminder Jobs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">DB-Backed Persistent Reminder Jobs (Max 1 per Conversation)</h2>
        {data.reminders.length === 0 ? (
          <p className="text-xs text-slate-500">No reminder jobs persisted.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {data.reminders.map((r) => (
              <div key={r.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-slate-800">Reminder #{r.attemptNumber}</span> · Shipment {r.shipmentId}
                  {r.cancelReason && <span className="text-slate-500 ml-2">({r.cancelReason})</span>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-500 tabular-nums">{formatDateTime(r.scheduledFor)}</span>
                  <StatusBadge value={r.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
