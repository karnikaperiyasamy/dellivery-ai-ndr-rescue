import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ClipboardCheck, Play } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime, humanizeEnum } from '../lib/api';

interface EvalRun {
  id: string;
  datasetLabel: string;
  provider: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  metricsByMetric: Record<string, { passed: number; total: number; accuracy: number }>;
  startedAt: string;
}

interface EvalResultItem {
  id: string;
  caseId: string;
  language: string;
  intentExpected: string;
  intentPredicted: string;
  passed: boolean;
  failureReasons: string[];
  sampleInputSafe: string;
  sampleOutputSafe: string;
}

interface EvalResponse {
  datasetNotice: string;
  runs: EvalRun[];
  results: EvalResultItem[];
}

export function EvaluationPage() {
  const [data, setData] = useState<EvalResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [onlyFailed, setOnlyFailed] = useState(false);

  const load = useCallback((failedFlag = onlyFailed, skipCache = false) => {
    setLoading(true);
    setError(null);
    apiFetch<EvalResponse>(`/api/evaluation?onlyFailed=${failedFlag}`, { skipCache })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load evaluation results'))
      .finally(() => setLoading(false));
  }, [onlyFailed]);

  useEffect(() => {
    load(onlyFailed, false);
  }, [onlyFailed, load]);

  const runSuite = async () => {
    setRunning(true);
    setError(null);
    try {
      await apiFetch('/api/evaluation/run', { method: 'POST', timeoutMs: 45_000, body: JSON.stringify({ limit: 300 }) });
      load(onlyFailed, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunning(false);
    }
  };

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <InlineErrorBanner message={error} onRetry={() => load(onlyFailed, true)} />;

  const latest = data?.runs[0];
  const overallPct = latest && latest.totalCases > 0 ? ((latest.passedCases / latest.totalCases) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-amber-900 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Dataset Transparency Notice
          </p>
          <p>{data?.datasetNotice ?? 'Loading dataset notice...'}</p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runSuite}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-navy-900 text-white text-xs font-medium hover:bg-navy-800 disabled:opacity-50 shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running 300 Cases...' : 'Run 300-Case Evaluation'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-card">
        <p className="text-xs font-semibold text-slate-900 mb-2">Official Evaluation Endpoints</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] break-all">
            <span className="font-semibold text-emerald-700">POST</span> /api/eval/conversations
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] break-all">
            <span className="font-semibold text-emerald-700">POST</span> /api/eval/conversations/&#123;id&#125;/messages
          </div>
        </div>
      </div>

      {latest && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard title="Evaluated" value={latest.totalCases} subtitle={formatDateTime(latest.startedAt)} icon={ClipboardCheck} tone="blue" />
            <MetricCard title="Passed" value={latest.passedCases} subtitle={`Overall: ${overallPct}%`} icon={ClipboardCheck} tone="green" />
            <MetricCard title="Failed" value={latest.failedCases} icon={AlertTriangle} tone={latest.failedCases > 0 ? 'red' : 'green'} />
            <MetricCard
              title="Provider"
              value={latest.provider === 'deterministic-fallback' ? 'Deterministic Engine' : latest.provider === 'groq' ? 'Groq Live' : latest.provider}
              subtitle="Actual executed results"
              icon={ClipboardCheck}
              tone="default"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">Accuracy by Category (Actual Run Output)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(latest.metricsByMetric).map(([k, v]) => (
                <div key={k} className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="flex justify-between text-xs font-medium text-slate-800">
                    <span>{humanizeEnum(k)}</span>
                    <span className="tabular-nums font-bold">{v.accuracy}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 mt-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${v.accuracy >= 90 ? 'bg-emerald-500' : v.accuracy >= 70 ? 'bg-amber-500' : 'bg-rose-500'}`}
                      style={{ width: `${v.accuracy}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">{v.passed} / {v.total} passed</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-card overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Evaluation Case Results</h2>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} />
                Show failed only
              </label>
            </div>
            <div className="table-wrapper max-h-96">
              <table className="ops-table text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Case</th>
                    <th className="px-4 py-2.5">Lang</th>
                    <th className="px-4 py-2.5">Expected</th>
                    <th className="px-4 py-2.5">Predicted</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Input (masked)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.results.slice(0, 60).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">{r.caseId}</td>
                      <td className="px-4 py-2.5"><LanguageBadge code={r.language} /></td>
                      <td className="px-4 py-2.5">{r.intentExpected}</td>
                      <td className="px-4 py-2.5">{r.intentPredicted}</td>
                      <td className="px-4 py-2.5"><StatusBadge value={r.passed ? 'SUCCESS' : 'FAILED'} label={r.passed ? 'Pass' : 'Fail'} /></td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{r.sampleInputSafe}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!latest && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Click <strong>Run 300-Case Evaluation</strong> above to execute the multilingual benchmark and view actual accuracy scores.
        </div>
      )}
    </div>
  );
}
