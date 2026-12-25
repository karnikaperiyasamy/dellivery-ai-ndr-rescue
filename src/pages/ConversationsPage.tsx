import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Bot, CheckCircle2, Hand, Play, Send, UserCheck, XCircle } from 'lucide-react';
import { ChatSkeleton, InlineErrorBanner, SkeletonBlock } from '../components/Skeletons';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatDateTime, humanizeEnum } from '../lib/api';

interface ConvSummary {
  id: string;
  shipmentId: string;
  awb?: string;
  brandName?: string;
  status: string;
  language: string;
  humanTakeover: boolean;
  optedOut: boolean;
  dataSource: string;
  lastMessageAt: string;
}

interface ConvDetail {
  conversation: ConvSummary & {
    pendingActionJson: { actionType: string; summary: string; payload: Record<string, unknown>; serviceability?: string } | null;
    extractedStateJson: Record<string, unknown> | null;
    takenOverBy: string | null;
  };
  shipment: { id: string; awb: string; brandName?: string; ndrReason: string; status: string; recoveryOutcome: string; orderAmountInr: number; serviceability: string };
  messages: Array<{ id: string; sender: string; text: string; language: string; createdAt: string; metadataSafe?: Record<string, unknown> | null }>;
  decisions: Array<{ id: string; provider: string; usedFallback: boolean; detectedIntent: string; confidence: number; proposedAction: string | null; validationPassed: boolean; validationNotes: string[]; reasoningSummary: string; latencyMs: number; createdAt: string }>;
  tmsOperations: Array<{ id: string; operationKey: string; operationType: string; status: string; dataSource: string; responseStatus: number | null }>;
}

