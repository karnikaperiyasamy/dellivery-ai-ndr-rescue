import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, PlugZap, RefreshCw, ShieldAlert } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime, humanizeEnum } from '../lib/api';

interface TmsStatusData {
  config: {
    baseUrl: string;
    tenantId?: string | null;
    mode: string;
    liveConfigured: boolean;
    rateLimitPerMin: number;
    timeoutMs: number;
    maxRetries: number;
    docsStatus: string;
  };
  probe: { reachable: boolean; statusCode?: number; latencyMs: number; notes: string } | null;
  counts: {
    total: number;
    succeeded: number;
    failed: number;
    reconciledNotApplied?: number;
    reconcileRequired: number;
    skippedDuplicate: number;
    sandboxOps: number;
    liveOps: number;
    evalOps?: number;
  };
  operations: Array<{
    id: string;
    awb?: string;
    operationKey: string;
    operationType: string;
    endpoint: string;
    dataSource: string;
    status: string;
    responseStatus: number | null;
    attemptCount: number;
    errorMessageSafe: string | null;
    createdAt: string;
  }>;
}

export function TmsMonitorPage() {
  const [data, setData] = useState<TmsStatusData | null>(null);
  const [probing, setProbing] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((skipCache = false) => {
    setError(null);
    apiFetch<TmsStatusData>('/api/tms/status', { skipCache })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load TMS status'));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const runProbe = async () => {
    setProbing(true);
    setNotice(null);
    try {
      const res = await apiFetch<TmsStatusData>('/api/tms/status', { method: 'POST' });
      setData(res);
      setNotice({ kind: res.probe?.reachable ? 'info' : 'error', text: res.probe?.notes || 'Probe completed.' });
    } catch (err) {
      setNotice({ kind: 'error', text: `Connection probe failed: ${err instanceof Error ? err.message : 'Unable to reach server'}` });
    } finally {
      setProbing(false);
    }
  };

  const runReconcile = async () => {
    setReconciling(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ checked: number; reconciled: number; stillPending: number }>('/api/tms/reconcile', {
        method: 'POST',
      });
      setNotice({
        kind: 'info',
        text: `Reconciliation checked ${res.checked} operation(s): ${res.reconciled} confirmed applied, ${res.stillPending} still pending.`,
      });
      load(true);
    } catch (err) {
      setNotice({ kind: 'error', text: `Reconciliation failed: ${err instanceof Error ? err.message : 'Unable to reach server'}` });
    } finally {
      setReconciling(false);
    }
  };

  const runSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ pagesFetched: number; fetchedCount: number; importedCount: number; hasMore: boolean }>('/api/tms/sync', {
        method: 'POST',
        timeoutMs: 30_000,
        body: JSON.stringify({ status: 'open', maxPages: 2, perPage: 50 }),
      });
      setNotice({
        kind: 'info',
        text: `Synced ${res.pagesFetched} page(s) (${res.fetchedCount} fetched, ${res.importedCount} new NDR shipments imported).${res.hasMore ? ' More pages available.' : ''}`,
      });
      load(true);
    } catch (err) {
      setNotice({ kind: 'error', text: `Live sync failed: ${err instanceof Error ? err.message : 'Check TMS connection settings.'}` });
    } finally {
      setSyncing(false);
    }
  };

  if (error && !data) return <InlineErrorBanner message={error} onRetry={() => load(true)} />;
  if (!data) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-800 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className={`w-4 h-4 ${data.config.liveConfigured ? 'text-emerald-600' : 'text-amber-600'}`} />
            Official Dellivery TMS v1 API {data.config.tenantId ? `· Tenant ${data.config.tenantId}` : ''}
          </p>
          <p>{data.config.docsStatus}</p>
          <p className="break-words">
            Target URL: <code className="bg-slate-200/70 px-1.5 py-0.5 rounded break-all">{data.config.baseUrl}</code> · Rate Limit:{' '}
            {data.config.rateLimitPerMin}/min · Max Retries: {data.config.maxRetries}
          </p>
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            disabled={syncing}
            onClick={runSync}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {syncing ? 'Syncing...' : 'Sync Live NDRs'}
          </button>
          <button
            type="button"
            disabled={probing}
            onClick={runProbe}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-navy-900 text-white text-xs font-medium hover:bg-navy-800 disabled:opacity-50"
          >
            <PlugZap className="w-3.5 h-3.5" />
            {probing ? 'Probing...' : 'Test Live TMS Connection'}
          </button>
          <button
            type="button"
            disabled={reconciling}
            onClick={runReconcile}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {reconciling ? 'Reconciling...' : 'Reconcile Pending'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`p-3 rounded-lg border text-xs ${
            notice.kind === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Ops"
          value={data.counts.total}
          subtitle={`${data.counts.liveOps} live · ${data.counts.evalOps ?? 0} eval · ${data.counts.sandboxOps} sandbox`}
          icon={PlugZap}
          tone="blue"
        />
        <MetricCard title="Succeeded / Reconciled" value={data.counts.succeeded} icon={CheckCircle2} tone="green" />
        <MetricCard title="Reconcile Required" value={data.counts.reconcileRequired} icon={RefreshCw} tone="amber" />
        <MetricCard
          title="Failed / Not Applied"
          value={data.counts.failed}
          subtitle={`${data.counts.reconciledNotApplied ?? 0} reconciled not applied · ${data.counts.skippedDuplicate} dups skipped`}
          icon={ShieldAlert}
          tone={data.counts.failed > 0 ? 'red' : 'green'}
        />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Idempotent TMS Operation Log</h2>
          <p className="text-xs text-slate-500">Every write persists an intent key before sending and reconciles uncertain timeouts before retrying.</p>
        </div>
        <div className="table-wrapper">
          <table className="ops-table text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">AWB</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Operation Key</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">HTTP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.operations.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No TMS operations recorded yet.</td></tr>
              ) : (
                data.operations.map((op) => (
                  <tr key={op.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">{formatDateTime(op.createdAt)}</td>
                    <td className="px-4 py-3 font-semibold text-navy-800 whitespace-nowrap">{op.awb || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge value={op.dataSource} /></td>
                    <td className="px-4 py-3 font-medium">{humanizeEnum(op.operationType)}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">{op.operationKey}</td>
                    <td className="px-4 py-3"><StatusBadge value={op.status} /></td>
                    <td className="px-4 py-3 tabular-nums">{op.attemptCount}</td>
                    <td className="px-4 py-3 tabular-nums">{op.responseStatus ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
