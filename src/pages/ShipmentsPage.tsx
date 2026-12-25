import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpDown, MessageSquare, Plus, Search } from 'lucide-react';
import { NewShipmentDialog } from '../components/NewShipmentDialog';
import { InlineErrorBanner, TableSkeleton } from '../components/Skeletons';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { apiFetch, formatCurrencyInr, formatDateTime, humanizeEnum } from '../lib/api';

interface ShipmentItem {
  id: string;
  awb: string;
  brandName?: string;
  dataSource: string;
  customerNameMasked: string;
  orderAmountInr: number;
  ndrReason: string;
  language: string;
  status: string;
  recoveryOutcome: string;
  updatedAt: string;
}

interface ShipmentsResponse {
  items: ShipmentItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function ShipmentsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<ShipmentsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [reason, setReason] = useState('');
  const [language, setLanguage] = useState('');
  const [dataSource, setDataSource] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'awb' | 'status' | 'orderAmountInr'>('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [sortStatusText, setSortStatusText] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Debounce free-text search to avoid firing a Neon query on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (reason) params.set('ndrReason', reason);
    if (language) params.set('language', language);
    if (dataSource) params.set('dataSource', dataSource);
    params.set('sortBy', sortBy);
    params.set('sortOrder', sortOrder);
    params.set('page', String(page));
    params.set('pageSize', '15');

    setLoading(true);
    apiFetch<ShipmentsResponse>(`/api/shipments?${params.toString()}`, {
      signal: controller.signal,
      skipCache: reloadTick > 0,
    })
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load shipments');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [debouncedSearch, reason, language, dataSource, sortBy, sortOrder, page, reloadTick]);

  const load = useCallback(() => {
    setReloadTick((n) => n + 1);
  }, []);

  const handleSort = (col: 'updatedAt' | 'awb' | 'status' | 'orderAmountInr', label: string) => {
    const nextDir = sortBy === col && sortOrder === 'asc' ? 'desc' : 'asc';
    setSortBy(col);
    setSortOrder(nextDir);
    setSortStatusText(`Sorted by ${label}, ${nextDir === 'asc' ? 'ascending' : 'descending'}`);
  };

  const startConversation = async (shipmentId: string, lang: string) => {
    setBusyId(shipmentId);
    try {
      const res = await apiFetch<{ conversation: { id: string } }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ shipmentId, language: lang }),
      });
      navigate(`/conversations/${res.conversation.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start conversation');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">NDR Shipment Management</h2>
          <p className="text-xs text-slate-500">
            Search, filter, sort, inspect timelines, and launch multilingual AI recovery conversations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-medium hover:bg-navy-800 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Add Demo NDR
        </button>
      </div>

      {error && <InlineErrorBanner message={error} onRetry={load} />}

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <label className="lg:col-span-2 relative block">
          <span className="sr-only">Search shipments</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search AWB, brand, or masked customer..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
          />
        </label>

        <select
          aria-label="Filter by NDR reason"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All NDR Reasons</option>
          <option value="CUSTOMER_UNAVAILABLE">Customer Unavailable</option>
          <option value="WRONG_ADDRESS">Wrong Address</option>
          <option value="ORDER_NOT_PLACED">Order Not Placed</option>
          <option value="DELIVERY_REFUSED">Delivery Refused</option>
          <option value="SLOT_REQUESTED">Slot Requested</option>
          <option value="CUSTOMER_UNREACHABLE">Customer Unreachable</option>
        </select>

        <select
          aria-label="Filter by language"
          value={language}
          onChange={(e) => {
            setLanguage(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Languages</option>
          <option value="EN">English</option>
          <option value="HI">Hindi</option>
          <option value="HINGLISH">Hinglish</option>
          <option value="TA">Tamil</option>
        </select>

        <select
          aria-label="Filter by data source"
          value={dataSource}
          onChange={(e) => {
            setDataSource(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Sources</option>
          <option value="DEMO_SANDBOX">Demo Sandbox</option>
          <option value="LIVE_TMS">Live TMS</option>
          <option value="EVAL_API">Eval API</option>
        </select>
      </div>

      {/* Visually hidden sort live region */}
      <div role="status" className="sr-status" aria-live="polite">
        {sortStatusText}
      </div>

      {/* Responsive Sortable Table */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-card overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="shipments-table-caption"
          className="table-wrapper"
        >
          <table className="ops-table stack-mobile text-left text-sm">
            <caption id="shipments-table-caption" className="sr-status">
              NDR Shipments
            </caption>
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th
                  scope="col"
                  {...(sortBy === 'awb' ? { 'aria-sort': sortOrder === 'asc' ? 'ascending' : 'descending' } : {})}
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('awb', 'AWB')}
                    className="w-full px-4 py-3 flex items-center gap-1.5 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy-600"
                  >
                    AWB <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" className="px-4 py-3">Customer</th>
                <th scope="col" className="px-4 py-3">Brand</th>
                <th scope="col" className="px-4 py-3">NDR Reason</th>
                <th scope="col" className="px-4 py-3">Lang</th>
                <th
                  scope="col"
                  {...(sortBy === 'orderAmountInr' ? { 'aria-sort': sortOrder === 'asc' ? 'ascending' : 'descending' } : {})}
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('orderAmountInr', 'Amount')}
                    className="w-full px-4 py-3 flex items-center gap-1.5 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy-600"
                  >
                    COD <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th
                  scope="col"
                  {...(sortBy === 'status' ? { 'aria-sort': sortOrder === 'asc' ? 'ascending' : 'descending' } : {})}
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('status', 'Status')}
                    className="w-full px-4 py-3 flex items-center gap-1.5 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy-600"
                  >
                    Status <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" className="px-4 py-3">Outcome</th>
                <th
                  scope="col"
                  {...(sortBy === 'updatedAt' ? { 'aria-sort': sortOrder === 'asc' ? 'ascending' : 'descending' } : {})}
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('updatedAt', 'Updated')}
                    className="w-full px-4 py-3 flex items-center gap-1.5 text-left hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy-600"
                  >
                    Updated <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={10} className="p-0">
                    <TableSkeleton rows={6} cols={6} />
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500 text-xs">
                    No shipments match the selected filters.
                  </td>
                </tr>
              ) : (
                data.items.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                    <td data-label="AWB" className="px-4 py-3 whitespace-nowrap">
                      <Link to={`/shipments/${s.id}`} className="font-semibold text-navy-800 hover:underline">
                        {s.awb}
                      </Link>
                      <div className="mt-0.5">
                        <StatusBadge value={s.dataSource} label={s.dataSource === 'DEMO_SANDBOX' ? 'DEMO' : s.dataSource} />
                      </div>
                    </td>
                    <td data-label="Customer" className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {s.customerNameMasked}
                    </td>
                    <td data-label="Brand" className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {s.brandName || '—'}
                    </td>
                    <td data-label="Reason" className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {humanizeEnum(s.ndrReason)}
                    </td>
                    <td data-label="Language" className="px-4 py-3 whitespace-nowrap">
                      <LanguageBadge code={s.language} />
                    </td>
                    <td data-label="COD" className="px-4 py-3 text-slate-800 font-medium tabular-nums whitespace-nowrap">
                      {formatCurrencyInr(s.orderAmountInr)}
                    </td>
                    <td data-label="Status" className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge value={s.status} />
                    </td>
                    <td data-label="Outcome" className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge value={s.recoveryOutcome} />
                    </td>
                    <td data-label="Updated" className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(s.updatedAt)}
                    </td>
                    <td data-label="Actions" className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/shipments/${s.id}`}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                        >
                          Details
                        </Link>
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => startConversation(s.id, s.language)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          {busyId === s.id ? '...' : 'Start AI Chat'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 bg-slate-50/50">
            <span>
              Showing page <strong>{data.page}</strong> of <strong>{data.totalPages}</strong> ({data.total} shipments)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <NewShipmentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onCreated={load} />
    </div>
  );
}