export function ConversationsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [list, setList] = useState<ConvSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [detail, setDetail] = useState<ConvDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [text, setText] = useState('');
  const [sendAs, setSendAs] = useState<'CUSTOMER' | 'HUMAN_OPERATOR'>('CUSTOMER');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback((skipCache = false) => {
    setListLoading(true);
    apiFetch<{ items: ConvSummary[] }>('/api/conversations?page=1&pageSize=30', { skipCache })
      .then((res) => {
        setList(res.items);
        if (!id && res.items.length > 0) {
          navigate(`/conversations/${res.items[0].id}`, { replace: true });
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load conversations'))
      .finally(() => setListLoading(false));
    // Intentionally omit `id` from deps so clicking between chats does not refetch the list every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  const loadDetail = useCallback((skipCache = false) => {
    if (!id) return;
    setDetailLoading(true);
    apiFetch<ConvDetail>(`/api/conversations/${id}`, { skipCache })
      .then((res) => {
        setDetail(res);
        setSendAs(res.conversation.humanTakeover ? 'HUMAN_OPERATOR' : 'CUSTOMER');
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load conversation'))
      .finally(() => setDetailLoading(false));
  }, [id]);

  useEffect(() => {
    loadList(false);
  }, [loadList]);

  useEffect(() => {
    loadDetail(false);
  }, [loadDetail]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !text.trim()) return;
    setSending(true);
    setError(null);
    try {
      await apiFetch(`/api/conversations/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: text.trim(), sender: sendAs }),
      });
      setText('');
      loadDetail();
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const triggerAction = async (action: 'TAKEOVER' | 'RESUME_AI' | 'ESCALATE' | 'APPROVE_PENDING' | 'REJECT_PENDING') => {
    if (!id) return;
    setSending(true);
    setError(null);
    try {
      const updated = await apiFetch<ConvDetail>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setDetail(updated);
      setSendAs(updated.conversation.humanTakeover ? 'HUMAN_OPERATOR' : 'CUSTOMER');
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSending(false);
    }
  };

  const latestDecision = detail?.decisions[0];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[calc(100vh-8rem)]">
      {/* Left: Conversation List */}
      <aside className="lg:col-span-3 bg-white rounded-xl border border-slate-200 shadow-card flex flex-col overflow-hidden max-h-[calc(100vh-8rem)]">
        <div className="p-3.5 border-b border-slate-200 bg-slate-50">
          <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Conversations ({list.length})</h2>
        </div>
        <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
          {listLoading && list.length === 0 ? (
            <div className="p-3.5 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-16" />
              ))}
            </div>
          ) : (
            list.map((c) => {
            const active = c.id === id;
            return (
              <Link
                key={c.id}
                to={`/conversations/${c.id}`}
                className={`block p-3.5 transition-colors ${active ? 'bg-navy-900/5 border-l-4 border-navy-800' : 'hover:bg-slate-50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">{c.awb || c.shipmentId}</span>
                  <LanguageBadge code={c.language} />
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{c.brandName}</p>
                <div className="flex items-center justify-between mt-2">
                  <StatusBadge value={c.status} />
                  <span className="text-[10px] text-slate-400">{formatDateTime(c.lastMessageAt)}</span>
                </div>
              </Link>
            );
          })
          )}
        </div>
      </aside>

      {/* Center: WhatsApp-style Chat Interface */}
      <section className="lg:col-span-6 bg-white rounded-xl border border-slate-200 shadow-card flex flex-col overflow-hidden max-h-[calc(100vh-8rem)]">
        {detailLoading && !detail ? (
          <ChatSkeleton />
        ) : !detail ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-slate-500 p-8">
            {error ? <InlineErrorBanner message={error} onRetry={() => loadDetail(true)} /> : 'Select a conversation from the left panel.'}
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-slate-200 bg-navy-900 text-white flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <Link to={`/shipments/${detail.shipment.id}`} className="font-semibold text-sm hover:underline">
                    {detail.shipment.awb}
                  </Link>
                  <LanguageBadge code={detail.conversation.language} />
                </div>
                <p className="text-[11px] text-slate-300">
                  {detail.shipment.brandName} · {humanizeEnum(detail.shipment.ndrReason)} · ₹{detail.shipment.orderAmountInr}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {detail.conversation.humanTakeover ? (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => triggerAction('RESUME_AI')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    <Play className="w-3 h-3" /> Resume AI
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => triggerAction('TAKEOVER')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-white text-xs font-medium hover:bg-amber-600"
                  >
                    <Hand className="w-3 h-3" /> Take Over
                  </button>
                )}
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => triggerAction('ESCALATE')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
                >
                  <AlertTriangle className="w-3 h-3" /> Escalate
                </button>
              </div>
            </div>

            {error && <div className="m-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto chat-canvas p-4 space-y-3">
              {detail.messages.map((m) => {
                const isCustomer = m.sender === 'CUSTOMER';
                const isOperator = m.sender === 'HUMAN_OPERATOR';
                return (
                  <div key={m.id} className={`flex ${isCustomer ? 'justify-start' : 'justify-end'}`}>
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 shadow-sm text-sm ${
                        isCustomer
                          ? 'bg-white text-slate-900 border border-slate-200 rounded-tl-none'
                          : isOperator
                          ? 'bg-indigo-600 text-white rounded-tr-none'
                          : 'bg-emerald-600 text-white rounded-tr-none'
                      }`}
                    >
                      <div className={`text-[10px] font-semibold mb-1 ${isCustomer ? 'text-slate-500' : 'text-white/80'}`}>
                        {isCustomer ? 'Customer' : isOperator ? 'Human Operator' : 'Dellivery AI Agent'}
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                      <div className={`text-[10px] mt-1 text-right ${isCustomer ? 'text-slate-400' : 'text-white/70'}`}>
                        {formatDateTime(m.createdAt)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Composer */}
            <form onSubmit={sendMessage} className="p-3 border-t border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setSendAs('CUSTOMER')}
                    className={`px-2 py-1 rounded font-medium ${sendAs === 'CUSTOMER' ? 'bg-navy-900 text-white' : 'text-slate-600'}`}
                  >
                    Simulate Customer Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendAs('HUMAN_OPERATOR')}
                    className={`px-2 py-1 rounded font-medium ${sendAs === 'HUMAN_OPERATOR' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
                  >
                    Send as Operator
                  </button>
                </div>
                <span className="text-slate-400 hidden sm:inline">Try Tamil, Hindi, Hinglish, STOP, or YES</span>
              </div>
              <div className="flex gap-2">
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={sendAs === 'CUSTOMER' ? 'Type a customer message (e.g., "kal shaam 5 baje bhej do")...' : 'Type a manual operator message...'}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-medium hover:bg-navy-800 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* Right: Agent Reasoning, Extracted Info, Confirmation & TMS Status */}
      <aside className="lg:col-span-3 space-y-4 overflow-y-auto max-h-[calc(100vh-8rem)]">
        {detail && (
          <>
            <div className="bg-white rounded-xl border border-slate-200 shadow-card p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-900 text-sm">Confirmation & Status</h3>
                <StatusBadge value={detail.conversation.status} />
              </div>
              {detail.conversation.humanTakeover && (
                <div className="flex items-center gap-1.5 text-indigo-700 bg-indigo-50 p-2 rounded border border-indigo-200">
                  <UserCheck className="w-4 h-4 shrink-0" /> Controlled by {detail.conversation.takenOverBy || 'operator'}
                </div>
              )}
              {detail.conversation.pendingActionJson ? (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                  <p className="font-semibold text-amber-900">Pending Confirmation</p>
                  <p className="text-amber-800">{detail.conversation.pendingActionJson.summary}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => triggerAction('APPROVE_PENDING')}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded bg-emerald-600 text-white font-medium hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => triggerAction('REJECT_PENDING')}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded bg-slate-200 text-slate-800 font-medium hover:bg-slate-300"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-slate-500">No pending action awaiting confirmation.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-card p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 text-sm">
                <Bot className="w-4 h-4 text-navy-700" /> Latest AI Decision
              </div>
              {latestDecision ? (
                <>
                  <div className="flex justify-between"><span className="text-slate-500">Provider</span><span className="font-medium">{latestDecision.provider}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Intent</span><span className="font-medium">{latestDecision.detectedIntent}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Action</span><span className="font-medium">{latestDecision.proposedAction || 'NONE'}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Confidence</span><span>{Math.round(latestDecision.confidence * 100)}%</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Guardrails</span><StatusBadge value={latestDecision.validationPassed ? 'SUCCESS' : 'ATTENTION'} label={latestDecision.validationPassed ? 'Passed' : 'Blocked'} /></div>
                  <p className="p-2 rounded bg-slate-50 text-slate-700 leading-relaxed">{latestDecision.reasoningSummary}</p>
                </>
              ) : (
                <p className="text-slate-500">Waiting for customer reply to log decision.</p>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-card p-4 space-y-2 text-xs">
              <h3 className="font-semibold text-slate-900 text-sm">Extracted State</h3>
              <pre className="bg-slate-50 p-2 rounded text-[11px] overflow-x-auto text-slate-700">
                {JSON.stringify(detail.conversation.extractedStateJson ?? {}, null, 2)}
              </pre>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-card p-4 space-y-2 text-xs">
              <h3 className="font-semibold text-slate-900 text-sm">TMS Write-Back Status</h3>
              {detail.tmsOperations.length === 0 ? (
                <p className="text-slate-500">No write-backs triggered yet.</p>
              ) : (
                detail.tmsOperations.map((op) => (
                  <div key={op.id} className="p-2 rounded bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-medium">{humanizeEnum(op.operationType)}</span>
                      <StatusBadge value={op.status} />
                    </div>
                    <p className="text-[10px] text-slate-500 truncate">{op.operationKey}</p>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
