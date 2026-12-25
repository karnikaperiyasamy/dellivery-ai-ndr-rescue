import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface NewShipmentDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function NewShipmentDialog({ open, onClose, onCreated }: NewShipmentDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [awb, setAwb] = useState(`DLV-DEMO-${Math.floor(200000 + Math.random() * 700000)}`);
  const [brandName, setBrandName] = useState('Kora Botanicals');
  const [customerName, setCustomerName] = useState('Ananya Iyer');
  const [orderAmountInr, setOrderAmountInr] = useState(1499);
  const [ndrReason, setNdrReason] = useState('CUSTOMER_UNAVAILABLE');
  const [language, setLanguage] = useState('EN');
  const [city, setCity] = useState('Chennai');
  const [state, setState] = useState('Tamil Nadu');
  const [pincode, setPincode] = useState('600040');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/shipments', {
        method: 'POST',
        body: JSON.stringify({
          awb,
          brandName,
          customerName,
          orderAmountInr: Number(orderAmountInr),
          ndrReason,
          language,
          city,
          state,
          pincode,
        }),
      });
      setAwb(`DLV-DEMO-${Math.floor(200000 + Math.random() * 700000)}`);
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create shipment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="new-shipment-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClose={handleClose}
    >
      <div className="bg-white rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h1 id="new-shipment-title" className="text-base font-semibold text-slate-900">
              Add Demo Sandbox NDR Shipment
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Tagged clearly as <span className="font-medium text-amber-700">DEMO_SANDBOX</span> (never mixed with live TMS).
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">AWB</span>
              <input
                autoFocus
                required
                value={awb}
                onChange={(e) => setAwb(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Brand</span>
              <input
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Customer Name (auto-masked)</span>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">COD Amount (₹)</span>
              <input
                type="number"
                min={0}
                required
                value={orderAmountInr}
                onChange={(e) => setOrderAmountInr(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">NDR Reason</span>
              <select
                value={ndrReason}
                onChange={(e) => setNdrReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-navy-600"
              >
                <option value="CUSTOMER_UNAVAILABLE">Customer Unavailable</option>
                <option value="WRONG_ADDRESS">Wrong / Incomplete Address</option>
                <option value="ORDER_NOT_PLACED">Order Not Placed</option>
                <option value="DELIVERY_REFUSED">Delivery Refused</option>
                <option value="SLOT_REQUESTED">Slot Requested</option>
                <option value="CUSTOMER_UNREACHABLE">Customer Unreachable</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Initial Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-navy-600"
              >
                <option value="EN">English</option>
                <option value="HI">Hindi (हिन्दी)</option>
                <option value="HINGLISH">Hinglish</option>
                <option value="TA">Tamil (தமிழ்)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">City</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">State</span>
              <input value={state} onChange={(e) => setState(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">PIN</span>
              <input value={pincode} onChange={(e) => setPincode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create Shipment'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
