import { useCallback, useEffect, useState } from 'react';
import { Building2, Check, Save, Shield } from 'lucide-react';
import { CardsSkeleton, InlineErrorBanner } from '../components/Skeletons';
import { LanguageBadge } from '../components/StatusBadge';
import { apiFetch } from '../lib/api';

interface BrandItem {
  id: string;
  name: string;
  slug: string;
  configuration: {
    allowedLanguages: string[];
    communicationTone: string;
    maxReminders: number;
    reminderDelayMinutes: number;
    escalationThreshold: number;
    allowPrepaidOffer: boolean;
    tmsSupportsPrepaid: boolean;
    rtoCostEstimateInr: number;
    customGreetingNote: string | null;
  };
}

export function BrandsPage() {
  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = useCallback((skipCache = false) => {
    setLoading(true);
    setError(null);
    apiFetch<{ items: BrandItem[] }>('/api/brands', { skipCache })
      .then((r) => setBrands(r.items))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load brand configurations'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const toggleLanguage = async (brand: BrandItem, lang: string) => {
    const cur = brand.configuration.allowedLanguages;
    const next = cur.includes(lang) ? cur.filter((l) => l !== lang) : [...cur, lang];
    if (next.length === 0) return;
    setSavingId(brand.id);
    setSavedMsg(null);
    try {
      await apiFetch(`/api/brands/${brand.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ allowedLanguages: next }),
      });
      setSavedMsg(`Updated allowed languages for ${brand.name}.`);
      load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to update languages for ${brand.name}`);
    } finally {
      setSavingId(null);
    }
  };

  const saveToneAndPolicy = async (brand: BrandItem, patch: Record<string, unknown>) => {
    setSavingId(brand.id);
    setSavedMsg(null);
    try {
      await apiFetch(`/api/brands/${brand.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSavedMsg(`Saved policy for ${brand.name}.`);
      load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to save policy for ${brand.name}`);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-navy-900 text-white rounded-xl p-4 flex items-center gap-3">
        <Shield className="w-5 h-5 text-emerald-400 shrink-0" />
        <p className="text-xs text-slate-200">
          <strong>Global Safety Precedence:</strong> Mandatory platform guardrails (STOP opt-out, no unverified refunds/discounts, explicit confirmation, max 1 reminder, no fraud auto-labeling) ALWAYS override brand-level configurations.
        </p>
      </div>

      {savedMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4" /> {savedMsg}
        </div>
      )}

      {error && <InlineErrorBanner message={error} onRetry={() => load(true)} />}

      {loading && brands.length === 0 ? (
        <CardsSkeleton count={4} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {brands.map((b) => (
          <div key={b.id} className="bg-white rounded-xl border border-slate-200 shadow-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-slate-100">
                  <Building2 className="w-4 h-4 text-navy-800" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{b.name}</h2>
                  <p className="text-xs text-slate-500">Est. RTO Cost: ₹{b.configuration.rtoCostEstimateInr}</p>
                </div>
              </div>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                Max {b.configuration.maxReminders} reminder
              </span>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 mb-2">Allowed Languages</p>
              <div className="flex flex-wrap gap-2">
                {(['EN', 'HI', 'HINGLISH', 'TA'] as const).map((lang) => {
                  const enabled = b.configuration.allowedLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      disabled={savingId === b.id}
                      onClick={() => toggleLanguage(b, lang)}
                      className={`rounded-lg border px-2.5 py-1 transition-all ${enabled ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200' : 'border-slate-200 opacity-50'}`}
                    >
                      <LanguageBadge code={lang} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="text-slate-600 font-medium">Tone</span>
                <select
                  value={b.configuration.communicationTone}
                  onChange={(e) => saveToneAndPolicy(b, { communicationTone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                >
                  <option value="EMPATHETIC_PROFESSIONAL">Empathetic Professional</option>
                  <option value="WARM_EMPATHETIC">Warm Empathetic</option>
                  <option value="ENERGETIC_CLEAR">Energetic Clear</option>
                  <option value="RESPECTFUL_TRADITIONAL">Respectful Traditional</option>
                </select>
              </label>
              <label className="block">
                <span className="text-slate-600 font-medium">Escalation Threshold</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  defaultValue={b.configuration.escalationThreshold}
                  onBlur={(e) => saveToneAndPolicy(b, { escalationThreshold: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-600">
                Prepaid Offer: <strong>{b.configuration.allowPrepaidOffer ? 'Brand Enabled' : 'Disabled'}</strong> · TMS Prepaid:{' '}
                <strong className={b.configuration.tmsSupportsPrepaid ? 'text-emerald-700' : 'text-amber-700'}>
                  {b.configuration.tmsSupportsPrepaid ? 'Supported' : 'Not Verified'}
                </strong>
              </span>
              <button
                type="button"
                disabled={savingId === b.id}
                onClick={() => saveToneAndPolicy(b, { allowPrepaidOffer: !b.configuration.allowPrepaidOffer })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <Save className="w-3 h-3" /> Toggle Prepaid
              </button>
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
