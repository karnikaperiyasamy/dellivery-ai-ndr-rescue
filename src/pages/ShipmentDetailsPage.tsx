import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, MessageSquare, Package, PlugZap } from 'lucide-react';
import { InlineErrorBanner, PageSkeleton } from '../components/Skeletons';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatCurrencyInr, formatDateTime, humanizeEnum } from '../lib/api';

interface ShipmentDetailResponse {
  shipment: {
    id: string;
    awb: string;
    brandName?: string;
    dataSource: string;
    customerNameMasked: string;
    orderAmountInr: number;
    paymentMode: string;
    attemptCount: number;
    ndrReason: string;
    language: string;
    status: string;
    recoveryOutcome: string;
    originalAddress: Record<string, string> | null;
    updatedAddress: Record<string, string> | null;
    serviceability: string;
    optedOut: boolean;
    createdAt: string;
    updatedAt: string;
  };
  latestConversation: { id: string; status: string } | null;
  timeline: Array<{ id: string; eventType: string; actor: string; status: string; summary: string; createdAt: string }>;
  tmsOperations: Array<{ id: string; operationKey: string; operationType: string; status: string; endpoint: string; responseStatus: number | null; createdAt: string; errorMessageSafe: string | null }>;
  recoveryActions: Array<{ id: string; actionType: string; status: string; customerConfirmed: boolean; operationKey: string; payload: Record<string, unknown> }>;
}

export function ShipmentDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<ShipmentDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiFetch<ShipmentDetailResponse>(`/api/shipments/${id}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load shipment'));
  }, [id]);

  const openOrStartChat = async () => {
    if (!data) return;
    if (data.latestConversation) {
      navigate(`/conversations/${data.latestConversation.id}`);
      return;
    }
    setStarting(true);
    try {
      const res = await apiFetch<{ conversation: { id: string } }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ shipmentId: data.shipment.id, language: data.shipment.language }),
      });
      navigate(`/conversations/${res.conversation.id}`);
    } finally {
      setStarting(false);
    }
  };

  if (error && !data) return <InlineErrorBanner message={error} onRetry={() => window.location.reload()} />;
  if (!data) return <PageSkeleton />;

  const { shipment } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/shipments" className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50" aria-label="Back to shipments">
            <ArrowLeft className="w-4 h-4 text-slate-700" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">{shipment.awb}</h2>
              <StatusBadge value={shipment.dataSource} />
              <StatusBadge value={shipment.status} />
            </div>
            <p className="text-xs text-slate-500">{shipment.brandName} · Customer {shipment.customerNameMasked}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={openOrStartChat}
          disabled={starting}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 self-start sm:self-auto"
        >
          <MessageSquare className="w-4 h-4" />
          {data.latestConversation ? 'Open Conversation' : starting ? 'Starting...' : 'Start AI Conversation'}
        </button>
      </div>

      {/* Metadata Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-2.5 text-sm">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Package className="w-4 h-4 text-navy-700" /> Shipment Summary
          </div>
          <div className="flex justify-between"><span className="text-slate-500">NDR Reason</span><span className="font-medium">{humanizeEnum(shipment.ndrReason)}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Outcome</span><StatusBadge value={shipment.recoveryOutcome} /></div>
          <div className="flex justify-between"><span className="text-slate-500">COD Amount</span><span className="font-semibold tabular-nums">{formatCurrencyInr(shipment.orderAmountInr)}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Attempt #</span><span>{shipment.attemptCount}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Language</span><LanguageBadge code={shipment.language} /></div>
          <div className="flex justify-between"><span className="text-slate-500">STOP Opt-Out</span><span>{shipment.optedOut ? 'Yes' : 'No'}</span></div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-2.5 text-sm">
          <div className="font-semibold text-slate-900">Address & Serviceability</div>
          <div className="text-xs text-slate-500">Original Address</div>
          <p className="text-xs text-slate-800 bg-slate-50 p-2.5 rounded-lg">
            {shipment.originalAddress ? Object.values(shipment.originalAddress).filter(Boolean).join(', ') : 'Not available'}
          </p>
          {shipment.updatedAddress && (
            <>
              <div className="text-xs text-slate-500 pt-1">Updated Address</div>
              <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg">
                {Object.values(shipment.updatedAddress).filter(Boolean).join(', ')}
              </p>
            </>
          )}
          <div className="flex justify-between pt-1">
            <span className="text-slate-500 text-xs">Serviceability</span>
            <StatusBadge value={shipment.serviceability} />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-2.5 text-sm">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <PlugZap className="w-4 h-4 text-navy-700" /> TMS Write-Back Ops ({data.tmsOperations.length})
          </div>
          {data.tmsOperations.length === 0 ? (
            <p className="text-xs text-slate-500">No TMS write-back operations recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {data.tmsOperations.map((op) => (
                <div key={op.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{humanizeEnum(op.operationType)}</span>
                    <StatusBadge value={op.status} />
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">Key: {op.operationKey}</p>
                  {op.errorMessageSafe && <p className="text-[11px] text-rose-600">{op.errorMessageSafe}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chronological Timeline */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-card p-5">
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4 text-navy-700" />
          <h3 className="text-sm font-semibold text-slate-900">Chronological Event Timeline</h3>
        </div>
        <ol className="relative border-l-2 border-slate-200 ml-2 space-y-5">
          {data.timeline.map((evt) => (
            <li key={evt.id} className="ml-5">
              <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-navy-700 ring-4 ring-white" />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge value={evt.status} label={humanizeEnum(evt.eventType)} />
                  <span className="text-sm font-medium text-slate-900">{evt.summary}</span>
                </div>
                <span className="text-xs text-slate-500 tabular-nums shrink-0">{formatDateTime(evt.createdAt)}</span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Actor: {evt.actor}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
