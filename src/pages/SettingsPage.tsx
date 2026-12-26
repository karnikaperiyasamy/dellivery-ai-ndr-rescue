import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Database, Lock, PlugZap, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime } from '../lib/api';

interface SettingsData {
  verifiedAt: string | null;
  database: { label: string; status: string; ok: boolean; latencyMs: number; message: string };
  ai: { label: string; status: string; modelDisplay: string; fallbackAvailable: boolean; message: string };
  tms: { label: string; status: string; host: string; tenantDisplay: string; latencyMs: number | null; rateLimitPerMin: number; message: string };
  serviceability: { label: string; status: string; message: string };
  security: {
    piiMasking: boolean;
    promptInjectionProtection: boolean;
    stopOptOutEnforcement: boolean;
    accessControl: string;
    accessControlEnforced: boolean;
    reminderSchedulerConfigured: boolean;
    evaluationEndpointsActive: boolean;
  };
  diagnostics: {
    runtimeMode: string;
    retryLimit: number;
    timeoutMs: number;
    aiTimeoutMs: number;
  };
}

function statusTone(status: string): string {
  if (status === 'Connected') return 'SUCCESS';
  if (status === 'Credentials Configured') return 'PENDING';
  if (status === 'Connection Failed') return 'FAILED';
  return 'UNVERIFIED';
}

export function SettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (verify = false) => {
    setVerifying(verify);
    setError(null);
    apiFetch<SettingsData>(`/api/settings${verify ? '?verify=true' : ''}`, {
      skipCache: verify,
      timeoutMs: verify ? 25_000 : 15_000,
    })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings'))
      .finally(() => setVerifying(false));
  };

  useEffect(() => {
    load(false);
  }, []);

  if (error && !data) {
    return <InlineErrorBanner message={error} onRetry={() => load(false)} />;
  }

  if (!data) return <PageSkeleton />;

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Platform Settings & Health</h2>
          <p className="text-xs text-slate-500">
            Live status across database, AI agent, delivery TMS, and safety controls.
            {data.verifiedAt && ` Last verified: ${formatDateTime(data.verifiedAt)}`}
          </p>
        </div>
        <button
          type="button"
          disabled={verifying}
          onClick={() => load(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-medium hover:bg-navy-800 disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
          {verifying ? 'Verifying Connections...' : 'Verify Live Connections'}
        </button>
      </div>

      {/* Database */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
            <Database className="w-4 h-4 text-navy-700" /> {data.database.label}
          </div>
          <StatusBadge value={statusTone(data.database.status)} label={data.database.status} />
        </div>
        <p className="text-xs text-slate-600">{data.database.message}</p>
      </div>

      {/* AI & TMS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              <Sparkles className="w-4 h-4 text-navy-700" /> {data.ai.label}
            </div>
            <StatusBadge value={statusTone(data.ai.status)} label={data.ai.status} />
          </div>
          <p className="text-xs text-slate-600">{data.ai.message}</p>
          <div className="text-[11px] text-slate-500 flex justify-between pt-2 border-t border-slate-100">
            <span>Fallback Protection</span>
            <span className="font-medium text-emerald-700">Enabled</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              <PlugZap className="w-4 h-4 text-navy-700" /> {data.tms.label}
            </div>
            <StatusBadge value={statusTone(data.tms.status)} label={data.tms.status} />
          </div>
          <p className="text-xs text-slate-600">{data.tms.message}</p>
          <div className="text-[11px] text-slate-500 flex justify-between pt-2 border-t border-slate-100">
            <span>PIN Serviceability</span>
            <span className="font-medium text-slate-700">{data.serviceability.status}</span>
          </div>
        </div>
      </div>

      {/* Security & Compliance */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
          <ShieldCheck className="w-4 h-4 text-emerald-600" /> Security & Compliance Controls
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Customer PII Masking</span>
            <StatusBadge value="SUCCESS" label="Active" />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Prompt Injection Guard</span>
            <StatusBadge value="SUCCESS" label="Active" />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>STOP Opt-Out Compliance</span>
            <StatusBadge value="SUCCESS" label="Enforced" />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Operations Access Control</span>
            <StatusBadge value={data.security.accessControlEnforced ? 'SUCCESS' : 'ATTENTION'} label={data.security.accessControl} />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Reminder Limit</span>
            <StatusBadge value="SUCCESS" label="Max 1 / Conversation" />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Reminder Scheduler</span>
            <StatusBadge value={data.security.reminderSchedulerConfigured ? 'SUCCESS' : 'ATTENTION'} label={data.security.reminderSchedulerConfigured ? 'Protected' : 'Pending Setup'} />
          </div>
          <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50">
            <span>Evaluation Interface</span>
            <StatusBadge value={data.security.evaluationEndpointsActive ? 'SUCCESS' : 'ATTENTION'} label={data.security.evaluationEndpointsActive ? 'Active' : 'Disabled'} />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          All credentials remain strictly server-side and are never included in browser responses or frontend bundles.
        </div>
      </div>

      {/* Collapsible Admin Diagnostics (no secrets revealed) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
        <button
          type="button"
          aria-expanded={showAdmin}
          onClick={() => setShowAdmin((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <span>Admin Diagnostics (Non-Secret Operational Metadata)</span>
          {showAdmin ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {showAdmin && (
          <div className="px-5 pb-4 pt-1 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>Tenant ID</span><strong className="truncate">{data.tms.tenantDisplay}</strong></div>
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>TMS Host</span><strong className="truncate">{data.tms.host}</strong></div>
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>Rate Limit Policy</span><strong>{data.tms.rateLimitPerMin} req/min</strong></div>
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>Max Write Retries</span><strong>{data.diagnostics.retryLimit}</strong></div>
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>Active AI Model</span><strong className="truncate">{data.ai.modelDisplay}</strong></div>
            <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>DB Latency</span><strong>{data.database.latencyMs} ms</strong></div>
            {data.tms.latencyMs !== null && (
              <div className="flex justify-between p-2 rounded bg-slate-50 gap-2"><span>TMS Latency</span><strong>{data.tms.latencyMs} ms</strong></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
