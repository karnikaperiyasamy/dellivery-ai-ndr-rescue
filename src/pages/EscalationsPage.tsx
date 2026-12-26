import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquare, ShieldAlert } from 'lucide-react';
import { CardsSkeleton, InlineErrorBanner } from '../components/Skeletons';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime } from '../lib/api';

interface EscalationItem {
  id: string;
  shipmentId: string;
  awb?: string;
  brandName?: string;
  conversationId: string | null;
  reason: string;
  priority: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
}

export function EscalationsPage() {
  const [items, setItems] = useState<EscalationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback((skipCache = false) => {
    setLoading(true);
    setError(null);
    apiFetch<{ items: EscalationItem[] }>('/api/escalations', { skipCache })
      .then((r) => setItems(r.items))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load escalations'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const updateStatus = async (id: string, status: 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED') => {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch('/api/escalations', {
        method: 'PATCH',
        body: JSON.stringify({ id, status, resolutionNote: `Marked ${status} from Human Queue` }),
      });
      load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update escalation status');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-5 h-5 text-rose-600" />
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Human Intervention Queue</h2>
          <p className="text-xs text-slate-500">
            Disputed orders (never auto-classified as fraud), repeated abuse, and failed TMS write-backs awaiting review.
          </p>
        </div>
      </div>

      {error && <InlineErrorBanner message={error} onRetry={() => load(true)} />}

      {loading && items.length === 0 ? (
        <CardsSkeleton count={2} />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No escalated shipments in the queue.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((esc) => (
            <div key={esc.id} className="bg-white rounded-xl border border-slate-200 shadow-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link to={`/shipments/${esc.shipmentId}`} className="font-semibold text-sm text-navy-800 hover:underline">
                    {esc.awb || esc.shipmentId}
                  </Link>
                  <StatusBadge value={esc.priority} />
                  <StatusBadge value={esc.status} />
                  <span className="text-xs text-slate-500">{esc.brandName}</span>
                </div>
                <p className="text-sm text-slate-800">{esc.reason}</p>
                <p className="text-xs text-slate-400">Created {formatDateTime(esc.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {esc.conversationId && (
                  <Link
                    to={`/conversations/${esc.conversationId}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Open Chat
                  </Link>
                )}
                {esc.status !== 'RESOLVED' && (
                  <button
                    type="button"
                    disabled={busyId === esc.id}
                    onClick={() => updateStatus(esc.id, 'RESOLVED')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
