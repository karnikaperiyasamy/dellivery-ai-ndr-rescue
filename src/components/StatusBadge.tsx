import { memo } from 'react';
import { humanizeEnum } from '../lib/api';

const COLOR_MAP: Record<string, string> = {
  // Green (recovery / success)
  REATTEMPT_SCHEDULED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ADDRESS_UPDATED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SUCCEEDED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  RECONCILED_SUCCESS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SUCCESS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LIVE_TMS: 'bg-emerald-50 text-emerald-700 border-emerald-200',

  // Orange / Amber (attention / pending / sandbox)
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_CONFIRMATION: 'bg-amber-50 text-amber-700 border-amber-200',
  AWAITING_CUSTOMER: 'bg-amber-50 text-amber-700 border-amber-200',
  AWAITING_CONFIRMATION: 'bg-amber-50 text-amber-700 border-amber-200',
  CONTACTING: 'bg-sky-50 text-sky-700 border-sky-200',
  IN_PROGRESS: 'bg-sky-50 text-sky-700 border-sky-200',
  HUMAN_TAKEOVER: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  RECONCILE_REQUIRED: 'bg-amber-50 text-amber-700 border-amber-200',
  ATTENTION: 'bg-amber-50 text-amber-700 border-amber-200',
  DEMO_SANDBOX: 'bg-amber-50 text-amber-800 border-amber-300',
  UNVERIFIED: 'bg-amber-50 text-amber-700 border-amber-200',
  MEDIUM: 'bg-amber-50 text-amber-700 border-amber-200',

  // Red (high-risk / escalated / failed)
  ESCALATED: 'bg-rose-50 text-rose-700 border-rose-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  ERROR: 'bg-rose-50 text-rose-700 border-rose-200',
  OPTED_OUT: 'bg-rose-50 text-rose-700 border-rose-200',
  HIGH: 'bg-rose-50 text-rose-700 border-rose-200',
  CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300',
  ORDER_NOT_PLACED: 'bg-rose-50 text-rose-700 border-rose-200',

  // Neutral
  RTO_CONFIRMED: 'bg-slate-100 text-slate-700 border-slate-300',
  CLOSED: 'bg-slate-100 text-slate-600 border-slate-200',
  CLOSED_NO_RESPONSE: 'bg-slate-100 text-slate-600 border-slate-200',
  EVAL_API: 'bg-violet-50 text-violet-700 border-violet-200',
  SKIPPED_DUPLICATE: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const StatusBadge = memo(function StatusBadge({ value, label }: { value: string; label?: string }) {
  const cls = COLOR_MAP[value] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border whitespace-nowrap ${cls}`}>
      {label ?? humanizeEnum(value)}
    </span>
  );
});

const LANG_CLASS_MAP: Record<string, string> = {
  EN: 'bg-slate-100 text-slate-700',
  HI: 'bg-orange-50 text-orange-700 border-orange-200',
  HINGLISH: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  TA: 'bg-teal-50 text-teal-700 border-teal-200',
};
const LANG_LABEL_MAP: Record<string, string> = {
  EN: 'English',
  HI: 'हिन्दी (HI)',
  HINGLISH: 'Hinglish',
  TA: 'தமிழ் (TA)',
};

export const LanguageBadge = memo(function LanguageBadge({ code }: { code: string }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border border-transparent whitespace-nowrap ${LANG_CLASS_MAP[code] || 'bg-slate-100 text-slate-700'}`}>
      {LANG_LABEL_MAP[code] || code}
    </span>
  );
});
